/**
 * Write commands. Each: permission check -> validation -> event(s) -> (rules).
 * Route handlers call these; they contain no business logic themselves.
 */
import type {
  Actor,
  ActionDecision,
  Barrier,
  CaseEdge,
  ClarifyingQuestion,
  Conflict,
  Decision,
  Document,
  DocumentType,
  ProposedAction,
  Result,
  Task,
  TaskOutcome,
} from "@/shared/types";
import { getStore } from "./db";
import { now } from "./clock";
import { newId, stableId } from "./ids";
import { EngineError, businessRule, notFound } from "./errors";
import { appendEvent, appendEvents } from "./events/append";
import { assertAllowed, permissionForDecision } from "./permissions";
import { loadCase } from "./service/caseStore";
import { canVerify } from "./rules/completion";
import { processDocument, rulesPass } from "./pipeline/orchestrator";
import * as S from "./schemas/contract";
import { withPatientLock } from "./service/locks";
import { getStore as store } from "./db";
import type { Patient, Timing } from "@/shared/types";

/** Caregivers may act only within an explicit authorization on the patient's record. */
function assertOnRecord(actor: Actor, patient: Patient) {
  if (actor.kind === "caregiver" && !patient.caregivers.some((c) => c.name === actor.name))
    throw new EngineError("forbidden", "This caregiver is not authorized for this patient.");
}

/** An AI actor must point at a real run (no invented provenance). */
async function assertRealRun(actor: Actor) {
  if (actor.kind !== "ai") return;
  const runs = await store().listAllRuns();
  if (!runs.some((r) => r.id === actor.runId)) throw new EngineError("validation_error", "The AI actor references a run that does not exist.");
}

function decisionOf(actor: Actor, at: string, note?: string, citations: Decision["citations"] = []): Decision {
  const d: Decision = { by: actor, at, citations };
  if (note) d.note = note;
  return d;
}

function idem(key: string | undefined, suffix: string) {
  return key ? `${key}:${suffix}` : undefined;
}

/** True if a request with this Idempotency-Key was already applied (exact key or key:suffix). */
async function alreadyApplied(patientId: string, key?: string): Promise<boolean> {
  if (!key) return false;
  const events = await getStore().listEvents(patientId);
  return events.some((e) => e.idempotencyKey === key || e.idempotencyKey?.startsWith(`${key}:`));
}

// ---------------- documents ----------------

export interface ConfirmInput {
  patientId: string;
  type?: DocumentType;
  title?: string;
  dates?: { occurredAt?: string | null; documentedAt?: string | null; availableAt?: string | null };
  source?: { name: string };
  author?: string;
}

/** A person confirms patient, type, dates and source; then the real pipeline runs. */
export async function confirmDocument(documentId: string, input: ConfirmInput, actor: Actor, opts: { idempotencyKey?: string; runPipeline?: "inline" | "deferred" } = {}) {
  assertAllowed(actor, "confirm_document", { patientId: input.patientId });
  return withPatientLock(`doc:${documentId}`, () => withPatientLock(input.patientId, () => confirmInner(documentId, input, actor, opts)));
}

async function confirmInner(documentId: string, input: ConfirmInput, actor: Actor, opts: { idempotencyKey?: string; runPipeline?: "inline" | "deferred" }) {
  const store = getStore();
  // Validate every input BEFORE any write, so a bad request can never strand the document.
  for (const k of ["occurredAt", "documentedAt", "availableAt"] as const) {
    const v = input.dates?.[k];
    if (v && !S.ISODate.safeParse(v).success) throw new EngineError("validation_error", `${k} is not a real ISO date: ${v}`);
  }
  if (input.type && !S.DocumentType.safeParse(input.type).success) throw new EngineError("validation_error", "Unknown document type");
  const row = await store.getDocument(documentId);
  if (!row) throw notFound("Document", documentId);
  const patient = await store.getPatient(input.patientId);
  if (!patient) throw notFound("Patient", input.patientId);
  const doc = row.document;
  if (doc.confirmedBy) {
    if (doc.patientId === input.patientId) return { document: doc, pipeline: null, alreadyConfirmed: true };
    throw new EngineError("conflict", "This document was already confirmed for a different patient.");
  }
  // Only after validation finished: the injection, patient-match and readability checks must have run.
  if (doc.status !== "awaiting_confirmation" && doc.status !== "needs_attention")
    throw new EngineError("conflict", `The document cannot be confirmed while it is "${doc.status}". Wait for validation to finish.`);
  const at = await now();
  const updated: Document = { ...doc, patientId: input.patientId, status: "extracting" };
  if (input.type) updated.type = input.type;
  if (input.title) updated.title = input.title;
  if (input.author) updated.author = input.author;
  if (input.source?.name) updated.source = { ...updated.source, name: input.source.name };
  for (const k of ["occurredAt", "documentedAt", "availableAt"] as const) {
    const v = input.dates?.[k];
    if (v === null) delete updated[k];
    else if (v) updated[k] = v;
  }
  // Issues a person resolved by confirming are cleared; the rest stay visible.
  updated.issues = updated.issues.filter((i) => i.kind !== "patient_match_uncertain" && !(i.kind === "date_missing" && updated.occurredAt));
  const decision = decisionOf(actor, at, "Confirmed patient, type, dates and source");
  updated.confirmedBy = decision;
  const events = [];
  if (!doc.patientId || doc.patientId !== input.patientId) {
    events.push({ patientId: input.patientId, type: "document.received" as const, actor, payload: { document: { ...updated, status: "awaiting_confirmation" as const, confirmedBy: undefined } }, effectiveAt: updated.occurredAt, idempotencyKey: idem(opts.idempotencyKey, "received") });
  }
  events.push({ patientId: input.patientId, type: "document.confirmed" as const, actor, payload: { document: updated, decision }, effectiveAt: updated.occurredAt, idempotencyKey: idem(opts.idempotencyKey, "confirmed") });
  // Events first, then the operational row: if the events are refused, nothing is marked confirmed.
  await appendEvents(events.map((e) => ({ ...e, payload: { ...e.payload, document: stripUndefined(e.payload.document) } })) as never);
  await store.updateDocument(documentId, updated);
  if (opts.runPipeline === "deferred") return { document: updated, pipeline: null, alreadyConfirmed: false };
  const report = await processDocument(documentId);
  const final = (await store.getDocument(documentId))!.document;
  return { document: final, pipeline: report, alreadyConfirmed: false };
}

function stripUndefined<T extends object>(o: T): T {
  return JSON.parse(JSON.stringify(o));
}

// ---------------- results ----------------

export async function reviewResult(resultId: string, patientId: string, actor: Actor, note?: string, idempotencyKey?: string): Promise<Result> {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "review_result", { patientId });
  const { state } = await loadCase(patientId);
  const r = state.results.find((x) => x.id === resultId);
  if (!r) throw notFound("Result", resultId);
  if (r.reviewedBy) return r;
  await appendEvent({ patientId, type: "result.reviewed", actor, payload: { resultId, decision: decisionOf(actor, await now(), note, r.summaryCitations) }, idempotencyKey });
  // Reviewing a result never closes tasks by itself (spec §22).
  return (await loadCase(patientId)).state.results.find((x) => x.id === resultId)!;
  });
}

// ---------------- tasks ----------------

export async function reviewTask(taskId: string, patientId: string, body: { outcome: TaskOutcome; note?: string; reviewAt?: string }, actor: Actor, idempotencyKey?: string): Promise<Task> {
  return withPatientLock(patientId, async () => {
  const { state } = await loadCase(patientId);
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) throw notFound("Task", taskId);
  const at = await now();
  switch (body.outcome) {
    case "verified": {
      assertAllowed(actor, "verify_completion", { patientId });
      if (task.outcome === "verified") return task; // idempotent
      if (["declined", "deferred", "replaced"].includes(task.outcome)) throw new EngineError("conflict", `This task is ${task.outcome}; reopen it first.`);
      const ok = canVerify(task);
      if (!ok.ok) throw businessRule(ok.reason!);
      const cites = task.evidence.filter((e) => e.supports === "completion").flatMap((e) => e.citations);
      await appendEvent({ patientId, type: "clinical.decision_recorded", actor, payload: { taskId, outcome: "verified", decision: decisionOf(actor, at, body.note ?? "Reviewed completion evidence", cites) }, idempotencyKey });
      break;
    }
    case "deferred":
    case "declined":
    case "replaced":
    case "undeterminable": {
      assertAllowed(actor, "record_clinical_decision", { patientId });
      if (task.outcome === body.outcome) return task; // idempotent
      if (["verified", "declined", "deferred", "replaced"].includes(task.outcome)) throw new EngineError("conflict", `This task is already ${task.outcome}; reopen it first.`);
      if (!body.note?.trim()) throw businessRule("A documented decision needs a note explaining it.");
      if (body.outcome === "deferred" && !body.reviewAt) throw businessRule("A deferral needs a review date so the task comes back.");
      const payload: Parameters<typeof appendEvent<"clinical.decision_recorded">>[0]["payload"] = { taskId, outcome: body.outcome, decision: decisionOf(actor, at, body.note) };
      if (body.reviewAt) payload.reviewAt = body.reviewAt;
      await appendEvent({ patientId, type: "clinical.decision_recorded", actor, payload, idempotencyKey });
      break;
    }
    case "open": {
      assertAllowed(actor, "record_clinical_decision", { patientId });
      if (task.outcome === "open") return task;
      await appendEvent({ patientId, type: "task.reopened", actor, payload: { taskId, reason: body.note ?? "Reopened by a clinician" }, idempotencyKey });
      break;
    }
    default:
      throw businessRule(`"${body.outcome}" is set by evidence and rules, not by hand. Use verified, deferred, declined, replaced, undeterminable or open.`);
  }
  // Leave nothing live behind (withdraw proposals) or restore them on reopen, right away.
  await rulesPass(patientId, `task.review ${taskId}`);
  return (await loadCase(patientId)).state.tasks.find((t) => t.id === taskId)!;
  });
}

export async function changeOwner(
  taskId: string,
  patientId: string,
  body: { op: "assign" | "acknowledge" | "transfer" | "accept"; to?: string },
  actor: Actor,
  idempotencyKey?: string,
): Promise<Task> {
  return withPatientLock(patientId, async () => {
  const { state } = await loadCase(patientId);
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) throw notFound("Task", taskId);
  const at = await now();
  const who = (id?: string) => state.patient.careTeam.find((m) => m.userId === id || m.name === id || m.team === id);
  const actorName = actor.kind === "user" ? actor.name : "unknown";
  switch (body.op) {
    case "assign": {
      assertAllowed(actor, "assign_owner", { patientId });
      if (!body.to?.trim()) throw new EngineError("validation_error", "Assign needs a recipient (to).");
      const m = who(body.to);
      if (!m) throw new EngineError("validation_error", `"${body.to}" is not on this patient's care team.`);
      await appendEvent({ patientId, type: "owner.assigned", actor, payload: { taskId, ownership: { state: "assigned", userId: m.userId, name: m.name, ...(m.team ? { team: m.team } : {}) } }, idempotencyKey });
      break;
    }
    case "acknowledge": {
      assertAllowed(actor, "acknowledge_owner", { patientId });
      if (task.owner.state !== "assigned" && task.owner.state !== "suggested") throw businessRule("Only an assigned or suggested owner can acknowledge.");
      if (actor.kind === "user" && task.owner.userId && task.owner.userId !== actor.userId && actor.role !== "supervisor")
        throw businessRule("Only the owner (or a supervisor) can acknowledge responsibility.");
      await appendEvent({ patientId, type: "owner.acknowledged", actor, payload: { taskId, ownership: { ...task.owner, state: "acknowledged", ...(actor.kind === "user" ? { userId: actor.userId, name: actor.name } : {}) } }, idempotencyKey });
      break;
    }
    case "transfer": {
      assertAllowed(actor, "transfer_owner", { patientId });
      if (!body.to?.trim()) throw new EngineError("validation_error", "A transfer needs a recipient.");
      const m = who(body.to);
      const knownTeam = state.patient.careTeam.some((x) => x.team === body.to);
      if (!m && !knownTeam) throw new EngineError("validation_error", `"${body.to}" is not a person or team on this patient's care team.`);
      const to = m?.name ?? body.to;
      await appendEvent({
        patientId,
        type: "owner.transfer_requested",
        actor,
        payload: { taskId, ownership: { ...task.owner, state: "waiting_on_other_team", ...(m?.team ? { team: m.team } : { team: to }), transfer: { from: task.owner.name ?? task.owner.team ?? "unassigned", to, requestedBy: actorName, requestedAt: at } }, context: task.whyInList },
        idempotencyKey,
      });
      break;
    }
    case "accept": {
      assertAllowed(actor, "accept_transfer", { patientId });
      if (!task.owner.transfer || task.owner.transfer.acceptedBy) throw businessRule("There is no pending transfer to accept.");
      if (task.owner.transfer.requestedBy === actorName) throw businessRule("The person who requested a transfer cannot accept it themselves.");
      await appendEvent({
        patientId,
        type: "owner.transfer_accepted",
        actor,
        payload: {
          taskId,
          ownership: {
            state: "acknowledged",
            ...(actor.kind === "user" ? { userId: actor.userId, name: actor.name } : {}),
            team: task.owner.transfer.to,
            transfer: { ...task.owner.transfer, acceptedBy: actorName, acceptedAt: at },
          },
        },
        idempotencyKey,
      });
      break;
    }
  }
  return (await loadCase(patientId)).state.tasks.find((t) => t.id === taskId)!;
  });
}

// ---------------- actions ----------------

/** Finished for good (a deferral comes back at its review date, so its proposals stay usable). */
const isFinished = (t: Task) => t.outcome === "verified" || t.outcome === "declined" || t.outcome === "replaced";

/** Kinds that still make sense on a closed task (explaining a finished item; noting it for a visit). */
const CLOSED_TASK_OK = new Set<ProposedAction["kind"]>(["patient_explanation", "agenda_item"]);

/** Sidd's AI proposes through this; the engine validates and records it. */
export async function proposeAction(action: ProposedAction, actor: Actor, patientId: string, idempotencyKey?: string): Promise<ProposedAction> {
  return withPatientLock(patientId, async () => {
  if (actor.kind === "user") assertAllowed(actor, "propose_action", { patientId });
  else if (actor.kind !== "ai" && actor.kind !== "system") assertAllowed(actor, "propose_action", { patientId });
  const parsed = S.ProposedAction.safeParse({ ...action, id: action.id || newId("action"), state: "proposed", proposedBy: actor });
  if (!parsed.success) throw new EngineError("validation_error", "Invalid proposed action", parsed.error.issues);
  await assertRealRun(actor);
  const { state } = await loadCase(patientId);
  const forTask = parsed.data.taskId ? state.tasks.find((t) => t.id === parsed.data.taskId) : undefined;
  if (parsed.data.taskId && !forTask) throw notFound("Task", parsed.data.taskId);
  if (forTask && isFinished(forTask) && !CLOSED_TASK_OK.has(parsed.data.kind))
    throw new EngineError("conflict", `This follow-up is already ${forTask.outcome}; reopen it before proposing new work on it.`);
  if (state.actions.some((a) => a.id === parsed.data.id)) throw new EngineError("conflict", "An action with this id already exists; propose a new one instead of overwriting it.");
  // Every citation must point at real text (no citation drift from drafting).
  const docs = new Map(state.documents.map((d) => [d.id, d.text]));
  for (const c of parsed.data.citations)
    if (docs.get(c.documentId)?.slice(c.start, c.end) !== c.quote) throw new EngineError("validation_error", "A citation does not match its document text.");
  const delivered = { ...parsed.data };
  delete delivered.delivery; // a proposal can never arrive pre-delivered
  delete delivered.decidedBy;
  await appendEvent({ patientId, type: "action.proposed", actor, payload: { action: delivered }, idempotencyKey });
  return (await loadCase(patientId)).state.actions.find((a) => a.id === delivered.id)!;
  });
}

export async function decideAction(actionId: string, patientId: string, decision: ActionDecision, actor: Actor, idempotencyKey?: string): Promise<ProposedAction> {
  return withPatientLock(patientId, async () => {
  const { state } = await loadCase(patientId);
  const action = state.actions.find((a) => a.id === actionId);
  if (!action) throw notFound("Action", actionId);
  assertAllowed(actor, permissionForDecision(action, decision), { patientId });
  if (await alreadyApplied(patientId, idempotencyKey)) return action; // retried request: same result, no new events
  const terminal = ["rejected", "sent", "delivered", "acknowledged"].includes(action.state);
  // Repeating an approval of something already approved/sent is a no-op (double-click without a key).
  if (decision.decision === "approve" && ["approved", "sent", "delivered", "acknowledged"].includes(action.state)) return action;
  if (decision.decision === "reject" && action.state === "rejected") return action;
  // Once sent (or rejected) an action is final: a draft cannot be rewritten after the fact.
  if (terminal) throw new EngineError("conflict", `This action is already ${action.state}; propose a new action instead.`);
  if (decision.decision === "approve" && action.taskId && !CLOSED_TASK_OK.has(action.kind)) {
    const task = state.tasks.find((t) => t.id === action.taskId);
    if (task && isFinished(task))
      throw new EngineError("conflict", `This follow-up is already ${task.outcome}; nothing will be sent for it. Reopen it first if it is still needed.`);
  }
  const at = await now();
  const events: Parameters<typeof appendEvents>[0] = [
    { patientId, type: "action.decided", actor, payload: { actionId, decision, by: decisionOf(actor, at, "note" in decision ? decision.note : undefined) }, idempotencyKey: idem(idempotencyKey, "decided") },
  ];
  if (decision.decision === "approve") {
    // Approval hands the action to the SIMULATED outbox. Sent != delivered != read.
    events.push({
      patientId,
      type: "action.delivered",
      actor: { kind: "system", rule: "outbox.simulated" },
      payload: { actionId, delivery: { system: "CareThread simulated outbox (no real message sent)", at, simulated: true }, stage: "sent" },
      idempotencyKey: idem(idempotencyKey, "sent"),
    });
  }
  if (decision.decision === "defer" && action.taskId) {
    // Deferring an action is not a clinical deferral of the task; nothing else changes.
  }
  await appendEvents(events);
  return (await loadCase(patientId)).state.actions.find((a) => a.id === actionId)!;
  });
}

// ---------------- edges, conflicts, barriers, corrections, questions ----------------

export async function decideEdge(edgeId: string, patientId: string, status: "accepted" | "rejected", actor: Actor, note?: string, idempotencyKey?: string): Promise<CaseEdge> {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "accept_edge", { patientId });
  const { state } = await loadCase(patientId);
  const edge = state.edges.find((e) => e.id === edgeId);
  if (!edge) throw notFound("Relationship", edgeId);
  const stored = (await getStore().listEvents(patientId, { types: ["edge.proposed"] })).some((e) => (e.payload as { edge: { id: string } }).edge.id === edgeId);
  if (!stored) {
    // Derived links mirror recorded facts; change the fact instead (ownership, review, decision).
    const task = state.tasks.find((t) => t.id === edge.from);
    if (edge.kind === "assigned_to" && edge.status === "proposed" && status === "accepted" && task?.owner.state === "suggested" && task.owner.userId) {
      await changeOwner(task.id, patientId, { op: "assign", to: task.owner.userId }, actor, idempotencyKey);
      return (await loadCase(patientId)).state.edges.find((e) => e.id === edgeId) ?? edge;
    }
    if (edge.kind === "assigned_to" || edge.kind === "reviewed_in" || edge.kind === "replaced_by" || edge.kind === "completed_by")
      throw businessRule(`This "${edge.kind.replace(/_/g, " ")}" link follows a recorded decision; change the owner or the decision instead.`);
  }
  await appendEvent({ patientId, type: status === "accepted" ? "edge.accepted" : "edge.rejected", actor, payload: { edgeId, decision: decisionOf(actor, await now(), note) }, idempotencyKey });
  return (await loadCase(patientId)).state.edges.find((e) => e.id === edgeId)!;
  });
}

export async function resolveConflict(conflictId: string, patientId: string, body: { status: Conflict["status"]; note: string }, actor: Actor, idempotencyKey?: string): Promise<Conflict> {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "resolve_conflict", { patientId });
  const { state } = await loadCase(patientId);
  if (!state.conflicts.some((c) => c.id === conflictId)) throw notFound("Conflict", conflictId);
  if (!body.note?.trim()) throw businessRule("Resolving a conflict needs a note.");
  await appendEvent({ patientId, type: "conflict.resolved", actor, payload: { conflictId, status: body.status, decision: decisionOf(actor, await now(), body.note) }, idempotencyKey });
  return (await loadCase(patientId)).state.conflicts.find((c) => c.id === conflictId)!;
  });
}

export async function recordBarrier(patientId: string, body: { taskId: string; kind: Barrier["kind"]; note: string; citations?: Decision["citations"] }, actor: Actor, idempotencyKey?: string) {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "record_barrier", { patientId });
  const { state } = await loadCase(patientId);
  assertOnRecord(actor, state.patient);
  assertCaregiverScope(actor, state.patient);
  if (!state.tasks.some((t) => t.id === body.taskId)) throw notFound("Task", body.taskId);
  const docs = new Map(state.documents.map((d) => [d.id, d.text]));
  for (const c of body.citations ?? [])
    if (docs.get(c.documentId)?.slice(c.start, c.end) !== c.quote) throw new EngineError("validation_error", "A citation does not match its document text.");
  const patientVoice = actor.kind === "patient" || actor.kind === "caregiver";
  const id = stableId("barrier", body.taskId, body.kind, body.note);
  // A barrier without a cited source is recorded as a question to investigate (R14).
  const sourced = (body.citations?.length ?? 0) > 0 || patientVoice;
  await appendEvents([
    {
      patientId,
      type: "barrier.recorded",
      actor,
      payload: {
        barrier: {
          id,
          taskId: body.taskId,
          kind: body.kind,
          status: sourced ? "open" : "investigating",
          // Staff entering what they were told is documentation by staff; never labeled as AI.
          provenance: patientVoice ? "patient_reported" : "documented_fact",
          citations: body.citations ?? [],
          nextAction: body.note,
        },
      },
      idempotencyKey,
    },
  ]);
  return (await loadCase(patientId)).state.barriers.find((b) => b.id === id)!;
  });
}

export async function updateBarrier(patientId: string, barrierId: string, patch: { status?: "open" | "investigating" | "addressed"; ownerName?: string; nextAction?: string }, actor: Actor, note?: string, idempotencyKey?: string) {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "update_barrier", { patientId });
  const { state } = await loadCase(patientId);
  if (!state.barriers.some((b) => b.id === barrierId)) throw notFound("Barrier", barrierId);
  await appendEvent({ patientId, type: "barrier.updated", actor, payload: { barrierId, patch, ...(note ? { note } : {}) }, idempotencyKey });
  // Addressing a barrier never completes the medical follow-up (spec §15).
  return (await loadCase(patientId)).state.barriers.find((b) => b.id === barrierId)!;
  });
}

const CORRECTABLE: Record<string, string[]> = {
  con_: ["label", "status"],
  ord_: ["label", "reason", "concernIds", "kind"],
  res_: ["orderId", "summary"],
  fnd_: ["description", "location", "incidental", "recommendation.timing", "recommendation.conditions", "noFollowUpNeeded"],
  apt_: ["status", "purpose", "scheduledFor", "relatedOrderIds"],
  bar_: ["kind", "taskId", "status"],
  task_: ["title"],
};

export async function correctExtraction(patientId: string, body: { targetId: string; field: string; value: unknown; note: string }, actor: Actor, idempotencyKey?: string) {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "correct_extraction", { patientId });
  const prefix = Object.keys(CORRECTABLE).find((p) => body.targetId.startsWith(p));
  if (!prefix || !CORRECTABLE[prefix].includes(body.field))
    throw new EngineError("validation_error", `Field "${body.field}" of ${body.targetId} cannot be corrected here.`, { allowed: prefix ? CORRECTABLE[prefix] : [] });
  if (!body.note?.trim()) throw businessRule("A correction needs a note.");
  const before = await loadCase(patientId);
  const all = [...before.state.concerns, ...before.state.orders, ...before.state.results, ...before.state.findings, ...before.state.appointments, ...before.state.barriers, ...before.state.tasks] as unknown as Record<string, unknown>[];
  const target = all.find((x) => x.id === body.targetId);
  if (!target) throw notFound("Item", body.targetId);
  const previous = body.field.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], target);
  // Validate the corrected entity BEFORE anything is written (an invalid correction must never enter the log).
  const copy = structuredClone(target);
  const parts = body.field.split(".");
  let cur = copy as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    if (typeof cur[parts[i]] !== "object" || cur[parts[i]] === null) cur[parts[i]] = {};
    cur = cur[parts[i]] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = body.value;
  const schemaFor = { con_: S.Concern, ord_: S.Order, res_: S.Result, fnd_: S.Finding, apt_: S.Appointment, bar_: S.Barrier, task_: S.Task }[prefix as "con_"];
  if (!schemaFor.safeParse(copy).success) throw new EngineError("validation_error", "The corrected value does not fit this field.");
  // Supersede the previous correction of the same field, if any.
  const prior = (await getStore().listEvents(patientId, { types: ["extraction.corrected"] }))
    .filter((e) => (e.payload as { targetId: string; field: string }).targetId === body.targetId && (e.payload as { field: string }).field === body.field)
    .pop();
  const evt = await appendEvent({
    patientId,
    type: "extraction.corrected",
    actor,
    payload: { targetId: body.targetId, field: body.field, value: body.value, previous, note: body.note, decision: decisionOf(actor, await now(), body.note) },
    supersedes: prior?.id,
    idempotencyKey,
  });
  await rulesPass(patientId, `extraction.corrected ${evt.id}`);
  return { event: evt, diff: { before: previous, after: body.value } };
  });
}

export async function answerQuestion(questionId: string, patientId: string, answer: string, actor: Actor, idempotencyKey?: string): Promise<ClarifyingQuestion> {
  return withPatientLock(patientId, async () => {
  assertAllowed(actor, "answer_question", { patientId });
  const { state } = await loadCase(patientId);
  const q = state.questions.find((x) => x.id === questionId);
  if (!q) throw notFound("Question", questionId);
  assertOnRecord(actor, state.patient);
  assertCaregiverScope(actor, state.patient);
  const patientSide = actor.kind === "patient" || actor.kind === "caregiver";
  if (patientSide && q.askedOf && q.askedOf !== "patient" && q.askedOf !== "caregiver")
    throw new EngineError("forbidden", "This question is for the care team.");
  if (q.answer) return q; // already answered (idempotent)
  if (!answer.trim()) throw new EngineError("validation_error", "The answer is empty.");
  const provenance = actor.kind === "patient" || actor.kind === "caregiver" ? "patient_reported" : actor.kind === "user" && actor.role === "clinician" ? "clinician_opinion" : "documented_fact";
  await appendEvent({ patientId, type: "question.answered", actor, payload: { questionId, answer: { text: answer.trim(), by: actor, at: await now(), provenance } }, idempotencyKey });
  return (await loadCase(patientId)).state.questions.find((x) => x.id === questionId)!;
  });
}

/** The recipient (or a staff member on their behalf) acknowledges a delivered action/notification. */
export async function acknowledgeAction(actionId: string, patientId: string, actor: Actor, idempotencyKey?: string): Promise<ProposedAction> {
  assertAllowed(actor, "acknowledge_owner", { patientId });
  return withPatientLock(patientId, async () => {
    const { state } = await loadCase(patientId);
    const a = state.actions.find((x) => x.id === actionId);
    if (!a) throw notFound("Action", actionId);
    if (a.state === "acknowledged") return a;
    if (a.state !== "sent" && a.state !== "delivered") throw businessRule("Only a sent action can be acknowledged.");
    await appendEvent({ patientId, type: "action.acknowledged", actor, payload: { actionId, by: actor.kind === "user" ? actor.name : actor.kind, at: await now() }, idempotencyKey });
    return (await loadCase(patientId)).state.actions.find((x) => x.id === actionId)!;
  });
}

/** A clinician sets or changes a task's timing (keeps the original recommendation; resolves timing questions). */
export async function changeDeadline(taskId: string, patientId: string, body: { timing: Timing; note: string }, actor: Actor, idempotencyKey?: string): Promise<Task> {
  assertAllowed(actor, "change_deadline", { patientId });
  const timing = S.Timing.parse(body.timing);
  if (!body.note?.trim()) throw businessRule("Changing timing needs a note.");
  return withPatientLock(patientId, async () => {
    const { state } = await loadCase(patientId);
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) throw notFound("Task", taskId);
    const at = await now();
    const events: Parameters<typeof appendEvents>[0] = [
      { patientId, type: "task.deadline_changed", actor, payload: { taskId, timing, previous: task.due.timing, decision: decisionOf(actor, at, body.note) }, idempotencyKey: idem(idempotencyKey, "deadline") },
    ];
    for (const q of state.questions.filter((x) => !x.answer && x.about.includes(taskId) && /when|date|timing/i.test(x.question)))
      events.push({ patientId, type: "question.answered", actor, payload: { questionId: q.id, answer: { text: `Timing set by clinician: ${body.note}`, by: actor, at, provenance: "clinician_opinion" } } });
    await appendEvents(events);
    return (await loadCase(patientId)).state.tasks.find((t) => t.id === taskId)!;
  });
}

/**
 * Create a NEW fictional patient (for the "paste an unfamiliar record" demo).
 * Always fictional; gets the demo care team so ownership and permissions work.
 */
export async function createFictionalPatient(body: { name: string; dob: string }, actor: Actor) {
  assertAllowed(actor, "upload_document");
  if (actor.kind !== "user") throw new EngineError("forbidden", "Only staff can add a patient.");
  const name = body.name.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 80 || !/^[\p{L}][\p{L} .'-]*$/u.test(name)) throw new EngineError("validation_error", "Enter a first and last name (letters only).");
  if (!S.ISODate.safeParse(body.dob).success || body.dob.length !== 10) throw new EngineError("validation_error", "Date of birth must be YYYY-MM-DD.");
  const id = `pat_${name.toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").trim().replace(/ +/g, "_")}`.slice(0, 60);
  if (id === "pat_") throw new EngineError("validation_error", "Enter a first and last name.");
  const existing = await getStore().getPatient(id);
  if (existing) {
    if (existing.dob === body.dob) return existing;
    throw new EngineError("conflict", "A different fictional patient already has this name.");
  }
  const patient: Patient = {
    id,
    name,
    dob: body.dob,
    careTeam: [
      { userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician", team: "Primary Care - Maple Street" },
      { userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator", team: "Care Coordination" },
      { userId: "usr_lena_ortiz", name: "Dr. Lena Ortiz", role: "supervisor", team: "Clinical Quality" },
    ],
    caregivers: [],
  };
  await getStore().upsertPatient(patient);
  return patient;
}

/**
 * A patient (or authorized caregiver) sends an update from the patient view:
 * a question, an obstacle, or "this may already have happened". It arrives as a
 * patient-portal message in the intake inbox; staff confirm it and the real
 * pipeline reads it (barriers, patient-reported completion), so nothing changes
 * the case until the care team has looked. A question is also put on the case
 * immediately, addressed to the coordinator.
 */
export async function patientUpdate(
  body: { kind: "question" | "barrier" | "already_done"; text: string; taskId?: string },
  actor: Actor,
) {
  if (actor.kind !== "patient" && actor.kind !== "caregiver") throw new EngineError("forbidden", "Patient updates come from the patient or an authorized caregiver.");
  const patientId = actor.patientId;
  assertAllowed(actor, "report_patient_update", { patientId });
  const text = body.text?.trim();
  if (!text) throw new EngineError("validation_error", "The message is empty.");
  if (text.length > 4000) throw new EngineError("validation_error", "The message is too long (4,000 characters max).");
  return withPatientLock(patientId, async () => {
    const { state } = await loadCase(patientId);
    assertOnRecord(actor, state.patient);
    assertCaregiverScope(actor, state.patient);
    if (body.taskId && !state.tasks.some((t) => t.id === body.taskId)) throw new EngineError("validation_error", "Unknown item.");
    const who = actor.kind === "caregiver" ? `${actor.name} (caregiver for ${state.patient.name})` : `${state.patient.name} (patient)`;
    const label = { question: "Question", barrier: "Something is in the way", already_done: "This may already have happened" }[body.kind];
    const { ingestDocument } = await import("./pipeline/ingest");
    const at = await now();
    const doc = await ingestDocument({
      text: `FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT\n\nPATIENT PORTAL MESSAGE\nFrom: ${who}\nSent: ${at}\nSubject: ${label}\n\n${text}`,
      patientId,
      type: "patient_message",
      title: `Portal message: ${label.toLowerCase()}`,
      author: who,
      organization: "Patient portal",
      occurredAt: at,
      documentedAt: at,
      sourceName: "Patient portal (demo data)",
      actor,
    });
    if (body.kind === "question")
      await appendEvent({
        patientId,
        type: "question.asked",
        actor,
        payload: {
          question: {
            id: stableId("question", doc.id, "patient"),
            question: text.slice(0, 500),
            wouldResolve: "Answering the patient's question (patient-reported, from the portal)",
            about: [body.taskId ?? doc.id],
            askedOf: "coordinator",
          },
        },
      });
    return { document: doc, nextStep: "The care team will review this message. Nothing changes in your record until they do." };
  });
}

/** A caregiver may write on the patient's behalf only within the scope the patient granted. */
function assertCaregiverScope(actor: Actor, patient: Patient) {
  if (actor.kind !== "caregiver") return;
  const cg = patient.caregivers.find((c) => c.name === actor.name);
  if (!cg?.scope.some((x) => /message|update|all/i.test(x))) throw new EngineError("forbidden", "This caregiver is not authorized to send updates.");
}
