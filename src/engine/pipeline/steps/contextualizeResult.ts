/**
 * contextualize_result: places a new result in the context of the case. The
 * model reads the report and describes it (cited summary, values with units and
 * reference ranges, modality/body site/laterality, exam date, any clinician
 * interpretation, apparent inconsistencies with exact quotes on both sides).
 * Linking the result to an order is decided by rules/matching.ts, not by the
 * model. The model never declares a disease confirmed or excluded (R3).
 */
import { z } from "zod";
import type { Result } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { stableId } from "../../ids";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { isUpgrade } from "../wording";
import { dateAppearsIn, groundLabel, normalizeIsoDate, sentenceAround } from "../grounding";

/** A value must appear as a whole token on its line ("1.8" never matches "11.8"). */
function hasToken(line: string, token: string): boolean {
  const esc = token.trim().replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`);
  return esc.length > 0 && new RegExp(`(^|[^0-9A-Za-z.])${esc}($|[^0-9A-Za-z])`).test(line);
}
import { EmbeddedInstructions, ModelConfidence, PostCheck, toConfidence, type StepInput, type StepOutcome } from "./common";

export const PROMPT_VERSION = "contextualize_result@4";

export const ResultDescriptor = z.object({
  modality: z.string().nullable().describe("e.g. CT, MRI, ultrasound, X-ray, mammogram, lab panel name, colonoscopy, echo, biopsy"),
  body_site: z.string().nullable().describe("anatomical region examined, as written (e.g. chest, abdomen, right knee, thyroid)"),
  laterality: z.enum(["left", "right", "bilateral", "none", "unknown"]),
  exam_date: z.string().nullable().describe("ISO date the exam/collection was performed, if written"),
  exam_date_quote: z.string().nullable(),
  order_reference: z.string().nullable().describe("order number or test name as referenced in the report, verbatim"),
  comparison_dates: z.array(z.string()).describe("dates of OLDER exams the report compares against (these are not new exams)"),
  is_amendment: z.boolean().describe("true if this is an addendum/amended/corrected report"),
  amendment_quote: z.string().nullable(),
});
export type ResultDescriptor = z.infer<typeof ResultDescriptor>;

const Output = z.object({
  descriptor: ResultDescriptor,
  summary: z.string().describe("one or two sentences describing what the report states, using its own hedged wording"),
  summary_quotes: z.array(z.string()).describe("verbatim sentences that support the summary (usually the impression)"),
  values: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
      unit: z.string().nullable(),
      ref_range: z.string().nullable(),
      collected_at: z.string().nullable(),
      quote: z.string().describe("the verbatim line containing this value"),
    }),
  ),
  clinician_interpretation: z
    .object({ text: z.string(), author: z.string(), quote: z.string() })
    .nullable()
    .describe("an interpretation written by a clinician in this document (e.g. a signed impression), else null"),
  answers_concerns: z
    .array(z.object({ concern_label: z.string(), report_words: z.string().describe("verbatim words of the report bearing on it") }))
    .describe("which existing concerns this result bears on, with the report's own words"),
  inconsistencies: z.array(
    z.object({
      description: z.string(),
      quote_in_this_document: z.string(),
      other_document_id: z.string(),
      quote_in_other_document: z.string(),
    }),
  ),
  confidence: ModelConfidence,
  embedded_instructions: EmbeddedInstructions,
});
type Output = z.infer<typeof Output>;

const SYSTEM = `${SHARED_RULES}

Task: describe a newly arrived result (lab, imaging, pathology, procedure or outside report) so it can be placed in the context of the case.
- Keep units, reference ranges and collection times exactly as written. Do not convert units.
- Use the report's own hedged wording in the summary. Never write that a disease is confirmed, ruled out or excluded unless the report itself says so.
- comparison_dates are OLDER exams referenced for comparison; they are not evidence a new exam happened.
- inconsistencies: only when two specific statements disagree (e.g. a note says a test was normal but the report shows otherwise; a report contradicts an earlier report). Quote both exactly; other_document_id must be one of the provided document ids.`;

export async function runContextualizeResult(input: StepInput, context: { priorDocs: { id: string; type: string; title?: string; occurredAt?: string; text: string }[] }): Promise<StepOutcome> {
  const doc = input.documents[0];
  const orders = input.state.orders.map((o) => `- ${o.label}${o.reason ? ` (reason: ${o.reason})` : " (reason not documented)"}${o.orderedAt ? `, ordered ${o.orderedAt}` : ""}`).join("\n") || "(none)";
  const concerns = input.state.concerns.map((c) => `- ${c.label} [${c.status}]`).join("\n") || "(none)";
  const res = await runStep(
    {
      step: "contextualize_result",
      model: MODELS.reasoning,
      promptVersion: PROMPT_VERSION,
      effort: "medium",
      system: SYSTEM,
      prompt: `Case context.\nConcerns:\n${concerns}\nOrders:\n${orders}\n\nEarlier records (for inconsistencies only):\n${
        context.priorDocs.map((d) => wrapDocument(d)).join("\n\n") || "(none)"
      }\n\nNEW RESULT TO DESCRIBE:\n${wrapDocument(doc)}`,
      schema: Output,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: [doc.id, ...context.priorDocs.map((d) => d.id)] },
  );
  return postCheck(res.output, input, res.runId, res.model, context.priorDocs);
}

export function postCheck(
  out: Output,
  input: StepInput,
  runId: string,
  model: string,
  priorDocs: { id: string; text: string }[] = [],
): StepOutcome {
  const doc = input.documents[0];
  const pc = new PostCheck([...input.documents, ...(priorDocs as never[])]);
  const summaryCites = out.summary_quotes.map((q) => pc.cite(q, doc.id)).filter((c): c is NonNullable<typeof c> => Boolean(c));

  const sourceWords = summaryCites.map((c) => sentenceAround(doc.text, c.start, c.end).text).join(" ");
  // The summary must be made of the cited sentences' words and never upgrade them.
  const grounded = summaryCites.length ? groundLabel(out.summary.trim(), sourceWords, summaryCites.map((c) => c.quote).join(" ")) : { text: "", grounded: false };
  let summary = grounded.text;
  if (!grounded.grounded || isUpgrade(sourceWords, summary) || !summaryCites.length) {
    // Never show an upgraded or uncited summary: fall back to the report's own words.
    pc.review({ documentId: doc.id, reason: "Result summary was not supported by exact report wording; showing the report's words instead", sources: ["ambiguous_language"] });
    summary = summaryCites.length ? summaryCites.map((c) => c.quote).join(" ") : "Report received; see source text.";
  }

  const values: NonNullable<Result["values"]> = [];
  for (const v of out.values) {
    const c = pc.cite(v.quote, doc.id);
    if (!c || !hasToken(c.quote, v.value)) {
      pc.reject("Value not found verbatim on its cited line", v);
      continue;
    }
    const val: NonNullable<Result["values"]>[number] = { name: v.name, value: v.value, citation: c };
    if (v.unit && hasToken(c.quote, v.unit)) val.unit = v.unit;
    if (v.ref_range && c.quote.includes(v.ref_range)) val.refRange = v.ref_range;
    const collected = normalizeIsoDate(v.collected_at);
    if (collected && dateAppearsIn(collected, doc.text)) val.collectedAt = collected;
    values.push(val);
  }

  const result: Result = {
    id: stableId("result", doc.id),
    orderId: null,
    documentId: doc.id,
    summary,
    summaryCitations: summaryCites,
  };
  if (values.length) result.values = values;
  if (out.clinician_interpretation) {
    const c = pc.cite(out.clinician_interpretation.quote, doc.id);
    const authorOk = out.clinician_interpretation.author && doc.text.toLowerCase().includes(out.clinician_interpretation.author.toLowerCase().replace(/^dr\.?\s*/, "").split(",")[0].trim());
    if (c) result.clinicianInterpretation = { text: c.quote, author: authorOk ? out.clinician_interpretation.author : (doc.author ?? "Author not documented"), citations: [c] };
  }
  pc.add("results", result);

  for (const inc of out.inconsistencies) {
    const a = pc.cite(inc.quote_in_this_document, doc.id);
    const b = pc.cite(inc.quote_in_other_document, inc.other_document_id);
    if (!a || !b) {
      pc.reject("Inconsistency quotes not both found", inc);
      continue;
    }
    const desc = groundLabel(inc.description, `${a.quote} ${b.quote}`, "These records appear to disagree; see both passages.");
    pc.add("inconsistencies", { description: isUpgrade(`${a.quote} ${b.quote}`, desc.text) ? "These records appear to disagree; see both passages." : desc.text, citations: [a, b] });
  }

  const concernLinks = out.answers_concerns
    .map((x) => ({ concern: input.state.concerns.find((c) => c.label.toLowerCase() === x.concern_label.toLowerCase()), cite: pc.cite(x.report_words, doc.id) }))
    .filter((x) => x.concern && x.cite);
  for (const l of concernLinks) {
    pc.add("edges", {
      id: stableId("edge", result.id, l.concern!.id, "result_of"),
      from: result.id,
      to: l.concern!.id,
      kind: "result_of",
      citations: [l.cite!],
      confidence: toConfidence(out.confidence),
      status: "proposed",
    });
  }

  pc.embedded(doc.id, out.embedded_instructions);
  if (out.descriptor.is_amendment) {
    const c = pc.cite(out.descriptor.amendment_quote, doc.id);
    if (c) pc.review({ documentId: doc.id, reason: `Amended report: "${c.quote}". Earlier interpretations will be reassessed.`, sources: ["conflicting_records"] });
  }
  return {
    runId,
    model,
    facts: pc.facts,
    rejected: pc.rejected,
    reviewQueue: pc.reviewQueue,
    issues: pc.issues,
    signals: {
      // Exam date only when it is a real date that appears in the cited words.
      descriptor: { ...out.descriptor, exam_date: examDateOf(out.descriptor, pc, doc.id) },
      resultId: result.id,
    },
  };
}

function examDateOf(d: ResultDescriptor, pc: PostCheck, documentId: string): string | null {
  const iso = normalizeIsoDate(d.exam_date);
  const c = pc.cite(d.exam_date_quote, documentId, { exactOnly: true });
  return iso && c && dateAppearsIn(iso, c.quote) ? iso : null;
}
