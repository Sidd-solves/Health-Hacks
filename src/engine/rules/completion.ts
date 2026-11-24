/**
 * Completion rules (PURE). Evidence (classified by the model, gated by
 * matching.ts) -> TaskOutcome + plain explanation. The model never decides.
 *
 * - Documented completion evidence -> evidence_found (quiet-update policy);
 *   reaching `verified` ALWAYS needs a clinician review (a CareThread clinician
 *   review event, or a documented clinician review in a clinician-authored
 *   record when CONFIG allows it).
 * - Patient-reported evidence alone -> at most evidence_found, provenance
 *   patient_reported; never verified (R13).
 * - Partial evidence -> partial.
 * - Only "against" evidence -> stays open, with the reason recorded.
 * - Documented decisions (declined/deferred/replaced) are their own outcomes,
 *   never counted as done, and are not overridden by later evidence here.
 */
import type { Evidence, Task, TaskOutcome } from "@/shared/types";
import { CONFIG } from "../config";

export interface CompletionDecision {
  outcome: TaskOutcome;
  explanation: string;
  changed: boolean;
}

const DECIDED: TaskOutcome[] = ["declined", "deferred", "replaced", "verified"];

export function decideOutcome(task: Task, opts: { hasOutsideRecordMissing?: boolean } = {}): CompletionDecision {
  const current = task.outcome;
  if (DECIDED.includes(current) || (current === "undeterminable" && task.decision))
    return { outcome: current, explanation: "Outcome set by a documented decision or clinician review.", changed: false };

  const ev = task.evidence;
  const documentedCompletion = ev.filter((e) => e.supports === "completion" && e.provenance !== "patient_reported");
  const patientCompletion = ev.filter((e) => e.supports === "completion" && e.provenance === "patient_reported");
  const partial = ev.filter((e) => e.supports === "partial");
  const against = ev.filter((e) => e.supports === "against");

  let outcome: TaskOutcome = "open";
  let explanation: string;
  if (documentedCompletion.length) {
    outcome = CONFIG.quietUpdatePolicy.allowEvidenceFoundWithoutReview ? "evidence_found" : "awaiting_review";
    explanation = `Completion evidence found: ${documentedCompletion.map((e) => e.explanation).join(" ")} Needs clinician verification.`;
  } else if (partial.length) {
    outcome = "partial";
    explanation = `Partially completed: ${partial.map((e) => e.explanation).join(" ")}`;
  } else if (patientCompletion.length) {
    outcome = "evidence_found";
    explanation = "Patient reports this was done; no documentation from the performing site yet (patient-reported, not verified).";
  } else if (opts.hasOutsideRecordMissing) {
    outcome = "undeterminable";
    explanation = "The record needed to tell whether this was done is unavailable.";
  } else if (against.length) {
    outcome = "open";
    explanation = `Still open. Records reviewed did not satisfy it: ${against.map((e) => e.explanation).join(" ")}`;
  } else {
    outcome = "open";
    explanation = "No completion evidence in connected records.";
  }
  return { outcome, explanation, changed: outcome !== current };
}

/** Can this task be verified now? (used by the clinician review route) */
export function canVerify(task: Task): { ok: boolean; reason?: string } {
  const documented = task.evidence.some((e) => e.supports === "completion" && e.provenance !== "patient_reported");
  if (!documented) {
    const patientOnly = task.evidence.some((e) => e.supports === "completion");
    return {
      ok: false,
      reason: patientOnly
        ? "Only patient-reported evidence exists. Request the outside report, or record a clinician decision explaining why patient report is accepted."
        : "No documented completion evidence. Verifying requires cited evidence.",
    };
  }
  return { ok: true };
}

/** Evidence that cites a given document (used when that document is amended/withdrawn). */
export function evidenceFrom(task: Task, documentId: string): Evidence[] {
  return task.evidence.filter((e) => e.documentId === documentId);
}
