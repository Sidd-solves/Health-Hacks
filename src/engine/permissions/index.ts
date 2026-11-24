/**
 * Server-side permissions (R17). Every write goes through assertAllowed()
 * before any engine call. The demo role switcher changes the actor; it never
 * bypasses this matrix.
 */
import type { Actor, ActionDecision, ProposedAction, Role } from "@/shared/types";
import { forbidden } from "../errors";

export type Action =
  | "read_case" // full clinical workspace
  | "read_worklist"
  | "read_patient_view"
  | "upload_document"
  | "confirm_document"
  | "review_result"
  | "verify_completion" // task review -> verified
  | "record_clinical_decision" // deferred / declined / replaced / undeterminable / reopen
  | "change_deadline"
  | "accept_edge"
  | "correct_extraction"
  | "resolve_conflict"
  | "assign_owner"
  | "acknowledge_owner"
  | "transfer_owner"
  | "accept_transfer"
  | "record_barrier"
  | "update_barrier"
  | "answer_question"
  | "propose_action"
  | "approve_clinical_action" // patient explanations, clarify recommendation, agenda items with clinical content
  | "approve_coordination_action" // logistics, requests, document checklists
  | "approve_escalation"
  | "report_patient_update" // patient: barrier, question, "may already have happened", outside document
  | "demo_control";

const ALL_STAFF: Role[] = ["clinician", "coordinator", "supervisor"];

export const MATRIX: Record<Action, Role[]> = {
  read_case: ALL_STAFF,
  read_worklist: ALL_STAFF,
  read_patient_view: ["clinician", "coordinator", "supervisor", "patient", "caregiver"],
  upload_document: ["clinician", "coordinator", "supervisor", "patient", "caregiver"],
  confirm_document: ["clinician", "coordinator"],
  review_result: ["clinician"],
  verify_completion: ["clinician"],
  record_clinical_decision: ["clinician"],
  change_deadline: ["clinician"],
  accept_edge: ["clinician"],
  correct_extraction: ["clinician"],
  resolve_conflict: ["clinician"],
  assign_owner: ["clinician", "coordinator", "supervisor"],
  acknowledge_owner: ["clinician", "coordinator", "supervisor"],
  transfer_owner: ["clinician", "coordinator", "supervisor"],
  accept_transfer: ["clinician", "coordinator", "supervisor"],
  record_barrier: ["clinician", "coordinator", "supervisor", "patient", "caregiver"],
  update_barrier: ["clinician", "coordinator", "supervisor"],
  answer_question: ["clinician", "coordinator", "supervisor", "patient", "caregiver"],
  propose_action: ALL_STAFF,
  approve_clinical_action: ["clinician"],
  approve_coordination_action: ["clinician", "coordinator", "supervisor"],
  approve_escalation: ["clinician", "supervisor"],
  report_patient_update: ["patient", "caregiver"],
  demo_control: ["clinician", "coordinator", "supervisor"],
};

const REASONS: Partial<Record<Action, string>> = {
  verify_completion: "Only a clinician can verify that clinical follow-up is complete.",
  record_clinical_decision: "Only a clinician can record a clinical decision.",
  change_deadline: "Only a clinician can change clinical timing.",
  review_result: "Only a clinician can acknowledge review of a result.",
  approve_clinical_action: "Only a clinician can approve clinical communication.",
  approve_escalation: "Escalations need a clinician or supervisor.",
  read_case: "Patients and caregivers can see only their approved patient view.",
};

export function roleOf(actor: Actor): Role | "system" {
  switch (actor.kind) {
    case "user":
      return actor.role;
    case "patient":
      return "patient";
    case "caregiver":
      return "caregiver";
    default:
      return "system";
  }
}

export function isAllowed(actor: Actor, action: Action): boolean {
  const role = roleOf(actor);
  if (role === "system") return false; // system actors never come through the API
  return MATRIX[action].includes(role);
}

export function assertAllowed(actor: Actor, action: Action, target?: { patientId?: string }) {
  if (!isAllowed(actor, action)) {
    throw forbidden(REASONS[action] ?? `A ${roleOf(actor)} is not allowed to ${action.replace(/_/g, " ")}.`);
  }
  // Patients/caregivers are scoped to their own record.
  if ((actor.kind === "patient" || actor.kind === "caregiver") && target?.patientId && actor.patientId !== target.patientId) {
    throw forbidden("You can only access your own record.");
  }
}

const CLINICAL_ACTION_KINDS: ProposedAction["kind"][] = ["patient_explanation", "clarify_recommendation", "review_conflict"];

/** Escalations are identified by WHO proposed them (the escalation rules/step), never by wording. */
export function isEscalation(action: ProposedAction): boolean {
  const p = action.proposedBy;
  return (p.kind === "system" && p.rule.startsWith("escalation.")) || (p.kind === "ai" && p.step === "propose_escalation");
}

/** Which permission an action decision needs, given the action's kind. */
export function permissionForDecision(action: ProposedAction, decision: ActionDecision): Action {
  if (decision.decision === "edit") return "propose_action";
  if (CLINICAL_ACTION_KINDS.includes(action.kind)) return "approve_clinical_action";
  if (action.kind === "agenda_item" || isEscalation(action)) return "approve_escalation";
  return "approve_coordination_action";
}
