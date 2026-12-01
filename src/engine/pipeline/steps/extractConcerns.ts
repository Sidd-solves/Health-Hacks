/**
 * extract_concerns: from notes, orders and appointment records, extract the
 * documented clinical concerns (with the document's own status words), the
 * orders/referrals with their documented reasons, and appointments (what they
 * were for and whether they happened). Missing reason -> undefined; a plausible
 * reason may be offered ONLY as a separate ai_interpretation suggestion.
 */
import { z } from "zod";
import type { Appointment, Concern, Order } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { stableId } from "../../ids";
import { examTraits } from "../../rules/matching";
import { judgeConcerns, locateConcern, problemBlock, ruleStatus, RULE_TEXT, type JudgeItem } from "../concernStatus";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { checkConcernStatus, isUpgrade } from "../wording";
import { clipWords, dateAppearsIn, groundLabel, negatedInContext, normalizeIsoDate, sentenceAround } from "../grounding";
import { EmbeddedInstructions, ModelConfidence, PostCheck, toConfidence, type StepInput, type StepOutcome } from "./common";

export const PROMPT_VERSION = "extract_concerns@5";

const Output = z.object({
  concerns: z.array(
    z.object({
      label: z.string().describe("short label using the document's words, e.g. 'Evaluate for community-acquired pneumonia'"),
      status: z.enum(["suspected", "investigating", "established", "previously_considered", "not_pursued", "unclear"]),
      status_words: z.string().describe("the document's own words that set the status, verbatim"),
      quote: z.string().describe("verbatim sentence documenting the concern"),
      confidence: ModelConfidence,
    }),
  ),
  orders: z.array(
    z.object({
      label: z.string().describe("test/referral name as written, e.g. 'CT chest without contrast'"),
      kind: z.enum(["test", "imaging", "referral", "consult"]),
      quote: z.string().describe("verbatim text where it is ordered"),
      reason_quote: z.string().nullable().describe("verbatim text stating why it was ordered, else null"),
      reason: z.string().nullable().describe("the documented reason in a few words, else null"),
      concern_labels: z.array(z.string()).describe("labels (from concerns above) this order investigates"),
      ordered_date: z.string().nullable().describe("ISO date if written, else null"),
      status_words: z.string().nullable().describe("verbatim order status words if present (e.g. 'Status: Requested', 'canceled')"),
      canceled_or_replaced: z.enum(["no", "canceled", "replaced"]),
    }),
  ),
  appointments: z.array(
    z.object({
      quote: z.string().describe("verbatim text identifying the appointment"),
      date: z.string().nullable().describe("ISO date/time of the appointment if written"),
      status: z.enum(["scheduled", "attended", "canceled", "rescheduled", "no_show", "unknown"]),
      status_quote: z.string().nullable().describe("verbatim words that establish the status"),
      purpose: z.string().nullable().describe("what the visit was for, as written; null if not written"),
      purpose_quote: z.string().nullable(),
      department: z.string().nullable(),
      procedure_performed: z.string().nullable().describe("exam/procedure actually performed at this visit, if written"),
    }),
  ),
  suggested_reasons: z
    .array(z.object({ order_label: z.string(), text: z.string() }))
    .describe("ONLY for orders with no documented reason: a plausible reason, clearly an interpretation"),
  awaited_records: z
    .array(
      z.object({
        description: z.string().describe("what record is awaited, in the document's words, e.g. 'outside brain MRI report (08/20/2026, Summit Ridge Imaging)'"),
        quote: z.string().describe("verbatim sentence saying it will be obtained/reviewed"),
        source: z.string().nullable().describe("the outside organization holding it, if written"),
      }),
    )
    .optional()
    .describe("ONLY records the author says they will obtain or request from elsewhere and review before deciding (outside reports, images); not new orders"),
  embedded_instructions: EmbeddedInstructions,
});
type Output = z.infer<typeof Output>;

const SYSTEM = `${SHARED_RULES}

Task: reconstruct the clinical question from notes, order records and appointment records.
- concerns: what the clinician is investigating or treating. Status must match the words: "will evaluate for X" / "r/o X" = investigating; "possible/likely/suspected X" = suspected; "diagnosed with/known X" = established; "previously considered" = previously_considered; "no longer pursuing" = not_pursued.
- orders: every test, imaging study, referral or consult that is ordered/requested. If no reason is written, reason and reason_quote are null (do not infer). A reason may be suggested ONLY in suggested_reasons.
- appointments: only for appointment/scheduling records or notes that document an appointment. Status words matter: scheduled is not attended; canceled never happened. Purpose must be what the text says the visit was for.
- awaited_records: outside records the author says will be obtained/requested and reviewed (e.g. "will obtain outside MRI report"). Never invent results for them; hearsay about their content is not a finding.
Return empty arrays when there is nothing of a kind.`;

export async function runExtractConcerns(input: StepInput): Promise<StepOutcome> {
  const docs = input.documents;
  const res = await runStep(
    {
      step: "extract_concerns",
      model: MODELS.extraction,
      promptVersion: PROMPT_VERSION,
      effort: "medium",
      system: SYSTEM,
      prompt: `Existing concerns already in this case (reuse their labels when the same concern is meant):\n${
        input.state.concerns.map((c) => `- ${c.label}`).join("\n") || "(none)"
      }\n\nExisting orders already in this case (reuse their labels when the same test is meant):\n${
        input.state.orders.map((o) => `- ${o.label}`).join("\n") || "(none)"
      }\n\n${docs.map((d) => wrapDocument(d)).join("\n\n")}`,
      schema: Output,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: docs.map((d) => d.id) },
  );
  // Status: the rulebook decides clear cases; the AI judge breaks ties on borderline ones (one small call).
  const doc = docs[0];
  const verdicts: Verdicts = new Map();
  const judge: JudgeItem[] = [];
  for (const c of res.output.concerns) {
    const at = locateConcern(doc.text, c.quote);
    if (at < 0) continue;
    const block = problemBlock(doc.text, at, at + c.quote.trim().length);
    const linked = res.output.orders.filter((o) => o.concern_labels.some((l) => l.toLowerCase() === c.label.toLowerCase())).map((o) => o.label);
    const r = ruleStatus(block, linked.length > 0, c.label);
    if (r) verdicts.set(c.label, { status: r.status, reason: RULE_TEXT[r.rule], by: "rules" });
    else judge.push({ label: c.label, block, linkedOrders: linked });
  }
  if (judge.length) {
    try {
      const j = await judgeConcerns(judge, { patientId: input.patientId, trigger: input.trigger, documentId: doc.id });
      for (const [label, v] of j) verdicts.set(label, { status: v.status, reason: `${RULE_TEXT[v.rule] ?? v.reason} (AI judge: "${v.words}")`, by: "ai" });
    } catch {
      // judge unavailable: the model's status stands, still checked by the wording guard below
    }
  }
  return postCheck(res.output, input, res.runId, res.model, verdicts);
}

/**
 * A concern's condition without its hedge or workup words, for matching mentions across records:
 * "Possible iron deficiency anemia" / "Iron deficiency anemia" / "Evaluate for iron deficiency anemia".
 * Too short a remainder (a bare symptom word) never merges.
 */
/** The condition's own words without a leading hedge, keeping the original spelling ("Iron deficiency anemia"). */
export function coreText(label: string): string {
  return label.replace(/^(?:(?:possible|possibly|probable|probably|suspected|suspect|likely|presumed|presumptive|query|\?|evaluate for|evaluation for|evaluation of|rule out|r\/o|work-?up for|workup of|concern for|concerning for)\s+)+/i, "").trim();
}

export function coreKey(label: string): string {
  const k = label
    .toLowerCase()
    .replace(/^(?:(?:possible|possibly|probable|probably|suspected|suspect|likely|presumed|presumptive|query|\?|evaluate for|evaluation for|evaluation of|rule out|r\/o|work-?up for|workup of|concern for|concerning for|known|history of|h\/o|new)\s+)+/, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return k.split(" ").filter((w) => w.length > 2).length >= 2 ? k : "";
}

export type Verdicts = Map<string, { status: Concern["status"]; reason: string; by: "rules" | "ai" }>;

export function postCheck(out: Output, input: StepInput, runId: string, model: string, verdicts: Verdicts = new Map()): StepOutcome {
  const pc = new PostCheck(input.documents);
  const doc = input.documents[0];
  const concernIdByLabel = new Map<string, string>();
  const concernIdByCore = new Map<string, string>();
  for (const c of input.state.concerns) {
    concernIdByLabel.set(c.label.toLowerCase(), c.id);
    if (coreKey(c.label)) concernIdByCore.set(coreKey(c.label), c.id);
  }

  for (const c of out.concerns) {
    const cite = pc.cite(c.quote, doc.id);
    if (!cite) {
      pc.reject("Concern quote not found in document", c, { documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    // Status is judged on the document's OWN located words (never the model's claimed words), in their sentence.
    const wordsCite = pc.cite(c.status_words, doc.id);
    const anchor = wordsCite ?? cite;
    const ctx = sentenceAround(doc.text, anchor.start, anchor.end);
    const wording = checkConcernStatus(ctx.text, c.status);
    // A concern already in the case (the model reused its label) keeps its grounded label, and keeps its
    // status when this document's words don't support a new one: a later mention must not degrade it.
    // The same condition written with or without its hedge ("Possible iron deficiency anemia" on Apr 6,
    // "Iron deficiency anemia" on Apr 20) is ONE question whose status changed, not two concerns.
    const reused = input.state.concerns.find((x) => x.label.toLowerCase() === c.label.toLowerCase()) ?? input.state.concerns.find((x) => coreKey(x.label) && coreKey(x.label) === coreKey(c.label));
    let status: Concern["status"] = wording.ok ? c.status : reused ? reused.status : wording.allowed.includes("investigating") ? "investigating" : "unclear";
    const quoteSentence = sentenceAround(doc.text, cite.start, cite.end).text;
    if (status === "established" && negatedInContext(cite.quote, quoteSentence)) status = "unclear";
    const verdict = verdicts.get(c.label);
    if (verdict) status = verdict.status;
    // Safety net after any verdict: a negated diagnosis is never "established".
    if (status === "established" && negatedInContext(cite.quote, quoteSentence)) status = "unclear";
    const downgraded = status !== c.status;
    if (downgraded)
      pc.review({ documentId: doc.id, reason: `Wording guard: "${c.status}" is not supported by "${ctx.text.trim().slice(0, 120)}"; kept as "${status}"`, sources: ["ambiguous_language"] });
    // The label shown must be made of the document's words, and never upgrade them.
    const g = groundLabel(c.label, quoteSentence, cite.quote);
    // A reused hedged label ("Possible iron deficiency anemia") whose condition this record states
    // plainly becomes the condition itself, so the current heading matches the current evidence.
    const plain = coreText(c.label);
    const hedge = plain ? c.label.slice(0, c.label.length - plain.length).trim().toLowerCase() : "";
    const plainHere = !!hedge && quoteSentence.toLowerCase().includes(plain.toLowerCase()) && !quoteSentence.toLowerCase().includes(hedge) && !isUpgrade(ctx.text, plain);
    const label = plainHere ? plain.charAt(0).toUpperCase() + plain.slice(1) : reused && !g.grounded ? reused.label : isUpgrade(ctx.text, g.text) ? cite.quote : g.text;
    const existing = concernIdByLabel.get(label.toLowerCase()) ?? concernIdByLabel.get(c.label.toLowerCase()) ?? concernIdByCore.get(coreKey(label)) ?? concernIdByCore.get(coreKey(c.label));
    const id = existing ?? stableId("concern", input.patientId, label.toLowerCase());
    concernIdByLabel.set(label.toLowerCase(), id);
    concernIdByLabel.set(c.label.toLowerCase(), id);
    if (coreKey(label)) concernIdByCore.set(coreKey(label), id);
    const concern: Concern = {
      id,
      label,
      status,
      provenance: doc.type === "patient_message" ? "patient_reported" : "clinician_opinion",
      citations: [cite],
      confidence: toConfidence(c.confidence, downgraded || !g.grounded ? ["ambiguous_language"] : []),
    };
    const prior = input.state.concerns.find((x) => x.id === id);
    // When the status changes, the record that changed it is cited first; earlier words stay in the journey.
    if (prior) concern.citations = prior.status !== status ? dedupeCites([cite, ...prior.citations]) : dedupeCites([...prior.citations, cite]);
    // The question's journey: one step per record that spoke to it.
    const reason = verdict?.reason ?? "Set from the note's own words (checked by the wording guard).";
    concern.statusReason = { text: reason, by: verdict?.by ?? "ai" };
    concern.history = [
      ...(prior?.history ?? []).filter((h) => h.documentId !== doc.id),
      { documentId: doc.id, at: (doc.occurredAt ?? doc.receivedAt).slice(0, 10), status, citation: wordsCite ?? cite, reason, by: verdict?.by ?? "ai" },
    ];
    pc.add("concerns", concern);
  }

  for (const o of out.orders) {
    const cite = pc.cite(o.quote, doc.id);
    if (!cite) {
      pc.reject("Order quote not found in document", o, { documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    const reasonCite = pc.cite(o.reason_quote, doc.id);
    const orderSentence = sentenceAround(doc.text, cite.start, cite.end).text;
    const label = groundLabel(o.label, orderSentence, cite.quote).text;
    const id = stableId("order", input.patientId, orderKey(label));
    // Canceled/replaced only when the located status words say so (never on the model's word alone).
    const statusCite = pc.cite(o.status_words, doc.id);
    const statusText = statusCite ? sentenceAround(doc.text, statusCite.start, statusCite.end).text : "";
    const state: Order["state"] =
      o.canceled_or_replaced === "canceled" && /\b(cancel+ed|discontinued|voided)\b/i.test(statusText)
        ? "canceled"
        : o.canceled_or_replaced === "replaced" && /\b(replaced|instead|changed to|superseded)\b/i.test(statusText)
          ? "replaced"
          : "requested";
    if (o.canceled_or_replaced !== "no" && state === "requested")
      pc.review({ documentId: doc.id, reason: `Order "${label}" marked ${o.canceled_or_replaced} without supporting words; kept as requested`, sources: ["ambiguous_language"] });
    const order: Order = {
      id,
      kind: o.kind,
      label,
      concernIds: o.concern_labels.map((l) => concernIdByLabel.get(l.toLowerCase())).filter((x): x is string => Boolean(x)),
      state,
      citations: dedupeCites([cite, ...(reasonCite ? [reasonCite] : []), ...(state !== "requested" && statusCite ? [statusCite] : [])]),
    };
    // A reason is kept only if its quote was found and the reason uses its words (R4).
    // If the model's short wording isn't fully grounded but the reason passage WAS found, show the
    // documented words themselves: a documented reason must never be displayed as "not documented".
    if (reasonCite) {
      const r = o.reason ? groundLabel(o.reason, sentenceAround(doc.text, reasonCite.start, reasonCite.end).text, "") : { grounded: false, text: "" };
      order.reason = r.grounded ? r.text : clipWords(reasonCite.quote, 140);
    }
    // An order date is kept only if it appears in the document; otherwise the document's own date.
    const od = normalizeIsoDate(o.ordered_date);
    if (od && dateAppearsIn(od, doc.text)) order.orderedAt = od;
    else if (doc.occurredAt) order.orderedAt = doc.occurredAt;
    // Merge with an existing order for the same test (e.g. the note and the order record).
    const prior = input.state.orders.find((x) => x.id === id) ?? pc.facts.orders?.find((x) => x.id === id);
    if (prior) {
      order.citations = dedupeCites([...prior.citations, ...order.citations]);
      order.concernIds = [...new Set([...prior.concernIds, ...order.concernIds])];
      if (!order.reason && prior.reason) order.reason = prior.reason;
      // An order is dated when it was first written. A later record that mentions the same test
      // ("Data: ... ferritin 6") never moves that date (it would make the earlier result look early).
      if (prior.orderedAt && (!order.orderedAt || prior.orderedAt.slice(0, 10) < order.orderedAt.slice(0, 10))) order.orderedAt = prior.orderedAt;
      pc.facts.orders = pc.facts.orders?.filter((x) => x.id !== id);
    }
    pc.add("orders", order);
    for (const cid of order.concernIds) {
      pc.add("edges", {
        id: stableId("edge", order.id, cid, "investigates"),
        from: order.id,
        to: cid,
        kind: "investigates",
        citations: [order.citations[order.citations.length - 1]],
        confidence: { level: "high", sources: [] },
        status: "accepted",
      });
    }
  }

  for (const a of out.appointments) {
    const cite = pc.cite(a.quote, doc.id);
    if (!cite) {
      pc.reject("Appointment quote not found", a, { documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    // Status words must be located exactly (no fuzzy match: "did NOT attend" vs "did attend").
    const near = { start: cite.start - 400, end: cite.end + 600 };
    const statusCite = pc.cite(a.status_quote, doc.id, { exactOnly: true, within: near });
    const purposeCite = pc.cite(a.purpose_quote, doc.id, { within: near });
    // Status is derived IN CODE from the located words; the model's label is only a hint.
    const status = appointmentStatusFromWords(statusCite ? sentenceAround(doc.text, statusCite.start, statusCite.end).text : "");
    const appt: Appointment = {
      id: stableId("appointment", doc.id, a.quote),
      documentId: doc.id,
      status,
      relatedOrderIds: [],
      citations: dedupeCites([cite, ...(statusCite ? [statusCite] : []), ...(purposeCite ? [purposeCite] : [])]),
      confidence: toConfidence(undefined, status === "unknown" || status !== a.status ? ["ambiguous_language"] : []),
    };
    const ad = normalizeIsoDate(a.date);
    if (ad && dateAppearsIn(ad, doc.text, { impliedYear: (doc.occurredAt ?? doc.documentedAt ?? "").slice(0, 4) })) appt.scheduledFor = ad;
    if (a.purpose && purposeCite) appt.purpose = groundLabel(a.purpose, sentenceAround(doc.text, purposeCite.start, purposeCite.end).text, purposeCite.quote).text;
    if (a.department) {
      const dep = groundLabel(a.department, doc.text.slice(0, 3000), "");
      if (dep.grounded) appt.department = dep.text;
    }
    pc.add("appointments", appt);
  }

  for (const s of out.suggested_reasons) {
    const order = pc.facts.orders?.find((o) => o.label.toLowerCase() === s.order_label.toLowerCase());
    if (order && !order.reason)
      pc.add("suggestedReasons", {
        orderId: order.id,
        text: s.text,
        provenance: "ai_interpretation",
        confidence: { level: "low", sources: ["missing_source_info"], wouldResolve: "The ordering clinician documenting the reason" },
      });
  }

  // Records the clinician is waiting for (an outside report): a review task, created by the rules.
  const awaitedRecords: { description: string; citation: NonNullable<ReturnType<typeof pc.cite>>; source: string | null }[] = [];
  for (const a of out.awaited_records ?? []) {
    const citation = pc.cite(a.quote, doc.id);
    if (!citation) {
      pc.reject("Awaited-record sentence not found verbatim", a);
      continue;
    }
    awaitedRecords.push({ description: a.description.trim().slice(0, 160), citation, source: a.source });
  }

  pc.embedded(doc.id, out.embedded_instructions);
  return { runId, model, facts: pc.facts, rejected: pc.rejected, reviewQueue: pc.reviewQueue, issues: pc.issues, signals: { awaitedRecords } };
}

/** Appointment status from the record's own words. Anything unclear is "unknown" (never assumed attended). */
export function appointmentStatusFromWords(t: string): Appointment["status"] {
  const s = t.toLowerCase().replace(/\s+/g, " ");
  if (!s.trim()) return "unknown";
  // 1. An explicit "Status: X" value wins.
  const field = /\bstatus\s*[:=-]\s*([a-z][a-z -]*)/.exec(s)?.[1]?.trim() ?? "";
  const fromValue = (v: string): Appointment["status"] | null => {
    if (/^(no[- ]?show|lwbs|left without being seen|did not (attend|show))/.test(v)) return "no_show";
    if (/^cancel/.test(v)) return "canceled";
    if (/^resched/.test(v)) return "rescheduled";
    if (/^(attended|completed|checked[- ]?(in|out)|arrived|kept|showed|seen|visit completed)\b/.test(v)) return "attended";
    if (/^(scheduled|booked|confirmed|pending|upcoming|pre-?registered)\b/.test(v)) return "scheduled";
    return null;
  };
  const v = field ? fromValue(field) : null;
  if (v) return v;
  // 2. Otherwise read the phrasing, future/negative first.
  if (/\bno[- ]?show\b|\blwbs\b|left without being seen|did not (attend|show|arrive|come)|didn.?t (attend|show|come)|failed to (attend|show)/.test(s)) return "no_show";
  if (/\bcancel+ed\b|\bcancel+ation\b/.test(s)) return "canceled";
  if (/\bresched(uled)?\b/.test(s)) return "rescheduled";
  if (/\b(to be|will be|yet to be|not yet|awaiting|pending)\s+(seen|completed|checked|done|performed)\b/.test(s)) return "scheduled";
  if (/\b(not|never) (attended|seen|completed|checked)\b/.test(s)) return "unknown";
  if (/\b(visit|appointment|exam|procedure) (was )?completed\b|\b(attended|checked[- ]in|checked[- ]out|arrived|kept|showed up|was seen)\b/.test(s)) return "attended";
  if (/\b(scheduled|booked|confirmed|upcoming)\b/.test(s)) return "scheduled";
  return "unknown";
}

/**
 * Order identity: imaging/procedures are keyed on modality + body sites + side
 * ("Chest CT w/o contrast" == "CT CHEST WITHOUT CONTRAST"); labs and anything
 * without a recognizable modality on the normalized label.
 */
export function orderKey(label: string): string {
  const t = examTraits(label);
  if (t.modality && t.modality !== "lab" && t.sites.length) return `${t.modality}|${[...t.sites].sort().join(",")}|${t.laterality ?? ""}`;
  return normalizeOrderLabel(label);
}

export function normalizeOrderLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/\bw\/o\b|\bwithout\b/g, "wo")
    .replace(/\bw\/\b|\bwith\b/g, "w")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupeCites<T extends { documentId: string; start: number; end: number }>(xs: T[]): T[] {
  return xs.filter((x, i, a) => a.findIndex((y) => y.documentId === x.documentId && y.start === x.start && y.end === x.end) === i);
}
