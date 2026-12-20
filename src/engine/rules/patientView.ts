/**
 * Patient / caregiver view (PURE). Only approved, patient-safe content:
 * documented next steps with care-team-approved wording, timing, appointment,
 * contact and documents needed. NEVER unapproved AI text, never speculation,
 * never a newly surfaced finding before a clinician approves the wording.
 *
 * "Approved wording" = a ProposedAction of kind patient_explanation that a
 * clinician approved (state approved/sent/delivered/acknowledged). Without one,
 * the patient sees only neutral logistics ("Your care team will contact you").
 */
import type { CaseState, PatientView } from "@/shared/types";
import { formatDate, evaluateTiming } from "./timing";

const APPROVED = new Set(["approved", "sent", "delivered", "acknowledged"]);

export function buildPatientView(state: CaseState, opts: { caregiverScope?: string[] } = {}): PatientView {
  const coordinator = state.patient.careTeam.find((m) => m.role === "coordinator");
  const clinician = state.patient.careTeam.find((m) => m.role === "clinician");
  const contact = coordinator
    ? { name: `${coordinator.name} (care coordinator)`, how: "Message your care team through the patient portal" }
    : { name: clinician?.name ?? "Your care team", how: "Message your care team through the patient portal" };

  const nextSteps: PatientView["nextSteps"] = [];
  for (const t of state.tasks) {
    if (["verified", "declined", "replaced"].includes(t.outcome)) continue;
    // The most recent clinician-approved wording for this follow-up.
    const approved = [...state.actions]
      .reverse()
      .find((a) => a.taskId === t.id && a.kind === "patient_explanation" && APPROVED.has(a.state) && a.decidedBy?.by.kind === "user" && a.decidedBy.by.role === "clinician" && a.draft);
    if (!approved) continue; // nothing reaches the patient without clinician-approved wording
    // Approved wording the case has since moved past (proof arrived, a decision, a reopen) is never
    // shown as the current step: the patient sees only a neutral note until a new message is approved.
    const stale = Boolean(approved.outdated);
    const step: PatientView["nextSteps"][number] = stale
      ? { taskId: t.id, title: "An update from your care team", why: "Your care team has new information about this and is reviewing it. They will contact you; you don't need to do anything right now." }
      : { taskId: t.id, title: approved.what, why: approved.draft! };
    const ev = evaluateTiming(t.due.timing, state.asOf);
    // Once proof exists the old deadline is history, never shown as an upcoming date.
    if (!stale && t.outcome !== "evidence_found" && ev.windowStart && ev.windowEnd)
      step.timing = ev.windowStart === ev.windowEnd ? `Around ${formatDate(ev.windowEnd)}` : `Between ${formatDate(ev.windowStart)} and ${formatDate(ev.windowEnd)}`;
    const appt = state.appointments.find((a) => a.status === "scheduled" && a.relatedOrderIds.length && a.scheduledFor && t.orderId && a.relatedOrderIds.includes(t.orderId));
    if (appt?.scheduledFor) step.appointment = { at: appt.scheduledFor, where: appt.department ?? "See appointment details" };
    nextSteps.push(step);
  }

  const documentsNeeded = state.actions
    .filter((a) => a.kind === "doc_checklist" && APPROVED.has(a.state) && a.decidedBy?.by.kind === "user" && a.draft)
    .map((a) => a.draft!);

  const view: PatientView = { patientId: state.patient.id, nextSteps, contact, documentsNeeded };
  if (opts.caregiverScope) {
    // Caregivers see only what their authorization scope covers.
    if (!opts.caregiverScope.includes("next_steps")) view.nextSteps = [];
    if (!opts.caregiverScope.includes("documents")) view.documentsNeeded = [];
  }
  return view;
}
