/**
 * Context-aware escalation (PURE). Decides WHETHER and HOW to escalate; the
 * propose_escalation step only drafts text for the option chosen here.
 *
 * Ladder: agenda item at an upcoming relevant visit -> owner reminder ->
 * ownership clarification -> coordination team -> supervisor review.
 * Never escalates closed tasks; never stacks a new alert on an unacknowledged
 * one; escalates the BLOCKER (not the task) when a known barrier exists;
 * deferred tasks resurface at reviewAt.
 */
import type { CaseState, ProposedAction, Task } from "@/shared/types";
import { CONFIG } from "../config";
import { recordedBy } from "../db/store";
import type { CaseExtras } from "../projector/project";
import { evaluateTiming } from "./timing";

export type EscalationOption =
  | "none"
  | "agenda_item"
  | "owner_reminder"
  | "ownership_clarification"
  | "coordination_team"
  | "supervisor_review";

export interface EscalationDecision {
  option: EscalationOption;
  why: string;
  needsApproval: boolean;
  actionKind?: ProposedAction["kind"];
  performer?: string;
  /** Plain facts the draft may use (each already cited in the case). */
  facts: string[];
}

const NONE = (why: string): EscalationDecision => ({ option: "none", why, needsApproval: false, facts: [] });

export function decideEscalation(task: Task, state: CaseState, extras: CaseExtras, asOf: string): EscalationDecision {
  if (["verified", "declined", "replaced"].includes(task.outcome)) return NONE("Task is closed; closed tasks never escalate.");
  if (task.outcome === "deferred" && !(task.reviewAt && recordedBy(task.reviewAt, asOf)))
    return NONE(`Deferred until ${task.reviewAt?.slice(0, 10) ?? "a documented review"}.`);
  if (task.outcome === "evidence_found" || task.outcome === "awaiting_review")
    return NONE("Completion evidence is awaiting clinician verification; no reminder needed.");

  const ev = evaluateTiming(task.due.timing, asOf);
  if (ev.dueState !== "overdue" && task.outcome !== "deferred") return NONE(`Not overdue (${ev.dueState}).`);

  // Never stack alerts: an unacknowledged notification within the ack window blocks a new one.
  const pending = extras.notifications.filter((n) => n.taskId === task.id && !n.acknowledged);
  const recentPending = pending.filter((n) => (Date.parse(asOf) - Date.parse(n.at)) / 86_400_000 < CONFIG.escalationAckDays);
  if (recentPending.length) return NONE("An earlier notification is still within its acknowledgment window; not repeating it.");

  // A person rejected or deferred an escalation for this task: respect it (no daily re-proposal).
  for (const a of state.actions.filter((x) => x.taskId === task.id)) {
    const rejectedAt = extras.rejectedActions[a.id];
    if (rejectedAt && (Date.parse(asOf) - Date.parse(rejectedAt)) / 86_400_000 < CONFIG.escalationCooldownDays)
      return NONE(`An escalation was rejected on ${rejectedAt.slice(0, 10)}; waiting ${CONFIG.escalationCooldownDays} days before proposing again.`);
    const until = extras.deferredActions[a.id];
    if (until && !recordedBy(until, asOf)) return NONE(`An escalation was deferred until ${until.slice(0, 10)}.`);
  }

  // Existing open proposals for this task: do not propose a duplicate.
  if (state.actions.some((a) => a.taskId === task.id && ["proposed", "edited", "approved"].includes(a.state)))
    return NONE("An action for this task is already proposed or approved.");

  const facts = [`${task.title}`, `Timing: ${ev.derivation}`];

  // Blocked by a known barrier -> escalate the blocker, not the task.
  const barrier = state.barriers.find((b) => b.taskId === task.id && b.status !== "addressed");
  if (barrier) {
    return {
      option: "coordination_team",
      why: `Blocked by a ${barrier.kind.replace(/_/g, " ")} barrier; resolving the blocker is the useful next step, not another reminder.`,
      needsApproval: true,
      actionKind: "record_barrier",
      performer: "Care Coordination",
      facts: [...facts, `Barrier: ${barrier.kind.replace(/_/g, " ")} (${barrier.provenance === "patient_reported" ? "patient-reported" : "documented"})`],
    };
  }

  // Upcoming relevant appointment -> add an agenda item instead of a new message.
  const upcoming = state.appointments.find(
    (a) =>
      a.status === "scheduled" &&
      a.scheduledFor &&
      Date.parse(a.scheduledFor) >= Date.parse(asOf) &&
      (Date.parse(a.scheduledFor) - Date.parse(asOf)) / 86_400_000 <= CONFIG.agendaItemWindowDays,
  );
  if (upcoming) {
    return {
      option: "agenda_item",
      why: `The patient has a visit on ${upcoming.scheduledFor!.slice(0, 10)}; adding it to that agenda reaches the clinician without a new alert.`,
      needsApproval: true,
      actionKind: "agenda_item",
      performer: task.owner.name ?? "Treating clinician",
      facts: [...facts, `Upcoming visit: ${upcoming.scheduledFor!.slice(0, 10)}${upcoming.department ? ` (${upcoming.department})` : ""}`],
    };
  }

  // No accepted owner -> clarify ownership.
  if (task.owner.state === "none" || task.owner.state === "suggested" || (task.owner.transfer && !task.owner.transfer.acceptedBy)) {
    return {
      option: "ownership_clarification",
      why: "No one has accepted responsibility; a reminder would go nowhere.",
      needsApproval: true,
      actionKind: "confirm_ownership",
      performer: task.owner.name ?? "Care Coordination",
      facts: [...facts, `Owner: ${task.owner.state}${task.owner.name ? ` (${task.owner.name})` : ""}`],
    };
  }

  // Ignored earlier notification(s) -> step up the ladder.
  const ignored = pending.length;
  if (ignored >= 2) {
    return {
      option: "supervisor_review",
      why: `${ignored} earlier notifications were not acknowledged.`,
      needsApproval: true,
      actionKind: "assign",
      performer: state.patient.careTeam.find((m) => m.role === "supervisor")?.name ?? "Clinical supervisor",
      facts: [...facts, `${ignored} unacknowledged notifications`],
    };
  }
  if (ignored === 1) {
    return {
      option: "coordination_team",
      why: "An earlier reminder to the owner was not acknowledged.",
      needsApproval: true,
      actionKind: "message_clinic",
      performer: "Care Coordination",
      facts,
    };
  }
  return {
    option: "owner_reminder",
    why: `Overdue and owned by ${task.owner.name ?? "the assigned owner"}; first reminder.`,
    needsApproval: false,
    actionKind: "assign",
    performer: task.owner.name ?? "Owner",
    facts,
  };
}
