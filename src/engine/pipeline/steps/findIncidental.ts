/**
 * find_incidental: finds every finding in a report that needs follow-up beyond
 * the original question, with the report's verbatim recommendation, timing
 * words, conditions and location. Multiple findings stay separate. "No
 * follow-up needed" is preserved (R8) and creates no task. Timing is parsed
 * from the report's words; the anchor date is set by code (the exam date),
 * never guessed by the model (R9).
 */
import { z } from "zod";
import type { Document, Finding, Timing } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { stableId } from "../../ids";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { statesNoFollowUp } from "../wording";
import { dateAppearsIn, groundLabel, near, normalizeIsoDate, parseTimingWords, sentenceAround } from "../grounding";
import { EmbeddedInstructions, ModelConfidence, PostCheck, toConfidence, type StepInput, type StepOutcome } from "./common";

/** Words too generic to tie a "no follow-up" sentence to one finding. */
const GENERIC_WORDS = new Set(["right", "left", "with", "without", "this", "that", "small", "mild", "large", "seen", "previously", "noted", "finding", "findings", "lobe", "upper", "lower", "clock", "o'clock", "completely", "measuring", "appearance", "benign"]);

export const PROMPT_VERSION = "find_incidental@4";
/** Notes got their own rules in @5; reports keep @4 so their recorded answers stay valid. */
export const NOTE_PROMPT_VERSION = "find_incidental@5";

const ModelTiming = z.object({
  kind: z.enum(["date", "interval", "range", "conditional", "unspecified"]),
  timing_words: z.string().nullable().describe("verbatim timing words, e.g. 'in 6-12 months', 'within 4-6 weeks', 'by 05/01/2026'"),
  date: z.string().nullable().describe("for kind=date: ISO date as written"),
  range_from: z.string().nullable(),
  range_to: z.string().nullable(),
  min_value: z.number().nullable().describe("for kind=interval: lower bound number"),
  max_value: z.number().nullable().describe("for kind=interval: upper bound number, null if a single value"),
  unit: z.enum(["days", "weeks", "months", "years"]).nullable(),
  anchor_words: z.string().nullable().describe("what the interval counts from, if stated (e.g. 'after the biopsy'); null means from this exam"),
  condition: z.string().nullable().describe("for kind=conditional: the condition as written"),
});

const Output = z.object({
  findings: z.array(
    z.object({
      description: z.string().describe("the finding as described, e.g. '8 mm solid nodule, right upper lobe'"),
      quote: z.string().describe("verbatim sentence describing the finding"),
      location: z.string().nullable(),
      laterality: z.enum(["left", "right", "bilateral", "none", "unknown"]),
      incidental: z.boolean().describe("true if unrelated to the reason the exam was ordered"),
      previously_documented: z.boolean().nullable().describe("true only if the report says it was seen before (e.g. 'unchanged', 'previously seen')"),
      no_follow_up_needed: z.boolean(),
      no_follow_up_quote: z.string().nullable().describe("verbatim words stating no follow-up is needed"),
      recommendation: z
        .object({
          text: z.string().describe("the recommendation sentence, verbatim"),
          modality: z.string().nullable().describe("recommended exam/action, e.g. 'chest CT', 'MRI liver', 'FNA biopsy'"),
          body_site: z.string().nullable(),
          timing: ModelTiming,
          conditions: z.array(z.string()).describe("conditions attached, verbatim (e.g. 'if the patient is high risk')"),
        })
        .nullable(),
      confidence: ModelConfidence,
    }),
  ),
  embedded_instructions: EmbeddedInstructions,
});
type Output = z.infer<typeof Output>;

const SYSTEM = `${SHARED_RULES}

Task: find every finding in this report that carries a follow-up recommendation or an explicit "no follow-up needed" statement, INCLUDING ones buried in the findings section rather than the impression. Keep separate findings separate.
- recommendation.text must be the report's sentence, verbatim.
- Timing: copy the timing words verbatim. "in 6-12 months" = interval 6..12 months; "in 3 months" = interval 3..null months; "within 4-6 weeks" = interval 4..6 weeks; "by <date>" = date; "between <date> and <date>" = range; "after X" without a time = conditional; no timing words at all = unspecified. Never pick one end of a range.
- If the report explicitly says no further follow-up is needed for a finding, set no_follow_up_needed=true and quote it; do not attach a recommendation.
- Do not report normal findings that need nothing, and do not create recommendations the report does not make.`;

/** Clinician notes are not reports: only deferred, finding-specific rechecks count, never the day's plan. */
const NOTE_RULES = `This document is a clinician's NOTE, not a result report. Report ONLY a deferred recheck or repeat of a specific test/exam tied to a specific finding, to be done at a later time and NOT ordered at this visit (e.g. "We'll recheck your thyroid level in about three months").
Do NOT report (return an empty list when that is all there is):
- tests, imaging, referrals or consults ordered, requested, placed or sent at this visit ("Plan: RUQ ultrasound", "Referral to PT placed today", "BMP in 2 wks (ordered)", "Labs: TSH, CMP");
- return-visit or follow-up-visit instructions ("RTC 8 weeks", "follow up in 10 days", "recheck at f/u", "recheck at next visit");
- as-needed, return-precaution or "if not improving / if worse / if persists" instructions;
- medication changes, counseling, lifestyle advice, supportive care, vaccines, home logs;
- status lines about something already ordered or awaited ("awaiting TTE 4/14", "will obtain outside report");
- recommendations copied forward from an earlier report (e.g. "per radiology: repeat CT in 6 months", "Lung nodule ... recommend follow-up CT"): the report itself already carries them.`;

export interface FindingSignal {
  findingId: string;
  modality: string | null;
  bodySite: string | null;
  laterality: string;
}

const NOTE_TYPES = new Set<Document["type"]>(["visit_note", "consult_note"]);

export async function runFindIncidental(input: StepInput): Promise<StepOutcome> {
  const doc = input.documents[0];
  const res = await runStep(
    {
      step: "find_incidental",
      model: MODELS.extraction,
      promptVersion: NOTE_TYPES.has(doc.type) ? NOTE_PROMPT_VERSION : PROMPT_VERSION,
      effort: "high",
      system: NOTE_TYPES.has(doc.type) ? `${SYSTEM}\n\n${NOTE_RULES}` : SYSTEM,
      prompt: `Reason the exam was ordered (if known): ${
        input.state.orders.map((o) => `${o.label}: ${o.reason ?? "reason not documented"}`).join("; ") || "unknown"
      }\n\n${wrapDocument(doc)}`,
      schema: Output,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: [doc.id] },
  );
  // Belt and braces for notes: drop visit-plan lines the model still returns (rules decide, not the model).
  const PLAN_LINE = /\b(at|next|until) (the )?(next )?(f\/u|follow[- ]?up|visit|appointment)\b|\bnext visit\b|\bprn\b|\bas needed\b|if (not improving|worse|persists)|\breturn if\b|\bcounsel/i;
  const out = NOTE_TYPES.has(doc.type) || /counsel/i.test(doc.text)
    ? { ...res.output, findings: res.output.findings.filter((f) => !f.recommendation || !(PLAN_LINE.test(f.recommendation.text) && (NOTE_TYPES.has(doc.type) || /counsel/i.test(f.recommendation.text)))) }
    : res.output;
  return postCheck(out, input, res.runId, res.model);
}

const MAX_VALUE: Record<string, number> = { days: 3650, weeks: 520, months: 120, years: 10 };

/**
 * Timing is derived IN CODE from the located timing words, which must sit in
 * the recommendation's own sentence. The model's numbers are never trusted.
 */
function deriveTiming(
  t: z.infer<typeof ModelTiming>,
  timingCite: { start: number; end: number; quote: string } | null,
  recSentence: string,
  anchor: string | null,
  anchorDescription: string,
): { timing: Timing; why?: string } {
  if (t.kind === "conditional") {
    const cond = t.condition && recSentence.toLowerCase().includes(t.condition.toLowerCase().slice(0, 25)) ? t.condition : null;
    return cond ? { timing: { kind: "conditional", condition: cond } } : { timing: { kind: "unspecified" }, why: "Condition not found in the recommendation sentence" };
  }
  if (t.kind === "unspecified") return { timing: { kind: "unspecified" } };
  if (!timingCite) return { timing: { kind: "unspecified" }, why: "Timing words were not found in the recommendation sentence" };
  const words = timingCite.quote;
  const derivation = `Report says "${words}".`;
  if (t.kind === "date") {
    const d = normalizeIsoDate(t.date)?.slice(0, 10);
    return d && dateAppearsIn(d, words + " " + recSentence) ? { timing: { kind: "date", date: d, derivation } } : { timing: { kind: "unspecified" }, why: "Date not found in the timing words" };
  }
  if (t.kind === "range") {
    const a = normalizeIsoDate(t.range_from)?.slice(0, 10);
    const b = normalizeIsoDate(t.range_to)?.slice(0, 10);
    const ctx = words + " " + recSentence;
    return a && b && dateAppearsIn(a, ctx) && dateAppearsIn(b, ctx)
      ? { timing: { kind: "range", from: a, to: b, derivation } }
      : { timing: { kind: "unspecified" }, why: "Range dates not found in the timing words" };
  }
  const parsed = parseTimingWords(words);
  if (!parsed) return { timing: { kind: "unspecified" }, why: `Could not read an interval from "${words}"` };
  const max = MAX_VALUE[parsed.min.unit];
  if (parsed.min.value > max || (parsed.max && parsed.max.value > max)) return { timing: { kind: "unspecified" }, why: `Implausible interval "${words}"` };
  const timing: Timing = { kind: "interval", anchor, anchorDescription, min: parsed.min, derivation };
  if (parsed.max) timing.max = parsed.max;
  // "within 4 weeks" / "no later than 3 months" is a deadline, not a start date: the window is now to 4 weeks.
  else if (/\b(within|no later than|not later than|no more than|up to)\b/i.test(words)) {
    timing.min = { value: 0, unit: parsed.min.unit };
    timing.max = parsed.min;
  }
  return { timing };
}

export function postCheck(out: Output, input: StepInput, runId: string, model: string): StepOutcome {
  const doc = input.documents[0];
  const pc = new PostCheck(input.documents);
  const resultId = stableId("result", doc.id);
  const signals: FindingSignal[] = [];
  const examLabel = doc.title ? doc.title.replace(/\s*\(.*\)$/, "") : "the exam";

  for (const f of out.findings) {
    const cite = pc.cite(f.quote, doc.id);
    if (!cite) {
      pc.reject("Finding quote not found in document", f, { documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    const findingSentence = sentenceAround(doc.text, cite.start, cite.end);
    // Shown text must be the document's words (never "malignant tumor" for a cited "nodule").
    const desc = groundLabel(f.description, findingSentence.text, cite.quote);
    const id = stableId("finding", doc.id, desc.text.toLowerCase());
    const finding: Finding = {
      id,
      resultId,
      description: desc.text,
      incidental: f.incidental,
      citations: [cite],
      confidence: toConfidence(f.confidence, desc.grounded ? [] : ["ambiguous_language"]),
    };
    if (f.location) {
      const loc = groundLabel(f.location, findingSentence.text, "");
      if (loc.grounded) finding.location = loc.text;
    }
    if (f.previously_documented === true && /\b(unchanged|stable|previously|again (seen|noted)|known|prior|compared)\b/i.test(findingSentence.text))
      finding.previouslyDocumented = true;

    // R8: "no follow-up needed" only from exact words in or right after THIS finding's sentence.
    const noFuCite = pc.cite(f.no_follow_up_quote, doc.id, { exactOnly: true });
    if (f.no_follow_up_needed) {
      // This finding's own sentence, or the sentence immediately after it (never a neighbor's)...
      const adjacent =
        noFuCite &&
        !/\brecommend/i.test(findingSentence.text) &&
        ((noFuCite.start >= findingSentence.start && noFuCite.start < findingSentence.end) ||
          (noFuCite.start >= findingSentence.end && doc.text.slice(findingSentence.end, noFuCite.start).trim().length === 0));
      // ...or an Impression / Recommendation paragraph that names THIS finding ("No specific follow-up
      // for this cyst") and recommends nothing else.
      const namesThisFinding = (() => {
        if (!noFuCite || adjacent) return false;
        const paraStart = doc.text.lastIndexOf("\n\n", noFuCite.start) + 1;
        const paraEnd = (() => {
          const i = doc.text.indexOf("\n\n", noFuCite.end);
          return i < 0 ? doc.text.length : i;
        })();
        const para = doc.text.slice(paraStart, paraEnd);
        const others = para.split(/(?<=[.!?])\s+/).filter((x) => /\brecommend/i.test(x) && !statesNoFollowUp(x));
        if (others.length) return false;
        const nouns = (desc.text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !GENERIC_WORDS.has(w));
        const paraWords = new Set((para.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.replace(/s$/, "")));
        return nouns.some((w) => paraWords.has(w.replace(/s$/, "")));
      })();
      if (noFuCite && (adjacent || namesThisFinding) && statesNoFollowUp(noFuCite.quote)) {
        finding.noFollowUpNeeded = true;
        finding.citations.push(noFuCite);
      } else {
        pc.review({ targetId: id, documentId: doc.id, reason: "Model said no follow-up is needed, but the report's own words next to this finding do not say so", sources: ["ambiguous_language"] });
      }
    }

    if (f.recommendation && !finding.noFollowUpNeeded) {
      const recCite = pc.cite(f.recommendation.text, doc.id);
      if (!recCite) {
        // Never silently drop a possible recommendation: it goes to the review queue against the DOCUMENT.
        pc.reject("Recommendation not found verbatim", f.recommendation, { documentId: doc.id, sources: ["incomplete_extraction"] });
        pc.issue(doc.id, { kind: "other", message: `Possible follow-up recommendation could not be verified word-for-word ("${f.recommendation.text.slice(0, 100)}"). Please review the report.` });
      } else {
        const recSentence = sentenceAround(doc.text, recCite.start, recCite.end);
        // Timing words must be located exactly and lie inside the recommendation's sentence.
        const timingCite0 = pc.cite(f.recommendation.timing.timing_words, doc.id, { exactOnly: true, within: recSentence });
        const timingCite = timingCite0 && near(recSentence, timingCite0, 0) ? timingCite0 : null;
        // Anchors that point at THIS document resolve to its own dates; anything else ("after the
        // biopsy") stays unresolved and becomes a clarification question (never a guessed date).
        const anchorWords = f.recommendation.timing.anchor_words;
        const selfAnchor = anchorWords ? selfReferentialAnchor(anchorWords, doc) : null;
        const anchoredElsewhere = Boolean(anchorWords) && !selfAnchor;
        const anchor = anchoredElsewhere ? null : (selfAnchor?.date ?? doc.occurredAt?.slice(0, 10) ?? null);
        const anchorDescription = anchoredElsewhere ? anchorWords! : (selfAnchor?.description ?? `the ${examLabel}`);
        const { timing, why } = deriveTiming(f.recommendation.timing, timingCite, recSentence.text, anchor, anchorDescription);
        if (why && f.recommendation.timing.kind !== "unspecified")
          pc.review({ targetId: id, documentId: doc.id, reason: `${why}; timing treated as not documented`, sources: ["unclear_timing"] });
        finding.recommendation = {
          text: recCite.quote,
          timing,
          citations: timingCite && !near(recCite, timingCite, 0) ? [recCite, timingCite] : [recCite],
        };
        const conds = f.recommendation.conditions.filter((c) => pc.cite(c, doc.id, { exactOnly: true }));
        if (conds.length) finding.recommendation.conditions = conds;
        if (timing.kind === "unspecified" || (timing.kind === "interval" && !timing.anchor))
          finding.confidence = toConfidence(f.confidence, ["unclear_timing"]);
      }
    }

    if (!finding.recommendation && !finding.noFollowUpNeeded) continue; // nothing actionable to record
    pc.add("findings", finding);
    pc.add("edges", {
      id: stableId("edge", id, resultId, "recommended_by"),
      from: id,
      to: resultId,
      kind: "recommended_by",
      citations: [cite],
      confidence: { level: "high", sources: [] },
      status: "accepted",
    });
    signals.push({
      findingId: id,
      modality: f.recommendation?.modality ?? null,
      bodySite: f.recommendation?.body_site ?? f.location,
      laterality: f.laterality,
    });
  }

  pc.embedded(doc.id, out.embedded_instructions);
  return { runId, model, facts: pc.facts, rejected: pc.rejected, reviewQueue: pc.reviewQueue, issues: pc.issues, signals: { findings: signals } };
}

/**
 * "3 months from the date of this addendum", "...of this exam", "...after discharge": anchors that
 * point at the document itself, resolved to that document's own documented date. Only when the
 * words clearly refer to THIS document and the date is known; otherwise null (ask, don't guess).
 */
export function selfReferentialAnchor(words: string, doc: Document): { date: string; description: string } | null {
  const w = words.toLowerCase();
  if (/\b(this|the)\s+(addendum|amendment|amended report|corrected report)\b/.test(w)) {
    const d = doc.documentedAt ?? doc.availableAt;
    return d ? { date: d.slice(0, 10), description: `the date of this addendum (${d.slice(0, 10)})` } : null;
  }
  if (/\b(this|the|today'?s?)\s+(exam|examination|study|scan|procedure|report|visit)\b|\btoday\b/.test(w) && !/\b(prior|previous|last|next|follow-up)\b/.test(w)) {
    const d = doc.occurredAt ?? doc.documentedAt;
    return d ? { date: d.slice(0, 10), description: `the date of this ${doc.type === "visit_note" ? "visit" : "exam"} (${d.slice(0, 10)})` } : null;
  }
  if (/\bdischarge\b/.test(w) && doc.type === "discharge") {
    const d = doc.occurredAt ?? doc.documentedAt;
    return d ? { date: d.slice(0, 10), description: `discharge (${d.slice(0, 10)})` } : null;
  }
  return null;
}
