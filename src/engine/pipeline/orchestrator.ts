/**
 * Orchestrator: trigger -> AI steps -> post-checks -> events -> rules pass.
 *
 *   document.confirmed -> by type: extract_concerns | contextualize_result |
 *     find_incidental | find_barriers, plus review_completion for open tasks
 *     (independent steps run in parallel) -> check_completeness ->
 *     assess_uncertainty -> rules pass (result linking, task creation with
 *     dedupe/copy-forward, completion, documented decisions, barriers ->
 *     coordination actions, conflicts, clarifying questions, owner proposals).
 *   clock advance -> rules pass (+ escalation proposals where warranted).
 *   document.amended -> the new version is processed; tasks whose evidence
 *     cited the old version are reopened and reassessed.
 *
 * Only verified facts become events. Every rule decision is written as a
 * system event with { kind: "system", rule } so the audit trail explains itself.
 */
import type { Actor, CaseState, Citation, Document, Order, Task } from "@/shared/types";
import { getStore } from "../db";
import { now } from "../clock";
import { stableId } from "../ids";
import { appendEvents, type EventInput } from "../events/append";
import { loadCase } from "../service/caseStore";
import type { ProjectedCase } from "../projector/project";
import { isClosed } from "../projector/project";
import { CONFIG } from "../config";
import { runExtractConcerns } from "./steps/extractConcerns";
import { runContextualizeResult, type ResultDescriptor } from "./steps/contextualizeResult";
import { runFindIncidental } from "./steps/findIncidental";
import { runFindBarriers } from "./steps/findBarriers";
import { runReviewCompletion, type ReviewOutput } from "./steps/reviewCompletion";
import { recordUncertaintyRun, runCheckCompleteness, runProposeEscalation, runProposeOwner } from "./steps/secondary";
import type { StepInput, StepOutcome } from "./steps/common";
import { bestOrderMatch, gateEvidence, predates } from "../rules/matching";
import { decideOutcome } from "../rules/completion";
import { classifyRecommendation, orderFulfilsRecommendation } from "../rules/dedupe";
import { appointmentStatusConflicts, completionClaimConflicts, conflictFromInconsistency, lateralityConflicts, sameSubject, valueConflicts } from "../rules/conflicts";
import { addDuration, evaluateTiming } from "../rules/timing";
import { decideEscalation } from "../rules/escalation";
import { outputLooksSteered } from "./injection";
import { clipWords, dateAppearsIn, negatedMatch, normalizeIsoDate, parseTimingWords, sentenceAround } from "./grounding";
import { examTraits, modalitiesIn, orderNumberNear, testNamedIn } from "../rules/matching";
import { withPatientLock } from "../service/locks";
import type { ReviewQueueItem } from "../events/payloads";

/** A consented visit conversation (ambient transcript): what was said, not what was ordered or signed. */
export function isConversationDoc(d?: Pick<Document, "title" | "source">): boolean {
  return !!d && /\b(conversation|transcript)\b/i.test(`${d.title} ${d.source.name}`) && !/\bcall\b/i.test(d.title);
}

/** A written record (order, referral, signed note) that names this order's test, or null. */
export function writtenMention(o: Order, state: CaseState): { doc: Document; cite: Citation } | null {
  const mods = modalitiesIn(o.label);
  const sites = examTraits(o.label).sites;
  // Body parts outside the site vocabulary ("shoulder", "knee") still have to match in words.
  const STOP = new Set(["with", "without", "contrast", "right", "left", "bilateral", "study", "exam", "order", "referral", "scan", "imaging"]);
  const partWords = (o.label.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOP.has(w) && !modalitiesIn(w).size);
  for (const d of state.documents) {
    if (isConversationDoc(d) || !["order", "referral", "visit_note", "consult_note", "correspondence", "imaging_report", "lab_report"].includes(d.type)) continue;
    for (const sentence of d.text.split(/(?<=[.!?])\s+|\n+/)) {
      const sm = modalitiesIn(sentence);
      const sameSite = sites.length ? sites.some((x) => examTraits(sentence).sites.includes(x)) : !partWords.length || partWords.some((w) => sentence.toLowerCase().includes(w));
      const hit = testNamedIn(o.label, sentence) || ([...mods].some((m) => sm.has(m)) && sameSite);
      if (!hit) continue;
      const start = d.text.indexOf(sentence);
      if (start >= 0) return { doc: d, cite: { documentId: d.id, start, end: start + sentence.length, quote: sentence } };
    }
  }
  return null;
}

/** A documented decision must be stated in the cited words, not just claimed by the model. */
const DECISION_WORDS = {
  declined: /\b(declin\w*|refus\w*|does not (wish|want)|doesn'?t (wish|want)|not interested|opts? (out|not)|prefers? not)\b/i,
  deferred: /\b(defer\w*|postpon\w*|hold off|on hold|revisit|reassess|re-?evaluate (at|in|on)|wait (until|for)|delay\w*)\b/i,
  replaced: /\b(instead|rather than|in lieu|proceed(ing)? directly|alternative|change[ds]? (the )?plan|no longer (need|needed|plan))\b/i,
  reviewed: /\b(review(ed)?|discussed|went over|called .{0,40}(result|mri|ct|scan|report)|results? (note|discussed|reviewed)|no further (follow[- ]?up|imaging))\b/i,
};

const sys = (rule: string): Actor => ({ kind: "system", rule });

const STEPS_BY_TYPE: Record<Document["type"], ("concerns" | "result" | "incidental" | "barriers")[]> = {
  visit_note: ["concerns", "incidental", "barriers"],
  consult_note: ["concerns", "incidental", "barriers"],
  discharge: ["concerns", "incidental", "barriers"],
  order: ["concerns"],
  appointment: ["concerns", "barriers"],
  referral: ["concerns", "barriers"],
  correspondence: ["concerns", "barriers"],
  patient_message: ["barriers"],
  imaging_report: ["result", "incidental"],
  lab_report: ["result", "incidental"],
  outside_record: ["result", "incidental", "concerns"],
  fhir_resource: ["concerns"],
};

export interface ProcessReport {
  documentId: string;
  steps: { step: string; runId?: string; ok: boolean; error?: string; facts: number; rejected: number }[];
  events: number;
}

function stepInput(pc: ProjectedCase, doc: Document, trigger: string): StepInput {
  return { patientId: pc.state.patient.id, trigger, documents: [doc], state: pc.state, extras: pc.extras };
}

function countFacts(o: StepOutcome) {
  return Object.values(o.facts).reduce((n, arr) => n + ((arr as unknown[] | undefined)?.length ?? 0), 0);
}

function extractionEvent(patientId: string, step: string, o: StepOutcome, documentIds: string[], extra: Partial<EventInput<"extraction.completed">["payload"]> = {}): EventInput {
  // Quarantine: if a document carried embedded instructions and the output looks steered, nothing is applied.
  const steered = o.issues.some((i) => i.issue.kind === "embedded_instructions_ignored") && outputLooksSteered(o.facts);
  return {
    patientId,
    type: "extraction.completed",
    actor: { kind: "ai", step: step as never, model: o.model, runId: o.runId },
    payload: {
      runId: o.runId,
      step: step as never,
      documentIds,
      facts: steered ? {} : o.facts,
      rejected: steered ? [{ reason: "Output quarantined: looked steered by embedded instructions", item: o.facts }] : o.rejected,
      reviewQueue: steered ? [...o.reviewQueue, { documentId: documentIds[0], reason: "Output quarantined (embedded instructions)", sources: ["model_uncertain"] }] : o.reviewQueue,
      issues: o.issues,
      ...extra,
    },
  };
}

/** Process one confirmed document end to end. Never throws for a single step failure. */
const inFlight = new Set<string>();

export async function processDocument(documentId: string, trigger = `document.confirmed ${documentId}`): Promise<ProcessReport> {
  const store = getStore();
  const row0 = await store.getDocument(documentId);
  if (!row0) throw new Error(`document ${documentId} not found`);
  if (!row0.document.patientId) throw new Error(`document ${documentId} has no confirmed patient`);
  // A document is processed exactly once (double-clicked confirms, retries, re-scheduled after()).
  if (inFlight.has(documentId)) return { documentId, steps: [], events: 0 };
  inFlight.add(documentId);
  try {
    return await processDocumentInner(documentId, trigger);
  } finally {
    inFlight.delete(documentId);
  }
}

async function processDocumentInner(documentId: string, trigger: string): Promise<ProcessReport> {
  const store = getStore();
  const row = await store.getDocument(documentId);
  if (!row) throw new Error(`document ${documentId} not found`);
  const doc = row.document;
  const patientId = doc.patientId!;
  if (doc.status !== "extracting" || !doc.confirmedBy) return { documentId, steps: [], events: 0 };
  const report: ProcessReport = { documentId, steps: [], events: 0 };

  doc.status = "extracting";
  await store.updateDocument(documentId, doc);

  let pc = await loadCase(patientId);
  const input = stepInput(pc, doc, trigger);
  const kinds = STEPS_BY_TYPE[doc.type] ?? ["concerns"];
  const priorDocs = pc.state.documents.filter((d) => d.id !== doc.id && d.status !== "failed").slice(-6);
  const hasOpenTasks = pc.state.tasks.some((t) => !isClosed(t, pc.state.asOf));

  type Named = { name: string; run: () => Promise<StepOutcome> };
  const jobs: Named[] = [];
  if (kinds.includes("concerns")) jobs.push({ name: "extract_concerns", run: () => runExtractConcerns(input) });
  if (kinds.includes("result")) jobs.push({ name: "contextualize_result", run: () => runContextualizeResult(input, { priorDocs }) });
  if (kinds.includes("incidental")) jobs.push({ name: "find_incidental", run: () => runFindIncidental(input) });
  if (kinds.includes("barriers") && (hasOpenTasks || doc.type === "patient_message")) jobs.push({ name: "find_barriers", run: () => runFindBarriers(input) });
  if (hasOpenTasks && doc.type !== "order") jobs.push({ name: "review_completion", run: () => runReviewCompletion(input) });

  // Independent steps run in parallel; each has its own AIRun.
  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const outcomes: { name: string; o: StepOutcome }[] = [];
  const events: EventInput[] = [];
  settled.forEach((s, i) => {
    const name = jobs[i].name;
    if (s.status === "fulfilled") {
      outcomes.push({ name, o: s.value });
      report.steps.push({ step: name, runId: s.value.runId, ok: true, facts: countFacts(s.value), rejected: s.value.rejected.length });
      events.push(extractionEvent(patientId, name, s.value, [doc.id]));
    } else {
      const error = s.reason instanceof Error ? s.reason.message : String(s.reason);
      report.steps.push({ step: name, ok: false, error, facts: 0, rejected: 0 });
    }
  });
  for (const ev of events) {
    try {
      await appendEvents([ev]);
      report.events += 1;
    } catch (e) {
      const step = (ev.payload as { step?: string }).step ?? "step";
      const st = report.steps.find((x) => x.step === step);
      if (st) {
        st.ok = false;
        st.error = `Output could not be recorded: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
  }

  // Second pass (extraction quality signal only).
  const extractedSummary = outcomes
    .flatMap(({ o }) => [
      ...(o.facts.concerns ?? []).map((c) => `concern: ${c.label}`),
      ...(o.facts.orders ?? []).map((x) => `order: ${x.label}`),
      ...(o.facts.findings ?? []).map((f) => `finding: ${f.description}${f.recommendation ? ` -> ${f.recommendation.text}` : ""}`),
      ...(o.facts.barriers ?? []).map((b) => `barrier: ${b.kind}`),
    ])
    .join("\n");
  const reviewItems: { documentId: string; reason: string; sources: never[] }[] = [];
  let completenessRun: string | undefined;
  if (outcomes.length && ["imaging_report", "lab_report", "outside_record", "visit_note", "consult_note", "discharge"].includes(doc.type)) {
    try {
      const cc = await runCheckCompleteness(input, extractedSummary);
      completenessRun = cc.runId;
      reviewItems.push(...(cc.review as never[]));
      report.steps.push({ step: "check_completeness", runId: cc.runId, ok: true, facts: 0, rejected: 0 });
    } catch (e) {
      report.steps.push({ step: "check_completeness", ok: false, error: e instanceof Error ? e.message : String(e), facts: 0, rejected: 0 });
    }
  }

  // assess_uncertainty (deterministic): combine signals into the review queue and finalize the document status.
  const failed = report.steps.filter((s) => !s.ok);
  const allReview = [...outcomes.flatMap(({ o }) => o.reviewQueue), ...reviewItems];
  const failureItems = failed.map((f) => ({ documentId: doc.id, reason: `${f.step} failed: ${f.error}`, sources: ["model_uncertain"] })) as never[];
  allReview.push(...failureItems);
  const lowConfidence = outcomes.flatMap(({ o }) => (o.facts.findings ?? []).filter((f) => f.confidence.level === "low").map((f) => f.id));
  for (const id of lowConfidence) allReview.push({ targetId: id, documentId: doc.id, reason: "Low extraction confidence", sources: ["model_uncertain"] } as never);
  const uncertaintyRun = await recordUncertaintyRun(
    patientId,
    trigger,
    [doc.id],
    { reviewItems: allReview.length, failedSteps: failed.map((f) => f.step), lowConfidence, completenessRun },
    allReview.length > 0,
  );
  const allFailed = jobs.length > 0 && failed.length === jobs.length;
  await appendEvents([
    {
      patientId,
      type: "extraction.completed",
      actor: { kind: "ai", step: "assess_uncertainty", model: "deterministic-rules (no model call)", runId: uncertaintyRun },
      payload: {
        runId: uncertaintyRun,
        step: "assess_uncertainty",
        documentIds: [doc.id],
        facts: {},
        rejected: [],
        reviewQueue: reviewItems.concat(failureItems),
        documentStatus: allFailed ? "needs_attention" : "ready",
      },
    },
  ]);
  report.events += 1;
  doc.status = allFailed ? "needs_attention" : "ready";
  await store.updateDocument(documentId, doc);

  // Rules pass with the new facts.
  pc = await loadCase(patientId);
  const injected = doc.issues.some((i) => i.kind === "embedded_instructions_ignored");
  const descriptor = outcomes.find((x) => x.name === "contextualize_result")?.o.signals?.descriptor as ResultDescriptor | undefined;
  const inconsistencies = outcomes.flatMap(({ o }) => o.facts.inconsistencies ?? []);
  const assessments = injected
    ? [] // decisions from a document carrying embedded instructions are never auto-applied (R12)
    : ((outcomes.find((x) => x.name === "review_completion")?.o.signals?.assessments as ReviewOutput["assessments"] | undefined) ?? []);
  const awaitedRecords = (outcomes.find((x) => x.name === "extract_concerns")?.o.signals?.awaitedRecords as RulesContext["awaitedRecords"]) ?? [];
  report.events += await rulesPass(patientId, trigger, { newDoc: doc, descriptor, inconsistencies, assessments, awaitedRecords });
  return report;
}

interface RulesContext {
  newDoc?: Document;
  descriptor?: ResultDescriptor;
  inconsistencies?: { description: string; citations: { documentId: string; start: number; end: number; quote: string }[] }[];
  assessments?: ReviewOutput["assessments"];
  /** Outside records the author is waiting to review (become result_review tasks). */
  awaitedRecords?: { description: string; citation: { documentId: string; start: number; end: number; quote: string }; source: string | null }[];
  /** Run escalation decisions (clock advance). */
  escalate?: boolean;
}

/** The deterministic rules pass. Returns the number of events written. */
export async function rulesPass(patientId: string, trigger: string, ctx: RulesContext = {}): Promise<number> {
  return withPatientLock(patientId, () => rulesPassInner(patientId, trigger, ctx));
}

async function rulesPassInner(patientId: string, trigger: string, ctx: RulesContext): Promise<number> {
  let written = 0;
  const write = async (evs: EventInput[]) => {
    if (!evs.length) return;
    const r = await appendEvents(evs);
    written += r.events.length - r.duplicates;
  };
  let pc = await loadCase(patientId);
  let state = pc.state;
  const t = state.asOf;
  const doc = ctx.newDoc;

  // 1. Result -> order linking (rules, not the model). The new result first; then any earlier result
  //    that arrived before its order (an ED report filed before the ED note that ordered it).
  const docText = new Map(state.documents.map((d) => [d.id, d.text]));
  const orderNumbers = (o: (typeof state.orders)[number]) =>
    o.citations.map((c) => orderNumberNear(docText.get(c.documentId) ?? "", c)).filter((x): x is string => Boolean(x));
  const linkCandidates: { result: (typeof state.results)[number]; text: string; examDate?: string | null; orderReference?: string | null; retro: boolean }[] = [];
  if (doc && ctx.descriptor) {
    const result = state.results.find((r) => r.documentId === doc.id);
    if (result && !result.orderId)
      linkCandidates.push({
        result,
        text: [ctx.descriptor.modality, ctx.descriptor.body_site, ctx.descriptor.laterality !== "none" && ctx.descriptor.laterality !== "unknown" ? ctx.descriptor.laterality : "", doc.title].filter(Boolean).join(" "),
        examDate: ctx.descriptor.exam_date ?? doc.occurredAt,
        orderReference: ctx.descriptor.order_reference,
        retro: false,
      });
  }
  for (const r of state.results) {
    if (r.orderId || linkCandidates.some((c) => c.result.id === r.id)) continue;
    const rdoc = state.documents.find((d) => d.id === r.documentId);
    if (!rdoc || rdoc.status !== "ready" || rdoc.issues.some((i) => i.kind === "duplicate_suspected" || i.kind === "patient_match_uncertain")) continue;
    if (state.edges.some((e) => e.kind === "result_of" && e.from === r.id)) continue; // already decided (incl. rejected)
    linkCandidates.push({ result: r, text: `${rdoc.title} ${r.summary}`, examDate: rdoc.occurredAt, orderReference: null, retro: true });
  }
  for (const cand of linkCandidates) {
    const result = cand.result;
    {
      // An amended report answers the same order as the report it corrects.
      const amendedDocId = state.documents.find((d) => d.id === result.documentId)?.amends;
      const amendedResult = amendedDocId ? state.results.find((r) => r.documentId === amendedDocId && r.orderId) : undefined;
      const amendedOrder = amendedResult ? state.orders.find((o) => o.id === amendedResult.orderId) : undefined;
      const best = amendedOrder
        ? {
            order: amendedOrder,
            score: 1,
            reasons: ["Amends the report already linked to this order"],
            confidence: { level: "high" as const, sources: [] },
          }
        : bestOrderMatch({ text: cand.text, examDate: cand.examDate, orderReference: cand.orderReference }, state.orders, {
            orderNumbers,
            isResulted: (o) => state.results.some((r) => r.orderId === o.id && r.id !== result.id),
          });
      // Retro links are only made automatically when the match is unambiguous.
      if (best && (!cand.retro || best.confidence.level === "high")) {
        await write([
          {
            patientId,
            type: "result.linked",
            actor: sys("matching.resultToOrder"),
            payload: { resultId: result.id, orderId: best.order.id, match: best.confidence, reasons: best.reasons },
          },
          {
            patientId,
            type: "edge.proposed",
            actor: sys("matching.resultToOrder"),
            payload: {
              edge: {
                id: stableId("edge", result.id, best.order.id, "result_of"),
                from: result.id,
                to: best.order.id,
                kind: "result_of",
                citations: result.summaryCitations.slice(0, 1).concat(best.order.citations.slice(0, 1)),
                confidence: best.confidence,
                status: best.confidence.level === "high" ? "accepted" : "proposed",
              },
            },
          },
        ]);
        // One report can answer several orders placed together (a panel report with TSH and CMP).
        const rtext = docText.get(result.documentId) ?? "";
        const extra = state.orders.filter(
          (o) =>
            o.id !== best.order.id &&
            o.citations[0]?.documentId === best.order.citations[0]?.documentId &&
            !state.results.some((r) => r.orderId === o.id) &&
            !(cand.examDate && o.orderedAt && predates(cand.examDate, o.orderedAt)) &&
            testNamedIn(o.label, rtext),
        );
        await write(
          extra.map((o) => ({
            patientId,
            type: "edge.proposed" as const,
            actor: sys("matching.resultToOrderSet"),
            payload: {
              edge: {
                id: stableId("edge", result.id, o.id, "result_of"),
                from: result.id,
                to: o.id,
                kind: "result_of" as const,
                citations: result.summaryCitations.slice(0, 1).concat(o.citations.slice(0, 1)),
                confidence: { level: "high" as const, sources: [] },
                status: "accepted" as const,
              },
            },
          })),
        );
      }
    }
  }

  // 2. Conflicts from located inconsistencies + structured checks.
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  const conflictEvents: EventInput[] = [];
  for (const inc of ctx.inconsistencies ?? []) {
    // Rules decide: both quotes must be about the same thing, or it is not a contradiction.
    if (!inc.citations[0] || !inc.citations[1] || !sameSubject(inc.citations[0].quote, inc.citations[1].quote)) continue;
    const c = conflictFromInconsistency(inc.description, inc.citations[0], inc.citations[1], dates);
    if (!state.conflicts.some((x) => x.id === c.id)) conflictEvents.push({ patientId, type: "conflict.detected", actor: sys("conflicts.inconsistency"), payload: { conflict: c } });
  }
  for (const c of [...appointmentStatusConflicts(state), ...completionClaimConflicts(state), ...valueConflicts(state), ...lateralityConflicts(state)].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i))
    if (!state.conflicts.some((x) => x.id === c.id)) conflictEvents.push({ patientId, type: "conflict.detected", actor: sys("conflicts.appointmentStatus"), payload: { conflict: c } });
  await write(conflictEvents);

  // 3. Tasks from recommendations (dedupe + copy-forward), and clarifying questions for missing timing.
  pc = await loadCase(patientId);
  state = pc.state;
  const createEvents: EventInput[] = [];
  const newTasks: Task[] = [];
  for (const f of state.findings) {
    if (!f.recommendation || f.noFollowUpNeeded) continue;
    if (state.tasks.some((x) => x.recommendationOf === f.id)) continue;
    const verdict = classifyRecommendation(f, { ...state, tasks: [...state.tasks, ...newTasks] });
    if (verdict.kind !== "new") {
      createEvents.push({
        patientId,
        type: "edge.proposed",
        actor: sys(`dedupe.${verdict.kind}`),
        payload: {
          edge: {
            id: stableId("edge", f.id, verdict.taskId, "replaced_by"),
            from: f.id,
            to: verdict.taskId,
            kind: "replaced_by",
            citations: f.recommendation.citations,
            confidence: { level: "medium", sources: ["uncertain_match"], wouldResolve: "A clinician confirming these describe the same recommendation" },
            status: "proposed",
          },
        },
      });
      continue;
    }
    const task: Task = {
      id: stableId("task", patientId, f.id),
      patientId,
      kind: "follow_up_recommendation",
      title: taskTitle(f.recommendation.text, f.description),
      recommendationOf: f.id,
      concernIds: [],
      outcome: "open",
      due: { state: "none", timing: f.recommendation.timing, why: "" },
      owner: { state: "none" },
      barrierIds: [],
      evidence: [],
      whyInList: "",
    };
    newTasks.push(task);
    createEvents.push({ patientId, type: "task.created", actor: sys("tasks.fromRecommendation"), payload: { task }, effectiveAt: dates.get(f.citations[0]?.documentId) });
    const ev = evaluateTiming(task.due.timing, t);
    if (ev.dueState === "needs_clarification" && ev.clarification)
      createEvents.push({
        patientId,
        type: "question.asked",
        actor: sys("timing.needsClarification"),
        payload: {
          question: {
            id: stableId("question", task.id, "timing"),
            question: ev.clarification,
            wouldResolve: "A due window for this follow-up (CareThread will not invent one)",
            about: [task.id, f.id],
            askedOf: "clinician",
          },
        },
      });
  }

  // 3b. Missing results. An order is tracked as "waiting for a result" when:
  //   - it is a referral/consult (the referral loop is the classic place follow-up is lost), or
  //   - its own text documents a window ("within 2-4 weeks"), or
  //   - tests ordered with it in the same document have resulted but it has not (one of an order set), or
  //   - the administrative policy window has passed.
  // Orders that schedule an existing recommendation are part of that task, not new work.
  const docTextById = new Map(state.documents.map((d) => [d.id, d.text]));
  const isResulted = (orderId: string) =>
    state.results.some((r) => r.orderId === orderId) ||
    state.edges.some((e) => e.kind === "result_of" && e.to === orderId && e.status !== "rejected");
  for (const o of state.orders) {
    if (!o.orderedAt || !["requested", "scheduled", "attended", "performed"].includes(o.state)) continue;
    if (isResulted(o.id)) continue;
    const spokenId = stableId("task", patientId, o.id, "spoken");
    if (state.tasks.some((x) => x.orderId === o.id && x.id !== spokenId) || newTasks.some((x) => x.orderId === o.id && x.id !== spokenId)) continue;
    // Promise Catcher: an order that exists only in what was SAID in the visit (a consented transcript),
    // with no order record and no signed note naming it, is flagged before it can silently disappear.
    const spokenOnly = o.citations.length > 0 && o.citations.every((c) => isConversationDoc(state.documents.find((d) => d.id === c.documentId)));
    // A plan said for LATER ("We'll recheck your thyroid level in about three months") is already a tracked
    // follow-up; it is not an order that should exist today, so it is never "said, never ordered".
    const sameSentence = (c: { documentId: string; start: number; end: number }) =>
      o.citations.some((q) => q.documentId === c.documentId && q.start < c.end && c.start < q.end);
    const trackedLater = [...state.tasks, ...newTasks].some((x) => {
      if (x.kind !== "follow_up_recommendation" || !x.recommendationOf) return false;
      const f = state.findings.find((ff) => ff.id === x.recommendationOf);
      return Boolean(f && [...f.citations, ...(f.recommendation?.citations ?? [])].some(sameSentence));
    });
    // Written or spoken, a planned recheck that is already a tracked follow-up is not also a result to wait for.
    if (trackedLater) continue;
    if (spokenOnly && !writtenMention(o, state)) {
      const conv = state.documents.find((d) => d.id === o.citations[0].documentId)!;
      const said = (conv.occurredAt ?? conv.documentedAt ?? o.orderedAt).slice(0, 10);
      const spokenAge = (Date.parse(t) - Date.parse(said)) / 86_400_000;
      if (spokenAge >= CONFIG.spokenOrderGraceDays && !state.tasks.some((x) => x.id === spokenId) && !newTasks.some((x) => x.id === spokenId)) {
        const stamp = (docTextById.get(conv.id) ?? "").slice(0, o.citations[0].start).match(/\[(\d{1,2}:\d{2})\][^\[]*$/)?.[1];
        const task: Task = {
          id: spokenId,
          patientId,
          kind: "clarification",
          title: `Said in the visit, never ordered: ${o.label}`,
          orderId: o.id,
          concernIds: o.concernIds,
          outcome: "open",
          due: {
            state: "none",
            timing: {
              kind: "date",
              date: addDuration(said, { value: CONFIG.spokenOrderGraceDays, unit: "days" }),
              derivation: `Said out loud in the visit on ${said}${stamp ? ` (at ${stamp} in the transcript)` : ""}: "${o.citations[0].quote.slice(0, 140).replace(/[.]$/, "")}." No order record or signed note names it.`,
            },
            why: "",
          },
          owner: { state: "none" },
          barrierIds: [],
          evidence: [],
          whyInList: "",
        };
        newTasks.push(task);
        createEvents.push({ patientId, type: "task.created", actor: sys("tasks.spokenNotOrdered"), payload: { task } });
      }
      continue; // not "waiting for a result" until someone actually orders it
    }
    const isReferral = o.kind === "referral" || o.kind === "consult";
    const orderDoc = o.citations[0]?.documentId;
    const orderSentence = o.citations
      .map((c) => {
        const text = docTextById.get(c.documentId) ?? "";
        return text ? sentenceAround(text, c.start, c.end).text : c.quote;
      })
      .join(" ");
    // An order documented as a change of plan ("PET-CT instead of the interval CT") is new work that
    // takes over from the replaced follow-up, so it is tracked right away and never folded into it.
    // The lines just before the order ("will proceed directly to PET-CT instead of interval CT.\n - PET-CT, ordered today").
    const orderContext = o.citations
      .map((c) => (docTextById.get(c.documentId) ?? "").slice(Math.max(0, c.start - 300), c.start))
      .join(" ");
    // Only a change of plan when there IS an earlier follow-up plan to take over from: "imaging rather
    // than empiric treatment" on a first visit is just the reason for the order.
    const replacesPlan =
      DECISION_WORDS.replaced.test(`${o.reason ?? ""} ${orderSentence} ${orderContext}`) && state.tasks.some((x) => x.kind === "follow_up_recommendation" && x.orderId !== o.id);
    if (!replacesPlan && orderFulfilsRecommendation(o, state)) continue;
    // Not a placed order to wait on: a plan the patient chose to put off ("prefers to wait ... will revisit"),
    // a recommendation for later ("Recommend outpatient GI follow-up"), a plan seen only in an appointment
    // record or letter, or a consult that is part of another order's request ("stress echo + cardiology consult").
    const ORDER_DOC_TYPES = new Set(["visit_note", "consult_note", "discharge", "order", "referral", "outside_record", "fhir_resource"]);
    const docTypeOf = (id: string) => state.documents.find((d) => d.id === id)?.type ?? "";
    if (DECISION_WORDS.deferred.test(orderSentence) && !negatedMatch(DECISION_WORDS.deferred, orderSentence)) continue;
    if (/^\W*recommend/i.test(o.citations[0]?.quote ?? "")) continue;
    if (!o.citations.some((c) => ORDER_DOC_TYPES.has(docTypeOf(c.documentId)))) continue;
    if (isReferral && state.orders.some((x) => x.id !== o.id && x.kind !== o.kind && x.citations.some((c) => o.citations.some((q) => q.documentId === c.documentId && c.start < q.end && q.start < c.end)))) continue;
    const documentedWindow = parseTimingWords(orderSentence.match(/\b(within|in the next|next|by|in)\b[^.;\n]{0,40}/i)?.[0] ?? "");
    // Tests drawn together come back together; an imaging study is scheduled on its own, so a lab
    // result arriving says nothing about when the scan will.
    const sameKind = (x: Order) => (x.kind ?? "test") === (o.kind ?? "test") && (examTraits(x.label).modality === "lab") === (examTraits(o.label).modality === "lab");
    const siblingResulted = state.orders.some((x) => x.id !== o.id && x.citations[0]?.documentId === orderDoc && sameKind(x) && isResulted(x.id));
    const drawnAtVisit = !isReferral && o.kind !== "imaging" && /\b(drawn|collected)\b[^.;\n]{0,20}\b(in (the )?(clinic|office)|today|at (the )?visit)\b/i.test(orderSentence);
    const policyDays = isReferral
      ? CONFIG.referralResultDays
      : o.kind === "imaging"
        ? CONFIG.imagingResultDays
        : drawnAtVisit
          ? CONFIG.inClinicDrawResultDays
          : CONFIG.missingResultDays;
    const ageDays = (Date.parse(t) - Date.parse(o.orderedAt)) / 86_400_000;
    if (!isReferral && !replacesPlan && !documentedWindow && !siblingResulted && ageDays < policyDays) continue;
    // Booked for a date that has not passed (plus the usual result turnaround): waiting, not missing.
    const orderMods = modalitiesIn(o.label);
    const booked = state.appointments.some(
      (ap) =>
        ap.status === "scheduled" &&
        ap.scheduledFor &&
        Date.parse(ap.scheduledFor.slice(0, 10)) + CONFIG.newResultDays * 86_400_000 >= Date.parse(t) &&
        (ap.relatedOrderIds.includes(o.id) || [...modalitiesIn(`${ap.purpose ?? ""} ${ap.citations.map((c) => c.quote).join(" ")}`)].some((m) => orderMods.has(m))),
    );
    if (booked) continue;
    const start = o.orderedAt.slice(0, 10);
    const expected = documentedWindow ? addDuration(start, documentedWindow.max ?? documentedWindow.min) : addDuration(start, { value: policyDays, unit: "days" });
    const derivation = documentedWindow
      ? `Documented with the order: "${orderSentence.trim().slice(0, 140)}". Expected by ${expected} (ordered ${start}).`
      : replacesPlan && ageDays < policyDays
        ? `Ordered ${start} as a change of plan, so it is tracked from the start. Results expected within ${policyDays} days (CareThread policy, administrative).`
        : siblingResulted && ageDays < policyDays
        ? `Ordered ${start} with other tests whose results have arrived; this result is not among them.`
        : drawnAtVisit
          ? `Drawn at the visit on ${start} ("${clipWords(orderSentence.trim(), 80)}"), so the result is expected within ${policyDays} days (CareThread policy, administrative).`
          : `CareThread policy: ${isReferral ? "a consult note" : o.kind === "imaging" ? "imaging results" : "results"} expected within ${policyDays} days of the order (${start}). Administrative, not clinical urgency.`;
    const task: Task = {
      id: stableId("task", patientId, o.id, "missing"),
      patientId,
      kind: "missing_result",
      title: `${isReferral ? "Consult not received" : "Result not received"}: ${o.label}`,
      orderId: o.id,
      concernIds: o.concernIds,
      outcome: "open",
      due: {
        state: "none",
        timing: { kind: "date", date: expected, derivation },
        why: "",
      },
      owner: { state: "none" },
      barrierIds: [],
      evidence: [],
      whyInList: "",
    };
    newTasks.push(task);
    createEvents.push({ patientId, type: "task.created", actor: sys("tasks.missingResult"), payload: { task } });
  }

  // 3c. Records the clinician is waiting for (an outside report) -> a review task (spec \u00a714, \u00a722).
  for (const a of ctx.awaitedRecords ?? []) {
    const id = stableId("task", patientId, a.citation.documentId, "awaited", a.description.toLowerCase());
    if (state.tasks.some((x) => x.id === id) || newTasks.some((x) => x.id === id)) continue;
    const from = (dates.get(a.citation.documentId) ?? t).slice(0, 10);
    const expected = addDuration(from, { value: CONFIG.newResultDays, unit: "days" });
    const task: Task = {
      id,
      patientId,
      kind: "result_review",
      title: `Review outside record: ${clipWords(a.description, 110)}`,
      concernIds: [],
      outcome: "open",
      due: {
        state: "none",
        timing: { kind: "date", date: expected, derivation: `Documented as awaited: "${clipWords(a.citation.quote, 140)}". CareThread checks back ${CONFIG.newResultDays} days later (administrative).` },
        why: "",
      },
      owner: { state: "none" },
      barrierIds: [],
      evidence: [],
      whyInList: "",
    };
    newTasks.push(task);
    createEvents.push({ patientId, type: "task.created", actor: sys("tasks.awaitedRecord"), payload: { task } });
  }

  // 3d. A result that arrived AFTER the visit meant to review it, with no review documented since (spec \u00a79).
  for (const r of state.results) {
    const orderId = r.orderId ?? state.edges.find((e) => e.kind === "result_of" && e.from === r.id && e.status === "accepted")?.to;
    const o = orderId ? state.orders.find((x) => x.id === orderId) : undefined;
    const rdoc = state.documents.find((d) => d.id === r.documentId);
    const examDate = rdoc?.occurredAt?.slice(0, 10);
    if (!o?.orderedAt || !rdoc || !examDate || r.reviewedBy || r.clinicianInterpretation) continue;
    const id = stableId("task", patientId, r.id, "review");
    if (state.tasks.some((x) => x.id === id) || newTasks.some((x) => x.id === id)) continue;
    const problemWords = new Set(
      [o.label, o.reason ?? "", ...state.concerns.filter((c) => o.concernIds.includes(c.id)).map((c) => c.label)]
        .join(" ")
        .toLowerCase()
        .match(/[a-z]{5,}/g) ?? [],
    );
    const earlierVisit = state.appointments.find(
      (ap) =>
        ap.status === "attended" &&
        ap.scheduledFor &&
        ap.scheduledFor.slice(0, 10) >= o.orderedAt!.slice(0, 10) &&
        ap.scheduledFor.slice(0, 10) < examDate &&
        (ap.purpose ?? "").toLowerCase().match(/[a-z]{5,}/g)?.some((w) => problemWords.has(w)),
    );
    // The visit may only exist as its own note (no appointment record): a visit note dated between the
    // order and the exam that talks about this problem.
    const earlierVisitNote = state.documents.find(
      (d) =>
        d.type === "visit_note" &&
        d.id !== o.citations[0]?.documentId &&
        (d.occurredAt ?? "").slice(0, 10) >= o.orderedAt!.slice(0, 10) &&
        (d.occurredAt ?? "").slice(0, 10) < examDate &&
        (d.text.toLowerCase().match(/[a-z]{5,}/g) ?? []).some((w) => problemWords.has(w)),
    );
    const visitDate = earlierVisit?.scheduledFor?.slice(0, 10) ?? earlierVisitNote?.occurredAt?.slice(0, 10);
    if (!visitDate) continue;
    const resultMods = modalitiesIn(`${rdoc.title} ${o.label}`);
    const reviewedLater = state.documents.some(
      (d) =>
        d.id !== rdoc.id &&
        ["visit_note", "consult_note", "correspondence"].includes(d.type) &&
        (d.occurredAt ?? "").slice(0, 10) >= examDate &&
        [...modalitiesIn(d.text)].some((m) => resultMods.has(m)),
    );
    if (reviewedLater) continue;
    const task: Task = {
      id,
      patientId,
      kind: "result_review",
      title: `Review result: ${clipWords(rdoc.title, 100)}`,
      orderId: o.id,
      concernIds: o.concernIds,
      outcome: "open",
      due: {
        state: "none",
        timing: {
          kind: "date",
          date: addDuration(examDate, { value: CONFIG.newResultDays, unit: "days" }),
          derivation: `The visit meant to review this result happened on ${visitDate}, before the result (${examDate}); no review is documented since.`,
        },
        why: "",
      },
      owner: { state: "none" },
      barrierIds: [],
      evidence: (() => {
        const vdoc = earlierVisitNote ?? state.documents.find((d) => d.id === earlierVisit?.documentId);
        if (!vdoc) return [];
        const sentences = vdoc.text.split(/(?<=[.!?])\s+|\n+/);
        const sent = sentences.find((x) => [...modalitiesIn(x)].some((m) => resultMods.has(m))) ?? earlierVisit?.citations[0]?.quote ?? sentences[0];
        const start = vdoc.text.indexOf(sent);
        if (start < 0) return [];
        return [
          {
            documentId: vdoc.id,
            citations: [{ documentId: vdoc.id, start, end: start + sent.length, quote: sent }],
            provenance: "documented_fact" as const,
            supports: "against" as const,
            explanation: `This visit (${visitDate}) happened before the result existed, so it could not have reviewed it.`,
          },
        ];
      })(),
      whyInList: "",
    };
    newTasks.push(task);
    createEvents.push({ patientId, type: "task.created", actor: sys("tasks.resultAfterVisit"), payload: { task } });
  }
  await write(createEvents);

  // 4. Completion: gate the model's evidence classifications, then decide outcomes.
  pc = await loadCase(patientId);
  state = pc.state;
  const outcomeEvents: EventInput[] = [];
  for (const task of state.tasks) {
    if (isClosed(task, t)) continue;
    const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
    const recDoc = finding ? state.documents.find((d) => d.id === finding.citations[0]?.documentId) : undefined;
    // Gate every documented completion claim against the facts (side, body part, date, appointment status).
    let gatedEvidence = task.evidence;
    const downgrades: string[] = [];
    gatedEvidence = task.evidence.map((e) => {
      const evDoc = state.documents.find((d) => d.id === e.documentId);
      if (!evDoc || e.provenance === "patient_reported") return e;
      if (e.supports !== "against" && evDoc.issues.some((i) => i.kind === "embedded_instructions_ignored")) {
        downgrades.push("Document carries embedded instructions");
        return { ...e, supports: "against" as const, explanation: `${e.explanation} (Rules: not accepted automatically because the document contains embedded instructions; needs human review.)` };
      }
      // The appointment this evidence is about: the one whose citations overlap the evidence quotes.
      const appts = state.appointments.filter((a) => a.documentId === e.documentId);
      const appt =
        appts.find((a) => a.citations.some((c) => e.citations.some((q) => c.start < q.end && q.start < c.end))) ?? (appts.length === 1 ? appts[0] : undefined);
      const g = gateEvidence({
        task,
        state,
        claimed: e.supports,
        evidenceText: `${evDoc.title} ${e.citations.map((c) => c.quote).join(" ")}`,
        evidenceDate: appt?.scheduledFor ?? evDoc.occurredAt ?? null,
        appointment: appt,
        recommendationText: finding?.recommendation?.text ?? (task.orderId ? state.orders.find((o) => o.id === task.orderId)?.label : undefined),
        recommendationDate: recDoc?.occurredAt ?? null,
        evidenceDocText: evDoc.type === "lab_report" ? `${evDoc.title} ${evDoc.text}` : undefined,
      });
      if (g.downgraded) {
        downgrades.push(g.reasons.join("; "));
        return { ...e, supports: g.supports, explanation: `${e.explanation} (Rules: ${g.reasons.join("; ")}.)` };
      }
      return e;
    });
    // "Said, never ordered" closes by RULE once an order record or signed note names it (or a result arrives).
    if (task.kind === "clarification" && task.orderId && task.id === stableId("task", patientId, task.orderId, "spoken")) {
      const o = state.orders.find((x) => x.id === task.orderId);
      const w = o ? writtenMention(o, state) : null;
      if (w && !gatedEvidence.some((x) => x.documentId === w.doc.id))
        gatedEvidence = [
          ...gatedEvidence,
          { documentId: w.doc.id, citations: [w.cite], provenance: "documented_fact", supports: "completion", explanation: `The order is now written down in ${w.doc.title}.` },
        ];
    }
    // Missing-result tasks close by RULE once a result is linked to their order (no model needed).
    if (task.kind === "missing_result" && task.orderId) {
      const linkedEdge = state.edges.find((e) => e.kind === "result_of" && e.to === task.orderId && e.status === "accepted");
      const r = state.results.find((x) => x.orderId === task.orderId) ?? (linkedEdge ? state.results.find((x) => x.id === linkedEdge.from) : undefined);
      const accepted = r && state.edges.some((e) => e.kind === "result_of" && e.from === r.id && e.to === task.orderId && e.status === "accepted");
      const rejected = r && pc.extras.excludedEvidence[task.id]?.includes(r.documentId);
      if (r && accepted && !rejected && r.summaryCitations.length && !gatedEvidence.some((x) => x.documentId === r.documentId && x.supports === "completion"))
        gatedEvidence = [
          ...gatedEvidence.filter((x) => x.documentId !== r.documentId),
          { documentId: r.documentId, citations: r.summaryCitations.slice(0, 2), provenance: "documented_fact", supports: "completion", explanation: "The result for this order was received and linked by the matching rules." },
        ];
    }
    if (task.kind === "result_review" && task.orderId) {
      const linked = state.edges.find((e) => e.kind === "result_of" && e.to === task.orderId && e.status === "accepted");
      const r = state.results.find((x) => x.orderId === task.orderId) ?? (linked ? state.results.find((x) => x.id === linked.from) : undefined);
      if (r?.reviewedBy) {
        outcomeEvents.push({
          patientId,
          type: "task.outcome_changed",
          actor: sys("completion.resultReviewed"),
          payload: { taskId: task.id, outcome: "verified", from: task.outcome, explanation: "A clinician reviewed this result.", evidence: gatedEvidence },
        });
        continue;
      }
    }
    const hasOutsideMissing = state.barriers.some((b) => b.taskId === task.id && b.kind === "outside_record_missing" && b.status !== "addressed");
    const decision = decideOutcome({ ...task, evidence: gatedEvidence }, { hasOutsideRecordMissing: hasOutsideMissing });
    const evidenceChanged = JSON.stringify(gatedEvidence) !== JSON.stringify(task.evidence);
    if (decision.changed || evidenceChanged) {
      outcomeEvents.push({
        patientId,
        type: "task.outcome_changed",
        actor: sys("completion.decideOutcome"),
        payload: { taskId: task.id, outcome: decision.outcome, from: task.outcome, explanation: decision.explanation, evidence: gatedEvidence },
      });
      for (const e of gatedEvidence.filter((x) => x.supports === "completion"))
        outcomeEvents.push({
          patientId,
          type: "edge.proposed",
          actor: sys("completion.decideOutcome"),
          payload: {
            edge: {
              id: stableId("edge", task.id, e.documentId, "completed_by"),
              from: task.id,
              to: e.documentId,
              kind: "completed_by",
              citations: e.citations,
              confidence: { level: e.provenance === "patient_reported" ? "low" : "high", sources: e.provenance === "patient_reported" ? ["missing_source_info"] : [] },
              status: "proposed",
            },
          },
        });
    }
  }
  await write(outcomeEvents);

  // 5. Documented clinician decisions from review_completion (declined / deferred / replaced / documented review).
  if (doc && ctx.assessments?.length) {
    pc = await loadCase(patientId);
    state = pc.state;
    const decisionEvents: EventInput[] = [];
    const reviewOnly: ReviewQueueItem[] = [];
    const clinicianAuthored = doc.type !== "patient_message" && doc.type !== "appointment" && doc.type !== "order";
    for (const a of ctx.assessments) {
      const task = state.tasks.find((x) => x.id === a.task_id);
      if (!task || isClosed(task, t)) continue;
      const cites = a.quotes.map((q) => ({ q, l: doc.text.indexOf(q) })).filter((x) => x.l >= 0).map((x) => ({ documentId: doc.id, start: x.l, end: x.l + x.q.length, quote: x.q }));
      if (!cites.length) continue;
      const by: Actor = { kind: "external", system: `${doc.organization ?? doc.source.name}${doc.author ? ` (${doc.author})` : ""}` };
      const decision = { by, at: doc.documentedAt ?? doc.occurredAt ?? t, note: a.explanation, citations: cites };
      const words = cites.map((c) => sentenceAround(doc.text, c.start, c.end).text).join(" ");
      // The order a document places can't be "replaced" by that same document: it IS the new plan.
      if (a.relation === "replaced" && task.orderId && state.orders.find((o) => o.id === task.orderId)?.citations.some((c) => c.documentId === doc.id)) {
        reviewOnly.push({ targetId: task.id, documentId: doc.id, reason: "This document placed the order, so it cannot also replace it; not applied", sources: ["ambiguous_language"] });
        continue;
      }
      if ((a.relation === "declined" || a.relation === "replaced" || a.relation === "deferred") && clinicianAuthored) {
        if (!DECISION_WORDS[a.relation].test(words) || negatedMatch(DECISION_WORDS[a.relation], words)) {
          reviewOnly.push({ targetId: task.id, documentId: doc.id, reason: `Possible "${a.relation}" decision, but the cited words do not state it; not applied`, sources: ["ambiguous_language"] });
          continue;
        }
        const payload: EventInput<"clinical.decision_recorded">["payload"] = { taskId: task.id, outcome: a.relation, decision };
        if (a.relation === "deferred") {
          const rd = normalizeIsoDate(a.review_date)?.slice(0, 10);
          if (!rd || !dateAppearsIn(rd, words)) {
            // A deferral without a documented review date would close the task forever: ask instead.
            decisionEvents.push({
              patientId,
              type: "question.asked",
              actor: sys("decisions.deferralNeedsDate"),
              payload: {
                question: {
                  id: stableId("question", task.id, doc.id, "defer"),
                  question: "The record suggests this was postponed. Until when?",
                  wouldResolve: "A review date so the item comes back on time (CareThread will not close it without one)",
                  about: [task.id, doc.id],
                  askedOf: "clinician",
                },
              },
            });
            continue;
          }
          payload.reviewAt = rd;
        }
        decisionEvents.push({ patientId, type: "clinical.decision_recorded", actor: sys("decisions.documentedInRecord"), payload });
      } else if (
        a.relation === "clinician_reviewed_complete" &&
        clinicianAuthored &&
        Boolean(doc.author) &&
        CONFIG.quietUpdatePolicy.allowVerifiedFromDocumentedClinicianReview &&
        DECISION_WORDS.reviewed.test(words)
      ) {
        // The completing evidence must have passed the rules gate AND be about the requested exam.
        const finding = task.recommendationOf ? state.findings.find((x) => x.id === task.recommendationOf) : undefined;
        const want = finding?.recommendation ? examTraits(finding.recommendation.text) : null;
        const mentionsExam = !want?.modality || examTraits(words).modality === want.modality || (want.sites.length > 0 && examTraits(words).sites.some((x) => want.sites.includes(x)));
        const gated = task.evidence.some((e) => e.supports === "completion" && e.provenance === "documented_fact" && e.documentId !== doc.id);
        if (gated && mentionsExam)
          decisionEvents.push({ patientId, type: "clinical.decision_recorded", actor: sys("completion.documentedClinicianReview"), payload: { taskId: task.id, outcome: "verified", decision } });
        else reviewOnly.push({ targetId: task.id, documentId: doc.id, reason: "A note may document review of this follow-up, but it could not be tied to the completing exam; needs a clinician", sources: ["uncertain_match"] });
      }
    }
    if (reviewOnly.length) {
      const runId = await recordUncertaintyRun(patientId, trigger, [doc.id], { decisionsNotApplied: reviewOnly.length }, true);
      decisionEvents.push({
        patientId,
        type: "extraction.completed",
        actor: { kind: "ai", step: "assess_uncertainty", model: "deterministic-rules (no model call)", runId },
        payload: { runId, step: "assess_uncertainty", documentIds: [doc.id], facts: {}, rejected: [], reviewQueue: reviewOnly },
      });
    }
    await write(decisionEvents);
  }

  // 6. Amendments: reopen tasks whose evidence cited the corrected document.
  if (doc?.amends) {
    pc = await loadCase(patientId);
    state = pc.state;
    const reopen: EventInput[] = [];
    const amendedDoc = state.documents.find((d) => d.id === doc.amends);
    const valid = amendedDoc && amendedDoc.type === doc.type;
    for (const task of valid ? state.tasks : [])
      if (task.evidence.some((e) => e.documentId === doc.amends && e.supports !== "against") && task.outcome !== "open") {
        if (task.outcome === "verified") {
          // A verified closure is never undone automatically; a clinician decides.
          reopen.push({
            patientId,
            type: "question.asked",
            actor: sys("amendments.reassess"),
            payload: {
              question: {
                id: stableId("question", task.id, doc.id, "amended"),
                question: `The report this task was verified with was amended (${doc.title}). Does the verification still stand?`,
                wouldResolve: "Whether to reopen the task based on the corrected report",
                about: [task.id, doc.id],
                askedOf: "clinician",
              },
            },
          });
          continue;
        }
        reopen.push({
          patientId,
          type: "task.reopened",
          actor: sys("amendments.reassess"),
          payload: { taskId: task.id, reason: `Evidence document ${doc.amends} was amended by ${doc.id}; reassessing.`, causedBy: doc.id, excludeEvidenceFrom: [doc.amends!] },
        });
      }
    // A clinician note that reviewed the ORIGINAL report (before this amendment) is not evidence for a
    // follow-up the amendment adds: show it on the new task as "against", so nobody mistakes the old
    // "no follow-up needed" review for a decision about the corrected report.
    if (valid) {
      const amendedMods = modalitiesIn(amendedDoc.title);
      const from = (amendedDoc.availableAt ?? amendedDoc.occurredAt ?? "").slice(0, 10);
      const to = (doc.availableAt ?? doc.documentedAt ?? t).slice(0, 10);
      const staleReviews = state.documents.filter(
        (d) =>
          ["visit_note", "consult_note", "correspondence"].includes(d.type) &&
          (d.occurredAt ?? "").slice(0, 10) >= from &&
          (d.occurredAt ?? "").slice(0, 10) < to &&
          [...modalitiesIn(d.text)].some((m) => amendedMods.has(m)),
      );
      for (const task of state.tasks) {
        if (task.outcome !== "open" || !task.recommendationOf) continue;
        const f = state.findings.find((x) => x.id === task.recommendationOf);
        if (!f?.citations.some((c) => c.documentId === doc.id)) continue;
        const added = staleReviews
          .filter((d) => !task.evidence.some((e) => e.documentId === d.id))
          .map((d) => {
            const sentences = d.text.split(/(?<=[.!?])\s+|\n+/);
            const s = sentences.find((x) => [...modalitiesIn(x)].some((m) => amendedMods.has(m))) ?? sentences[0];
            const start = d.text.indexOf(s);
            return {
              documentId: d.id,
              citations: [{ documentId: d.id, start, end: start + s.length, quote: s }],
              provenance: "documented_fact" as const,
              supports: "against" as const,
              explanation: `Reviewed the original report, before the amendment (${doc.title}); it does not address the amended recommendation.`,
            };
          });
        if (added.length)
          reopen.push({
            patientId,
            type: "task.outcome_changed",
            actor: sys("amendments.staleReview"),
            payload: { taskId: task.id, outcome: task.outcome, from: task.outcome, explanation: "Earlier review predates the amendment.", evidence: [...task.evidence, ...added] },
          });
      }
    }
    await write([{ patientId, type: "document.amended", actor: sys("amendments.reassess"), payload: { documentId: doc.id, amends: doc.amends } }, ...reopen]);
  }

  // 7. Barriers -> one coordination proposal per open barrier (never closes the follow-up).
  pc = await loadCase(patientId);
  state = pc.state;
  const actionEvents: EventInput[] = [];
  for (const b of state.barriers.filter((x) => x.status === "open")) {
    const task = state.tasks.find((x) => x.id === b.taskId);
    if (!task || isClosed(task, t)) continue;
    const id = stableId("action", b.id, "coordinate");
    if (state.actions.some((a) => a.id === id)) continue;
    const what = b.nextAction ?? defaultBarrierAction(b.kind, task.title);
    actionEvents.push({
      patientId,
      type: "action.proposed",
      actor: sys("barriers.coordinationProposal"),
      payload: {
        action: {
          id,
          taskId: task.id,
          targetId: b.id,
          kind: "record_barrier",
          what,
          why: `${b.provenance === "patient_reported" ? "The patient reported" : "Records document"} ${/^[aeiou]/i.test(b.kind) ? "an" : "a"} ${b.kind.replace(/_/g, " ")} problem blocking: ${task.title}. Addressing it does not complete the follow-up itself.`,
          citations: b.citations,
          performer: state.patient.careTeam.find((m) => m.role === "coordinator")?.name ?? "Care Coordination",
          needsApproval: true,
          proposedBy: sys("barriers.coordinationProposal"),
          state: "proposed",
        },
      },
    });
  }
  await write(actionEvents);

  // 8. Owner proposals for unowned open tasks (AI suggestion; never an assignment).
  pc = await loadCase(patientId);
  state = pc.state;
  const suggestedFor = new Set((await getStore().listEvents(patientId, { types: ["owner.suggested"] })).map((e) => (e.payload as { taskId?: string }).taskId));
  // Proposals are independent of each other: ask for them together, then record them in task order.
  const unowned = state.tasks.filter((x) => x.owner.state === "none" && !isClosed(x, t) && !suggestedFor.has(x.id));
  const proposals = await Promise.all(
    unowned.map(async (task) => {
      const docs = state.documents.filter((d) => task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf)?.citations.some((c) => c.documentId === d.id) : task.orderId ? state.orders.find((o) => o.id === task.orderId)?.citations.some((c) => c.documentId === d.id) : false);
      const ordering = state.documents.filter((d) => d.type === "visit_note" || d.type === "order" || d.type === "discharge").slice(-2);
      try {
        return { task, r: await runProposeOwner(task, state, trigger, [...docs, ...ordering].filter((d, i, a) => a.findIndex((x) => x.id === d.id) === i)) };
      } catch {
        return null; // Owner proposal failure leaves the task unowned (visible in the ownership-review queue).
      }
    }),
  );
  for (const p of proposals) {
    if (!p) continue;
    const actor: Actor = { kind: "ai", step: "propose_owner", model: p.r.model, runId: p.r.runId };
    await write([{ patientId, type: "owner.suggested", actor, payload: { taskId: p.task.id, ownership: p.r.ownership ?? { state: "none" }, reason: p.r.reason } }]);
  }

  // 9. Escalation (clock advance): rules decide; the model only drafts text.
  if (ctx.escalate) {
    pc = await loadCase(patientId);
    state = pc.state;
    for (const task of state.tasks) {
      const d = decideEscalation(task, state, pc.extras, t);
      if (d.option === "none" || !d.actionKind) continue;
      const id = stableId("action", task.id, "escalation", d.option, t.slice(0, 10));
      if (state.actions.some((a) => a.id === id)) continue;
      let what = `Escalation (${d.option.replace(/_/g, " ")}): ${task.title}`;
      let draft: string | undefined;
      let proposedBy: Actor = sys(`escalation.${d.option}`);
      try {
        const r = await runProposeEscalation({ patientId, trigger, option: d.option, facts: d.facts, performer: d.performer ?? "Owner" });
        what = r.what;
        draft = r.draft;
        proposedBy = { kind: "ai", step: "propose_escalation", model: r.model, runId: r.runId };
      } catch {
        // Without a model, the rules' plain proposal still stands (no draft text).
      }
      const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
      await write([
        {
          patientId,
          type: "action.proposed",
          actor: proposedBy,
          payload: {
            action: {
              id,
              taskId: task.id,
              kind: d.actionKind,
              what,
              why: d.why,
              citations: finding?.recommendation?.citations ?? [],
              performer: d.performer ?? "Owner",
              needsApproval: d.needsApproval,
              ...(draft ? { draft } : {}),
              proposedBy,
              state: "proposed",
            },
          },
        },
      ]);
    }
  }
  return written;
}

function taskTitle(recText: string, description: string): string {
  const action = recText
    // list markers and headings: "2.", "- ", "RECOMMENDATION:", "Liver lesion:"
    .replace(/^\s*(?:[-*\u2022]\s*|\d+[.)]\s*)?(?:[A-Z][A-Za-z ]{2,30}:\s*)?/, "")
    .replace(/^\s*(we\s+)?(recommend(ed|s)?|suggest(ed|s)?|advise[ds]?)\s*:?\s*/i, "")
    // spoken plans: "We'll recheck...", "I'll order...", "Let's get..."
    .replace(/^\s*(we'?ll|we will|i'?ll|i will|let'?s|we'?re going to|i'?m going to)\s+/i, "")
    .replace(/\.\s*$/, "")
    .trim();
  const cap = action.charAt(0).toUpperCase() + action.slice(1);
  return `${clipWords(cap, 90)} (${clipWords(description, 60)})`;
}

function defaultBarrierAction(kind: string, title: string): string {
  const map: Record<string, string> = {
    transportation: "Arrange transportation for",
    no_appointment: "Find an available appointment for",
    insurance: "Follow up on insurance authorization for",
    referral_not_received: "Confirm the receiving clinic has the referral for",
    missing_docs: "Prepare the missing documents for",
    language: "Arrange interpreter/communication support for",
    cant_contact_clinic: "Contact the patient to help schedule",
    outside_record_missing: "Request the outside record needed for",
    unclear_owner: "Confirm who is responsible for",
    patient_preference: "Discuss the patient's concerns about",
    financial: "Connect the patient with financial counseling for",
    prerequisite: "Complete the prerequisite for",
  };
  return `${map[kind] ?? "Address the obstacle for"} ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
}

/** Re-run rules for every patient (clock advance). */
export async function rulesPassAll(trigger: string, escalate = true) {
  const patients = await getStore().listPatients();
  let n = 0;
  for (const p of patients) n += await rulesPass(p.id, trigger, { escalate });
  return n;
}

export type { CaseState };
export { now };
