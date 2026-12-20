/**
 * Worklist rules (PURE). Each task gets every applicable category plus a
 * plain-words, inspectable reason. No invented severity score: ordering and
 * wording come from documented timing, workflow state and review needs only.
 */
import type { CaseState, Task, WorklistCategory, WorklistRow } from "@/shared/types";
import { CONFIG } from "../config";
import { recordedBy } from "../db/store";
import type { CaseExtras } from "../projector/project";
import { evaluateTiming, formatDate, isDueSoon } from "./timing";

export interface TaskExplanation {
  categories: WorklistCategory[];
  whyInList: string;
  barrier?: string;
}

const OUTCOME_WORDS: Record<Task["outcome"], string> = {
  open: "Still open",
  partial: "Partially completed",
  evidence_found: "Completion evidence found, awaiting clinician review",
  awaiting_review: "Awaiting clinical review",
  verified: "Completed and verified",
  deferred: "Deferred by a documented decision",
  declined: "Declined after a documented discussion",
  replaced: "Replaced by a different documented plan",
  undeterminable: "Unable to determine from available records",
};

function closed(t: Task, asOf: string): boolean {
  if (t.outcome === "deferred") return !(t.reviewAt && recordedBy(t.reviewAt, asOf));
  return t.outcome === "verified" || t.outcome === "declined" || t.outcome === "replaced";
}

/** Documents a task is about: its finding's report, evidence docs, barrier sources. */
export function taskDocumentIds(t: Task, state: CaseState): Set<string> {
  const ids = new Set<string>();
  const finding = t.recommendationOf ? state.findings.find((f) => f.id === t.recommendationOf) : undefined;
  finding?.citations.forEach((c) => ids.add(c.documentId));
  if (finding) {
    const r = state.results.find((x) => x.id === finding.resultId);
    if (r) ids.add(r.documentId);
  }
  t.evidence.forEach((e) => ids.add(e.documentId));
  for (const b of state.barriers) if (b.taskId === t.id) b.citations.forEach((c) => ids.add(c.documentId));
  if (t.orderId) state.orders.find((o) => o.id === t.orderId)?.citations.forEach((c) => ids.add(c.documentId));
  return ids;
}

export function explainTask(t: Task, state: CaseState, extras: CaseExtras, asOf: string): TaskExplanation {
  const cats = new Set<WorklistCategory>();
  const reasons: string[] = [];
  const isClosed = closed(t, asOf);

  if (isClosed) {
    cats.add("resolved");
    return { categories: [...cats], whyInList: `${OUTCOME_WORDS[t.outcome]}.` };
  }

  if (t.outcome === "deferred") reasons.push(`Deferred review date reached (${t.reviewAt?.slice(0, 10)})`);

  // Done, not yet verified: the deadline and the barriers are history. It is waiting on a clinician's
  // check, not overdue and not blocked (a coordinator must not chase a test that already happened).
  const proven = t.outcome === "evidence_found" || t.outcome === "awaiting_review";
  // Timing (documented windows only).
  const ev = evaluateTiming(t.due.timing, asOf);
  if (proven) {
    const proof = t.evidence.find((e) => e.supports === "completion");
    const on = proof ? state.documents.find((d) => d.id === proof.documentId)?.occurredAt : undefined;
    if (on) reasons.push(`Done ${formatDate(on)}${ev.windowEnd && on.slice(0, 10) > ev.windowEnd.slice(0, 10) ? ", after the window" : ""}`);
  } else if (ev.dueState === "overdue") {
    cats.add("overdue");
    reasons.push(`Overdue: window ended ${formatDate(ev.windowEnd!)}`);
  } else if (ev.dueState === "due") {
    cats.add("due_soon");
    reasons.push(`Due now: window ${formatDate(ev.windowStart!)} to ${formatDate(ev.windowEnd!)}`);
  } else if (isDueSoon(ev, asOf, CONFIG.dueSoonDays)) {
    cats.add("due_soon");
    reasons.push(`Window opens ${formatDate(ev.windowStart!)}`);
  } else if (ev.dueState === "needs_clarification") {
    cats.add("needs_review");
    reasons.push("Timing needs clarification (none documented, so no deadline was invented)");
  }

  // Completion state.
  if (t.outcome === "evidence_found" || t.outcome === "awaiting_review") {
    cats.add("evidence_to_verify");
    reasons.push("Completion evidence found; needs clinician verification");
  } else if (t.outcome === "partial") {
    reasons.push("Evidence supports only partial completion");
  } else if (t.outcome === "undeterminable") {
    cats.add("needs_review");
    reasons.push("Completion cannot be determined from available records");
  } else if (t.evidence.every((e) => e.supports === "against")) {
    reasons.push(
      t.evidence.length
        ? "No completion evidence (later records reviewed did not satisfy it)"
        : "No completion evidence in connected records",
    );
  }

  // Ownership.
  if (t.owner.state === "none" || t.owner.state === "suggested") {
    cats.add("unowned");
    reasons.push(t.owner.state === "suggested" ? `Owner not confirmed (suggested: ${t.owner.name ?? t.owner.team})` : "No owner");
  } else if (t.owner.transfer && !t.owner.transfer.acceptedBy) {
    const ageDays = (Date.parse(asOf) - Date.parse(t.owner.transfer.requestedAt)) / 86_400_000;
    if (ageDays >= CONFIG.transferStaleDays) {
      cats.add("transfer_pending");
      reasons.push(`Transfer to ${t.owner.transfer.to} not accepted after ${Math.floor(ageDays)} days`);
    } else reasons.push(`Transfer to ${t.owner.transfer.to} awaiting acceptance`);
  } else if (t.owner.state === "assigned") {
    reasons.push(`Assigned to ${t.owner.name ?? t.owner.team}, not yet acknowledged`);
  } else if (t.owner.state === "waiting_on_other_team") {
    reasons.push(`Waiting on ${t.owner.team ?? "another team"}`);
  }

  // Barriers.
  const openBarriers = state.barriers.filter((b) => b.taskId === t.id && b.status !== "addressed");
  let barrier: string | undefined;
  if (openBarriers.length && !proven) {
    cats.add("blocked");
    barrier = openBarriers.map((b) => b.kind.replace(/_/g, " ")).join(", ");
    reasons.push(`Blocked: ${barrier}${openBarriers.some((b) => b.provenance === "patient_reported") ? " (patient-reported)" : ""}`);
  }

  // Conflicts touching this task's documents.
  const docs = taskDocumentIds(t, state);
  if (state.conflicts.some((c) => c.status !== "resolved" && (docs.has(c.sideA.documentId) || docs.has(c.sideB.documentId)))) {
    cats.add("conflict");
    reasons.push("Records conflict");
  }

  // Review queue / open questions / low-confidence finding.
  const finding = t.recommendationOf ? state.findings.find((f) => f.id === t.recommendationOf) : undefined;
  const targets = new Set([t.id, ...(finding ? [finding.id] : [])]);
  if (
    extras.reviewQueue.some((r) => r.targetId && targets.has(r.targetId)) ||
    finding?.confidence.level === "low" ||
    state.questions.some((q) => !q.answer && q.about.some((id) => targets.has(id)))
  ) {
    cats.add("needs_review");
    if (!reasons.some((r) => r.startsWith("Timing needs"))) reasons.push("Needs human review");
  }

  // New, unreviewed result behind this task.
  if (finding) {
    const r = state.results.find((x) => x.id === finding.resultId);
    const at = r ? extras.resultRecordedAt[r.id] : undefined;
    if (r && !r.reviewedBy && at && (Date.parse(asOf) - Date.parse(at)) / 86_400_000 <= CONFIG.newResultDays) {
      cats.add("new_result");
      reasons.push("New result not yet reviewed");
    }
  }

  return { categories: [...cats], whyInList: `${reasons.join("; ")}.`, barrier };
}

export function toWorklistRow(t: Task, state: CaseState, extras: CaseExtras): WorklistRow {
  const ex = explainTask(t, state, extras, state.asOf);
  const timeline = extras.taskTimeline[t.id];
  const row: WorklistRow = {
    taskId: t.id,
    patientId: state.patient.id,
    patientName: state.patient.name,
    title: t.title,
    outcome: t.outcome,
    due: t.due,
    owner: t.owner,
    lastChange: timeline?.lastChange ?? { text: "Task created", at: state.asOf },
    whyInList: ex.whyInList,
    categories: ex.categories,
  };
  if (ex.barrier) row.barrier = ex.barrier;
  return row;
}

/** Stable worklist ordering from documented timing and workflow only (no severity score). */
const RANK: WorklistCategory[] = [
  "overdue",
  "evidence_to_verify",
  "new_result",
  "conflict",
  "due_soon",
  "transfer_pending",
  "unowned",
  "blocked",
  "needs_review",
  "resolved",
];

export function sortRows(rows: WorklistRow[]): WorklistRow[] {
  const rank = (r: WorklistRow) => Math.min(...r.categories.map((c) => RANK.indexOf(c)), RANK.length);
  return [...rows].sort(
    (a, b) => rank(a) - rank(b) || b.lastChange.at.localeCompare(a.lastChange.at) || a.taskId.localeCompare(b.taskId),
  );
}

export interface WorklistFilters {
  owner?: string;
  category?: WorklistCategory;
  barrier?: string;
  status?: Task["outcome"];
  source?: string;
  caseType?: Task["kind"];
  /** Only rows whose last meaningful change is on/after this date. */
  changedSince?: string;
}

export function applyFilters(
  rows: { row: WorklistRow; task: Task; state: CaseState }[],
  f: WorklistFilters,
): WorklistRow[] {
  return rows
    .filter(({ row }) => !f.owner || (row.owner.name ?? "").toLowerCase().includes(f.owner.toLowerCase()) || row.owner.userId === f.owner)
    .filter(({ row }) => !f.category || row.categories.includes(f.category))
    .filter(({ row }) => !f.barrier || (row.barrier ?? "").includes(f.barrier.replace(/_/g, " ")))
    .filter(({ row }) => !f.status || row.outcome === f.status)
    .filter(({ task }) => !f.caseType || task.kind === f.caseType)
    .filter(({ row }) => !f.changedSince || row.lastChange.at >= f.changedSince)
    .filter(({ task, state }) => {
      if (!f.source) return true;
      const docs = taskDocumentIds(task, state);
      return state.documents.some((d) => docs.has(d.id) && d.source.name.toLowerCase().includes(f.source!.toLowerCase()));
    })
    .map(({ row }) => row);
}
