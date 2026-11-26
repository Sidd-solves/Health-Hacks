/**
 * The projector (PURE): events + patient + runs + asOf -> CaseState.
 *
 * - Only events with recordedAt <= asOf are replayed (time travel = "what did
 *   CareThread know then?"). effectiveAt is never used for filtering.
 * - Events are applied in (recordedAt, seq) order.
 * - If event B supersedes event A and B is known at asOf, A is skipped
 *   entirely; before B is known, A applies. Nothing is ever deleted.
 * - Due states are computed against asOf, so an earlier version shows the due
 *   state as it was then.
 *
 * No DB, no network, no clock reads.
 */
import type {
  AIRun,
  Appointment,
  Barrier,
  CaseEdge,
  CaseState,
  ClarifyingQuestion,
  Concern,
  Conflict,
  Document,
  Evidence,
  Finding,
  Order,
  Patient,
  ProposedAction,
  Result,
  Task,
} from "@/shared/types";
import type { AIRunRow, StoredEvent } from "../db/store";
import { compareEvents, recordedBy } from "../db/store";
import type { PayloadOf, ReviewQueueItem } from "../events/payloads";
import { evaluateTiming } from "../rules/timing";
import { explainTask } from "../rules/worklist";
import { buildSummary } from "./summary";
import { stableId } from "../ids";

/** Engine-internal extras carried alongside the contract CaseState. */
export interface CaseExtras {
  /** Low-confidence or rejected items waiting for a human (spec §19). Never silently dropped. */
  reviewQueue: (ReviewQueueItem & { runId?: string; at: string })[];
  /** AI-suggested order reasons, kept apart from documented facts (spec §8). */
  suggestedReasons: { orderId: string; text: string; confidence: Concern["confidence"] }[];
  /** Ids of events applied (for diffing / audit). */
  appliedEventIds: string[];
  /** When each task was created and last changed (worklist "latest meaningful change"). */
  taskTimeline: Record<string, { createdAt: string; lastChange: { text: string; at: string } }>;
  /** Result id -> when CareThread recorded it (worklist "new result"). */
  resultRecordedAt: Record<string, string>;
  /** Patient-reported "this may already have happened" notes (spec §23). */
  patientReports: { taskId?: string; text: string; at: string }[];
  /** Notifications delivered per task (escalation context, alert dedupe). */
  notifications: { taskId: string; actionId: string; at: string; acknowledged: boolean }[];
  /** Actions a person deferred, with the date they may come back (escalation cooldown). */
  deferredActions: Record<string, string>;
  /** Actions a person rejected, with when (escalation cooldown). */
  rejectedActions: Record<string, string>;
  /** Task id -> evidence document ids a person (or an amendment) rejected; rules never re-add them. */
  excludedEvidence: Record<string, string[]>;
}

export interface ProjectedCase {
  state: CaseState;
  extras: CaseExtras;
}

export interface ProjectInput {
  patient: Patient;
  events: StoredEvent[];
  runs: AIRunRow[];
  asOf: string;
  /** Real wall-clock time (for detecting runs that never finished); omitted in pure tests. */
  wallNow?: string;
}

type Entity = { id: string } & Record<string, unknown>;

function upsert<T extends { id: string }>(map: Map<string, T>, item: T) {
  map.set(item.id, structuredClone(item));
}

function setPath(target: Record<string, unknown>, field: string, value: unknown) {
  const parts = field.split(".");
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]];
    if (typeof next !== "object" || next === null) cur[parts[i]] = {};
    cur = cur[parts[i]] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  if (value === undefined) delete cur[last];
  else cur[last] = structuredClone(value);
}

/** Rule name of the system withdrawal of proposals when a task closes (restored on reopen). */
export const WITHDRAW_RULE = "tasks.closedWithdrawsProposals";

/** A run still "running" after this long never finished (crash/timeout); it is shown as failed (R16). */
const STALE_RUN_MS = 15 * 60_000;

const ORDER_LADDER: Order["state"][] = ["requested", "scheduled", "attended", "performed", "resulted", "reviewed"];
function advanceOrder(order: Order, to: Order["state"]) {
  if (order.state === "canceled" || order.state === "replaced") return;
  if (ORDER_LADDER.indexOf(to) > ORDER_LADDER.indexOf(order.state)) order.state = to;
}

function mergeEvidence(existing: Evidence[], incoming: Evidence[]): Evidence[] {
  const out = [...existing];
  for (const ev of incoming) {
    const i = out.findIndex((e) => e.documentId === ev.documentId);
    if (i >= 0) out[i] = ev;
    else out.push(ev);
  }
  return out;
}

export function project(input: ProjectInput): ProjectedCase {
  const { patient, asOf } = input;
  const known = input.events.filter((e) => e.patientId === patient.id && recordedBy(e.recordedAt, asOf)).sort(compareEvents);
  const superseded = new Set(known.map((e) => e.supersedes).filter((x): x is string => Boolean(x)));

  const documents = new Map<string, Document>();
  const concerns = new Map<string, Concern>();
  const orders = new Map<string, Order>();
  const appointments = new Map<string, Appointment>();
  const results = new Map<string, Result>();
  const findings = new Map<string, Finding>();
  const tasks = new Map<string, Task>();
  const barriers = new Map<string, Barrier>();
  const conflicts = new Map<string, Conflict>();
  const actions = new Map<string, ProposedAction>();
  const questions = new Map<string, ClarifyingQuestion>();
  const edges = new Map<string, CaseEdge>();
  const all: Map<string, Entity>[] = [
    documents,
    concerns,
    orders,
    appointments,
    results,
    findings,
    tasks,
    barriers,
    conflicts,
    actions,
    questions,
    edges,
  ] as unknown as Map<string, Entity>[];

  const extras: CaseExtras = {
    reviewQueue: [],
    suggestedReasons: [],
    appliedEventIds: [],
    taskTimeline: {},
    resultRecordedAt: {},
    patientReports: [],
    notifications: [],
    deferredActions: {},
    rejectedActions: {},
    excludedEvidence: {},
  };
  const exclude = (taskId: string, docIds: string[]) => {
    extras.excludedEvidence[taskId] = [...new Set([...(extras.excludedEvidence[taskId] ?? []), ...docIds])];
  };
  /** A later human edit of a field wins over an older correction of the same field. */
  const dropCorrections = (targetId: string, fields: string[]) => {
    for (let i = corrections.length - 1; i >= 0; i--)
      if (corrections[i].targetId === targetId && fields.some((f) => corrections[i].field === f || corrections[i].field.startsWith(`${f}.`))) corrections.splice(i, 1);
  };
  /** Human corrections, re-applied after later extractions so they are never silently reverted. */
  const corrections: { targetId: string; field: string; value: unknown }[] = [];
  const applyCorrection = (c: { targetId: string; field: string; value: unknown }) => {
    for (const m of all) {
      const ent = m.get(c.targetId);
      if (ent) {
        setPath(ent, c.field, c.value);
        return;
      }
    }
  };
  const reapplyCorrectionsFor = (ids: Set<string>) => {
    for (const c of corrections) if (ids.has(c.targetId)) applyCorrection(c);
  };
  /** Tasks whose timing a clinician set explicitly (then the finding's timing no longer applies). */
  const deadlineSet = new Set<string>();
  /** Barriers whose status a person changed: re-extraction never resets them. */
  const humanBarrier = new Set<string>();
  /** State of each action just before a system withdrawal (restored exactly if the task reopens). */
  const preWithdraw = new Map<string, { state: ProposedAction["state"]; decidedBy?: ProposedAction["decidedBy"] }>();

  const touchTask = (taskId: string, text: string, at: string) => {
    const t = extras.taskTimeline[taskId] ?? { createdAt: at, lastChange: { text, at } };
    t.lastChange = { text, at };
    extras.taskTimeline[taskId] = t;
  };

  for (const e of known) {
    if (superseded.has(e.id)) continue;
    extras.appliedEventIds.push(e.id);
    const at = e.recordedAt;
    switch (e.type) {
      case "document.received": {
        const p = e.payload as PayloadOf<"document.received">;
        const prev = documents.get(p.document.id);
        // A confirmed document never regresses to "received".
        if (!prev || !prev.confirmedBy) upsert(documents, p.document);
        break;
      }
      case "document.confirmed": {
        const p = e.payload as PayloadOf<"document.confirmed">;
        upsert(documents, { ...p.document, confirmedBy: p.decision });
        break;
      }
      case "document.amended": {
        const p = e.payload as PayloadOf<"document.amended">;
        const d = documents.get(p.documentId);
        if (d) d.amends = p.amends;
        break;
      }
      case "document.failed": {
        const p = e.payload as PayloadOf<"document.failed">;
        const d = documents.get(p.documentId);
        if (d) {
          d.status = "failed";
          d.issues = [...d.issues, { kind: "other", message: p.reason }];
        }
        break;
      }
      case "extraction.completed": {
        const p = e.payload as PayloadOf<"extraction.completed">;
        const f = p.facts;
        f.concerns?.forEach((x) => upsert(concerns, x));
        f.orders?.forEach((x) => {
          const prev = orders.get(x.id);
          if (!prev) return upsert(orders, x);
          const terminal = x.state === "canceled" || x.state === "replaced";
          const keep = terminal ? x.state : ORDER_LADDER.indexOf(prev.state) >= ORDER_LADDER.indexOf(x.state) || prev.state === "canceled" || prev.state === "replaced" ? prev.state : x.state;
          upsert(orders, { ...x, state: keep, ...(prev.replacedBy ? { replacedBy: prev.replacedBy } : {}) });
        });
        f.appointments?.forEach((x) => upsert(appointments, x));
        f.results?.forEach((x) => {
          upsert(results, x);
          extras.resultRecordedAt[x.id] ??= at;
        });
        f.findings?.forEach((x) => upsert(findings, x));
        f.barriers?.forEach((x) => {
          const prevB = barriers.get(x.id);
          if (prevB && humanBarrier.has(x.id)) return;
          upsert(barriers, x);
          const t = tasks.get(x.taskId);
          if (t && !t.barrierIds.includes(x.id)) t.barrierIds.push(x.id);
        });
        f.edges?.forEach((x) => {
          const prev = edges.get(x.id);
          // A human decision on an edge is never overwritten by a re-extraction.
          if (!prev || prev.status === "proposed") upsert(edges, x);
        });
        f.questions?.forEach((x) => {
          if (!questions.get(x.id)?.answer) upsert(questions, x);
        });
        f.conflicts?.forEach((x) => upsert(conflicts, x));
        f.evidence?.forEach(({ taskId, evidence }) => {
          const t = tasks.get(taskId);
          if (t && extras.excludedEvidence[taskId]?.includes(evidence.documentId) && evidence.supports !== "against") return;
          if (t) {
            t.evidence = mergeEvidence(t.evidence, [evidence]);
            touchTask(taskId, `Evidence reviewed: ${evidence.explanation}`, at);
          }
        });
        f.suggestedReasons?.forEach((s) =>
          extras.suggestedReasons.push({ orderId: s.orderId, text: s.text, confidence: s.confidence }),
        );
        for (const r of p.reviewQueue) extras.reviewQueue.push({ ...r, runId: p.runId, at });
        for (const { documentId, issue } of p.issues ?? []) {
          const d = documents.get(documentId);
          if (d && !d.issues.some((i) => i.kind === issue.kind && i.message === issue.message)) d.issues.push(issue);
        }
        {
          const touched = new Set<string>();
          for (const arr of Object.values(f)) for (const it of (arr as { id?: string }[] | undefined) ?? []) if (it?.id) touched.add(it.id);
          if (touched.size && corrections.length) reapplyCorrectionsFor(touched);
        }
        if (p.documentStatus) for (const id of p.documentIds) {
          const d = documents.get(id);
          if (d && d.status !== "failed") d.status = p.documentStatus;
        }
        break;
      }
      case "extraction.corrected": {
        const p = e.payload as PayloadOf<"extraction.corrected">;
        const c = { targetId: p.targetId, field: p.field, value: p.value };
        // A newer correction of the same field replaces the older one in the overlay.
        const i = corrections.findIndex((x) => x.targetId === c.targetId && x.field === c.field);
        if (i >= 0) corrections.splice(i, 1);
        corrections.push(c);
        applyCorrection(c);
        // Corrections resolve any review-queue entry for that target.
        extras.reviewQueue = extras.reviewQueue.filter((r) => r.targetId !== p.targetId);
        break;
      }
      case "concern.added": {
        const p = e.payload as PayloadOf<"concern.added">;
        upsert(concerns, p.concern);
        break;
      }
      case "concern.updated": {
        const p = e.payload as PayloadOf<"concern.updated">;
        const c = concerns.get(p.concernId);
        if (c) {
          dropCorrections(c.id, Object.keys(p.patch));
          Object.assign(c, structuredClone(p.patch));
        }
        break;
      }
      case "result.linked": {
        const p = e.payload as PayloadOf<"result.linked">;
        const r = results.get(p.resultId);
        if (r) {
          r.orderId = p.orderId;
          r.orderMatch = p.match;
          if (p.orderId) {
            const o = orders.get(p.orderId);
            if (o) advanceOrder(o, "resulted");
          }
        }
        break;
      }
      case "result.reviewed": {
        const p = e.payload as PayloadOf<"result.reviewed">;
        const r = results.get(p.resultId);
        if (r) {
          r.reviewedBy = p.decision;
          if (r.orderId) {
            const o = orders.get(r.orderId);
            if (o) advanceOrder(o, "reviewed");
          }
        }
        break;
      }
      case "finding.added": {
        const p = e.payload as PayloadOf<"finding.added">;
        upsert(findings, p.finding);
        break;
      }
      case "task.created": {
        const p = e.payload as PayloadOf<"task.created">;
        if (!tasks.has(p.task.id)) {
          upsert(tasks, p.task);
          extras.taskTimeline[p.task.id] = { createdAt: at, lastChange: { text: "Task created", at } };
          // Attach any barriers already recorded for it.
          for (const b of barriers.values())
            if (b.taskId === p.task.id && !p.task.barrierIds.includes(b.id)) tasks.get(p.task.id)!.barrierIds.push(b.id);
        }
        break;
      }
      case "task.outcome_changed": {
        const p = e.payload as PayloadOf<"task.outcome_changed">;
        const t = tasks.get(p.taskId);
        if (t) {
          t.outcome = p.outcome;
          if (p.evidence) t.evidence = structuredClone(p.evidence);
          if (p.decision) t.decision = p.decision;
          if (p.outcome === "open" || p.outcome === "partial") delete t.reviewAt;
          touchTask(p.taskId, p.explanation, at);
        }
        break;
      }
      case "task.deadline_changed": {
        const p = e.payload as PayloadOf<"task.deadline_changed">;
        const t = tasks.get(p.taskId);
        if (t) {
          deadlineSet.add(t.id);
          t.due = { ...t.due, timing: p.timing };
          touchTask(p.taskId, "Timing changed by a clinician", at);
        }
        break;
      }
      case "task.reopened": {
        const p = e.payload as PayloadOf<"task.reopened">;
        const t = tasks.get(p.taskId);
        if (t) {
          t.outcome = "open";
          delete t.decision;
          delete t.reviewAt;
          // Evidence the reopen rejected no longer counts (so the next rules pass cannot undo the reopen).
          // Proposals withdrawn only because the task closed come back.
          for (const a of actions.values())
            if (a.taskId === t.id && a.state === "rejected" && a.decidedBy?.by.kind === "system" && a.decidedBy.by.rule === WITHDRAW_RULE) {
              const prior = preWithdraw.get(a.id);
              a.state = prior?.state ?? "proposed";
              if (prior?.decidedBy) a.decidedBy = prior.decidedBy;
              else delete a.decidedBy;
              preWithdraw.delete(a.id);
              delete extras.rejectedActions[a.id];
            }
          const drop = new Set(p.excludeEvidenceFrom ?? t.evidence.filter((x) => x.supports !== "against").map((x) => x.documentId));
          t.evidence = t.evidence.filter((x) => !drop.has(x.documentId) || x.supports === "against");
          exclude(t.id, [...drop]);
          touchTask(p.taskId, `Reopened: ${p.reason}`, at);
        }
        break;
      }
      case "owner.suggested":
      case "owner.assigned":
      case "owner.acknowledged":
      case "owner.transfer_requested":
      case "owner.transfer_accepted": {
        const p = e.payload as PayloadOf<"owner.assigned">;
        const t = tasks.get(p.taskId);
        if (t) {
          // A suggestion never overwrites a real assignment.
          if (e.type === "owner.suggested" && t.owner.state !== "none" && t.owner.state !== "suggested") break;
          if (e.type === "owner.suggested" && p.ownership.state === "none") {
            touchTask(p.taskId, "No owner could be suggested from the records; needs ownership review", at);
            break;
          }
          t.owner = structuredClone(p.ownership);
          const label: Record<string, string> = {
            "owner.suggested": "Owner suggested",
            "owner.assigned": "Owner assigned",
            "owner.acknowledged": "Owner acknowledged",
            "owner.transfer_requested": "Transfer requested",
            "owner.transfer_accepted": "Transfer accepted",
          };
          touchTask(p.taskId, `${label[e.type]}${p.ownership.name ? `: ${p.ownership.name}` : ""}`, at);
        }
        break;
      }
      case "barrier.recorded": {
        const p = e.payload as PayloadOf<"barrier.recorded">;
        if (humanBarrier.has(p.barrier.id)) break;
        upsert(barriers, p.barrier);
        const t = tasks.get(p.barrier.taskId);
        if (t) {
          if (!t.barrierIds.includes(p.barrier.id)) t.barrierIds.push(p.barrier.id);
          touchTask(t.id, `Barrier recorded: ${p.barrier.kind.replace(/_/g, " ")}`, at);
        }
        break;
      }
      case "barrier.updated": {
        const p = e.payload as PayloadOf<"barrier.updated">;
        const b = barriers.get(p.barrierId);
        if (b) {
          humanBarrier.add(b.id);
          dropCorrections(b.id, Object.keys(p.patch));
          Object.assign(b, structuredClone(p.patch));
          touchTask(b.taskId, `Barrier ${b.status}: ${b.kind.replace(/_/g, " ")}`, at);
        }
        break;
      }
      case "edge.proposed": {
        const p = e.payload as PayloadOf<"edge.proposed">;
        const prev = edges.get(p.edge.id);
        if (!prev || prev.status === "proposed") upsert(edges, p.edge);
        break;
      }
      case "edge.accepted":
      case "edge.rejected": {
        const p = e.payload as PayloadOf<"edge.accepted">;
        const ed = edges.get(p.edgeId);
        if (ed) {
          ed.status = e.type === "edge.accepted" ? "accepted" : "rejected";
          ed.decidedBy = p.decision;
          if (e.type === "edge.rejected" && ed.kind === "result_of") {
            // "This result does not answer that order": unlink it.
            const r = results.get(ed.from);
            if (r && r.orderId === ed.to) {
              r.orderId = null;
              delete r.orderMatch;
            }
          }
          if (e.type === "edge.rejected" && ed.kind === "completed_by") {
            // "This document does not complete the task": its evidence no longer counts.
            const t = tasks.get(ed.from);
            if (t) {
              t.evidence = t.evidence.map((x) => (x.documentId === ed.to && x.supports !== "against" ? { ...x, supports: "against" as const, explanation: `${x.explanation} (Rejected by a clinician.)` } : x));
              exclude(t.id, [ed.to]);
            }
          }
        }
        break;
      }
      case "conflict.detected": {
        const p = e.payload as PayloadOf<"conflict.detected">;
        if (conflicts.get(p.conflict.id)?.resolution) break;
        upsert(conflicts, p.conflict);
        break;
      }
      case "conflict.resolved": {
        const p = e.payload as PayloadOf<"conflict.resolved">;
        const c = conflicts.get(p.conflictId);
        if (c) {
          c.status = p.status;
          c.resolution = p.decision;
        }
        break;
      }
      case "action.proposed": {
        const p = e.payload as PayloadOf<"action.proposed">;
        const prevA = actions.get(p.action.id);
        if (prevA && prevA.state !== "proposed") break;
        upsert(actions, p.action);
        if (p.action.taskId) touchTask(p.action.taskId, `Action proposed: ${p.action.what}`, at);
        break;
      }
      case "action.decided": {
        const p = e.payload as PayloadOf<"action.decided">;
        const a = actions.get(p.actionId);
        const systemWithdrawal = p.by.by.kind === "system" && p.by.by.rule === WITHDRAW_RULE;
        // A withdrawal never overrides a human decision recorded first (e.g. two servers racing:
        // approve on one, verify on the other). It applies only to live proposals.
        if (a && systemWithdrawal && a.state !== "proposed" && a.state !== "edited") break;
        if (a && systemWithdrawal) preWithdraw.set(a.id, { state: a.state, ...(a.decidedBy ? { decidedBy: a.decidedBy } : {}) });
        if (a) {
          a.decidedBy = p.by;
          switch (p.decision.decision) {
            case "approve":
              a.state = "approved";
              break;
            case "reject":
              a.state = "rejected";
              // A system withdrawal (task closed) is not a person rejecting an escalation: no cooldown.
              if (!(p.by.by.kind === "system" && p.by.by.rule === WITHDRAW_RULE)) extras.rejectedActions[a.id] = at;
              break;
            case "defer":
              a.state = "deferred";
              extras.deferredActions[a.id] = p.decision.until;
              break;
            case "edit":
              a.state = "edited";
              a.draft = p.decision.draft;
              break;
          }
          if (a.taskId) touchTask(a.taskId, `Action ${a.state}: ${a.what}`, at);
        }
        break;
      }
      case "action.delivered": {
        const p = e.payload as PayloadOf<"action.delivered">;
        const a = actions.get(p.actionId);
        if (a) {
          a.delivery = p.delivery;
          a.state = p.stage === "delivered" ? "delivered" : "sent";
          if (a.taskId) {
            extras.notifications.push({ taskId: a.taskId, actionId: a.id, at, acknowledged: false });
            touchTask(a.taskId, `${p.delivery.simulated ? "Simulated: " : ""}${a.state} via ${p.delivery.system}`, at);
          }
        }
        break;
      }
      case "action.acknowledged": {
        const p = e.payload as PayloadOf<"action.acknowledged">;
        const a = actions.get(p.actionId);
        if (a) {
          a.state = "acknowledged";
          for (const n of extras.notifications) if (n.actionId === a.id) n.acknowledged = true;
          if (a.taskId) touchTask(a.taskId, `Acknowledged by ${p.by}`, at);
        }
        break;
      }
      case "question.asked": {
        const p = e.payload as PayloadOf<"question.asked">;
        if (!questions.get(p.question.id)?.answer) upsert(questions, p.question);
        break;
      }
      case "question.answered": {
        const p = e.payload as PayloadOf<"question.answered">;
        const q = questions.get(p.questionId);
        if (q) {
          q.answer = p.answer;
          if (p.answer.provenance === "patient_reported" && /already|elsewhere|done|happened/i.test(p.answer.text)) {
            extras.patientReports.push({ taskId: q.about.find((id) => tasks.has(id)), text: p.answer.text, at });
          }
        }
        break;
      }
      case "clinical.decision_recorded": {
        const p = e.payload as PayloadOf<"clinical.decision_recorded">;
        const t = tasks.get(p.taskId);
        if (t) {
          t.outcome = p.outcome;
          t.decision = p.decision;
          if (p.reviewAt) t.reviewAt = p.reviewAt;
          else delete t.reviewAt;
          touchTask(p.taskId, `Clinical decision: ${p.outcome}${p.decision.note ? ` (${p.decision.note})` : ""}`, at);
        }
        break;
      }
      case "demo.clock_advanced":
      case "demo.reset":
        break;
    }
  }

  deriveEdges({ tasks, results, edges });

  // Corrections always win over later re-extractions.
  for (const c of corrections) applyCorrection(c);

  // ---- Derived (pure) values computed as of `asOf` ----
  const taskList = [...tasks.values()];
  for (const t of taskList) {
    if (t.recommendationOf && !deadlineSet.has(t.id)) {
      const f = findings.get(t.recommendationOf);
      if (f?.recommendation) t.due = { ...t.due, timing: structuredClone(f.recommendation.timing) };
    }
    const ev = evaluateTiming(t.due.timing, asOf);
    const closed = isClosed(t, asOf);
    t.due = { state: closed ? "none" : ev.dueState, timing: t.due.timing, why: closed ? closedWhy(t) : `${ev.derivation} ${ev.why}`.trim() };
  }

  const runs: AIRun[] = input.runs
    .filter((r) => r.patientId === patient.id && recordedBy(r.startedAt, asOf))
    .map((r) => {
      const run: AIRun = {
        id: r.id,
        patientId: r.patientId,
        step: r.step,
        model: r.model,
        trigger: r.trigger,
        // Viewed from an earlier point in time, a run that finished later was still running.
        status:
          r.finishedAt && !recordedBy(r.finishedAt, asOf)
            ? "running"
            : r.status === "running" && input.wallNow && Date.parse(input.wallNow) - Date.parse(r.wallStartedAt ?? r.startedAt) > STALE_RUN_MS
              ? "failed"
              : r.status,
        startedAt: r.startedAt,
        inputDocumentIds: r.inputDocumentIds,
        output: r.finishedAt && !recordedBy(r.finishedAt, asOf) ? null : r.output,
        needsHumanReview: r.needsHumanReview,
      };
      if (r.finishedAt && recordedBy(r.finishedAt, asOf)) run.finishedAt = r.finishedAt;
      if (run.status === "failed") run.error = r.error ?? "The run did not finish (timed out or interrupted).";
      return run;
    });

  const state: CaseState = {
    patient: structuredClone(patient),
    asOf,
    summary: [],
    documents: sortBy([...documents.values()], (d) => d.occurredAt ?? d.receivedAt),
    concerns: [...concerns.values()],
    orders: sortBy([...orders.values()], (o) => o.orderedAt ?? ""),
    appointments: sortBy([...appointments.values()], (a) => a.scheduledFor ?? ""),
    results: [...results.values()],
    findings: [...findings.values()],
    tasks: taskList,
    barriers: [...barriers.values()],
    conflicts: [...conflicts.values()],
    actions: [...actions.values()],
    questions: [...questions.values()],
    edges: [...edges.values()],
    aiRuns: runs,
  };

  for (const t of state.tasks) t.whyInList = explainTask(t, state, extras, asOf).whyInList;
  state.summary = buildSummary(state, extras);
  return { state, extras };
}

/**
 * Closed tasks stop reminding (R18). A deferred task is closed only until its
 * documented review date; from reviewAt on it resurfaces.
 */
export function isClosed(t: Task, asOf?: string): boolean {
  if (t.outcome === "deferred") return !(asOf && t.reviewAt && recordedBy(t.reviewAt, asOf));
  return t.outcome === "verified" || t.outcome === "declined" || t.outcome === "replaced";
}

function closedWhy(t: Task): string {
  switch (t.outcome) {
    case "verified":
      return "Completed and verified by a clinician; no further reminders.";
    case "declined":
      return "Declined after a documented discussion; no reminders.";
    case "replaced":
      return "Replaced by a different documented plan.";
    case "deferred":
      return t.reviewAt ? `Deferred by a documented decision until ${t.reviewAt.slice(0, 10)}.` : "Deferred by a documented decision.";
    default:
      return "";
  }
}

function sortBy<T>(xs: T[], key: (x: T) => string): T[] {
  return xs.sort((a, b) => key(a).localeCompare(key(b)));
}

/**
 * Relationship edges implied by recorded facts (for the case map), derived so
 * they are exact at every asOf: who a task is assigned to, where a result or
 * task was reviewed, what replaced a plan, and which evidence completed a task
 * once a clinician verified it. Each carries the citations of its decision.
 */
function deriveEdges(m: { tasks: Map<string, Task>; results: Map<string, Result>; edges: Map<string, CaseEdge> }) {
  const add = (e: CaseEdge) => {
    const prev = m.edges.get(e.id);
    if (!prev || prev.status === "proposed") m.edges.set(e.id, e);
  };
  for (const t of m.tasks.values()) {
    const transferPending = Boolean(t.owner.transfer && !t.owner.transfer.acceptedBy);
    if (t.owner.userId && t.owner.state !== "none" && t.owner.state !== "waiting_on_other_team" && !transferPending) {
      add({
        id: stableId("edge", t.id, t.owner.userId, "assigned_to"),
        from: t.id,
        to: t.owner.userId,
        kind: "assigned_to",
        citations: [],
        confidence: t.owner.state === "suggested" ? { level: "medium", sources: ["uncertain_match"], wouldResolve: "The owner acknowledging responsibility" } : { level: "high", sources: [] },
        status: t.owner.state === "suggested" ? "proposed" : "accepted",
      });
    }
    const dec = t.decision;
    if (dec && (t.outcome === "verified" || t.outcome === "replaced" || t.outcome === "declined" || t.outcome === "deferred")) {
      const docs = [...new Set(dec.citations.map((c) => c.documentId))];
      for (const d of docs)
        add({
          id: stableId("edge", t.id, d, t.outcome === "replaced" ? "replaced_by" : "reviewed_in"),
          from: t.id,
          to: d,
          kind: t.outcome === "replaced" ? "replaced_by" : "reviewed_in",
          citations: dec.citations.filter((c) => c.documentId === d),
          confidence: { level: "high", sources: [] },
          status: "accepted",
          decidedBy: dec,
        });
    }
    if (t.outcome === "verified") {
      for (const ev of t.evidence.filter((x) => x.supports === "completion" && x.provenance !== "patient_reported")) {
        const id = stableId("edge", t.id, ev.documentId, "completed_by");
        const prev = m.edges.get(id);
        if (prev && prev.status === "rejected") continue;
        m.edges.set(id, {
          id,
          from: t.id,
          to: ev.documentId,
          kind: "completed_by",
          citations: ev.citations,
          confidence: { level: "high", sources: [] },
          status: "accepted",
          ...(dec ? { decidedBy: dec } : {}),
        });
      }
    }
  }
  for (const r of m.results.values()) {
    if (!r.reviewedBy) continue;
    const reviewer = r.reviewedBy.by.kind === "user" ? r.reviewedBy.by.userId : null;
    if (!reviewer) continue;
    add({
      id: stableId("edge", r.id, reviewer, "reviewed_in"),
      from: r.id,
      to: reviewer,
      kind: "reviewed_in",
      citations: r.reviewedBy.citations,
      confidence: { level: "high", sources: [] },
      status: "accepted",
      decidedBy: r.reviewedBy,
    });
  }
}
