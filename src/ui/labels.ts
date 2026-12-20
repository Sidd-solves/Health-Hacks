/**
 * Plain-word labels and the ONE color each meaning uses everywhere (matches globals.css tokens):
 * violet = concern · sky = test/order · teal = result · amber = unfinished follow-up
 * orange = barrier · emerald = verified/complete · rose = problems only · pink = patient voice
 */
import type { Barrier, DocumentType, DueState, Provenance, TaskOutcome, UncertaintySource, WorklistCategory } from "@/shared/types";

export type Tone = "violet" | "sky" | "teal" | "amber" | "orange" | "emerald" | "rose" | "pink" | "slate";

export const TONE_VAR: Record<Tone, string> = {
  violet: "var(--violet)",
  sky: "var(--sky)",
  teal: "var(--teal)",
  amber: "var(--amber)",
  orange: "var(--orange)",
  emerald: "var(--emerald)",
  rose: "var(--rose)",
  pink: "var(--pink)",
  slate: "var(--ink-3)",
};

export const OUTCOME: Record<TaskOutcome, { label: string; tone: Tone }> = {
  open: { label: "Still open", tone: "amber" },
  partial: { label: "Partly done", tone: "amber" },
  evidence_found: { label: "Completion evidence found", tone: "teal" },
  awaiting_review: { label: "Needs review", tone: "sky" },
  verified: { label: "Verified complete", tone: "emerald" },
  deferred: { label: "Deferred by clinician", tone: "slate" },
  declined: { label: "Declined (documented)", tone: "slate" },
  replaced: { label: "Replaced by a new plan", tone: "violet" },
  undeterminable: { label: "Can't tell from the records", tone: "orange" },
};

export const DUE: Record<DueState, { label: string; tone: Tone }> = {
  upcoming: { label: "Upcoming", tone: "sky" },
  due: { label: "Due now", tone: "amber" },
  overdue: { label: "Overdue", tone: "rose" },
  needs_clarification: { label: "Timing not documented", tone: "violet" },
  none: { label: "No deadline", tone: "slate" },
};

export const CATEGORY: Record<WorklistCategory, { label: string; tone: Tone }> = {
  overdue: { label: "Overdue", tone: "rose" },
  due_soon: { label: "Due soon", tone: "amber" },
  unowned: { label: "Owner not confirmed", tone: "violet" },
  blocked: { label: "Blocked", tone: "orange" },
  evidence_to_verify: { label: "Evidence to verify", tone: "teal" },
  needs_review: { label: "Needs review", tone: "sky" },
  new_result: { label: "New result", tone: "teal" },
  transfer_pending: { label: "Transfer pending", tone: "violet" },
  conflict: { label: "Records disagree", tone: "rose" },
  resolved: { label: "Resolved", tone: "emerald" },
};

export const TASK_KIND: Record<string, string> = {
  follow_up_recommendation: "Recommended follow-up",
  missing_result: "Waiting for a result",
  result_review: "Result needs review",
  clarification: "Needs clarification",
  barrier: "Barrier",
};

export const BARRIER: Record<Barrier["kind"], string> = {
  no_appointment: "No appointment available",
  referral_not_received: "Referral not received",
  missing_docs: "Missing documents",
  insurance: "Insurance",
  transportation: "Transportation",
  language: "Language",
  cant_contact_clinic: "Can't reach the clinic",
  patient_preference: "Patient preference",
  financial: "Cost",
  unclear_owner: "Unclear owner",
  outside_record_missing: "Outside record missing",
  prerequisite: "Waiting on a prerequisite",
};

export const DOC_TYPE: Record<DocumentType, { label: string; tone: Tone }> = {
  visit_note: { label: "Visit note", tone: "violet" },
  consult_note: { label: "Consult note", tone: "violet" },
  discharge: { label: "Discharge", tone: "violet" },
  order: { label: "Order", tone: "sky" },
  referral: { label: "Referral", tone: "sky" },
  imaging_report: { label: "Imaging report", tone: "teal" },
  lab_report: { label: "Lab report", tone: "teal" },
  outside_record: { label: "Outside record", tone: "teal" },
  appointment: { label: "Appointment", tone: "sky" },
  patient_message: { label: "Patient message", tone: "pink" },
  correspondence: { label: "Correspondence", tone: "slate" },
  fhir_resource: { label: "FHIR (sandbox)", tone: "slate" },
};

export const PROVENANCE: Record<Provenance, { label: string; tone: Tone }> = {
  documented_fact: { label: "In the record", tone: "sky" },
  clinician_opinion: { label: "Clinician's words", tone: "violet" },
  patient_reported: { label: "Patient reported", tone: "pink" },
  ai_interpretation: { label: "AI reading", tone: "teal" },
};

export const EVIDENCE: Record<"completion" | "partial" | "against", { label: string; tone: Tone }> = {
  completion: { label: "Shows completion", tone: "emerald" },
  partial: { label: "Partial", tone: "amber" },
  against: { label: "Does not complete it", tone: "slate" },
};

export const UNCERTAINTY: Record<UncertaintySource, string> = {
  poor_readability: "Hard to read",
  missing_source_info: "Source details missing",
  ambiguous_language: "Ambiguous wording",
  conflicting_records: "Records disagree",
  uncertain_match: "Match not certain",
  unclear_timing: "Timing unclear",
  incomplete_extraction: "Partly extracted",
  model_uncertain: "AI unsure",
};

export const STEP_LABEL: Record<string, string> = {
  validate_input: "Checking the document",
  extract_concerns: "Reading concerns and orders",
  check_completeness: "Checking completeness",
  assess_uncertainty: "Weighing uncertainty",
  contextualize_result: "Linking the result",
  find_incidental: "Finding follow-ups in the report",
  propose_owner: "Suggesting an owner",
  review_completion: "Checking for completion evidence",
  propose_escalation: "Drafting an escalation",
  find_barriers: "Looking for barriers",
  prepare_action: "Drafting an action",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mar 9, 2026". Dates are shown as recorded; a missing date says so. */
export function fmtDate(iso?: string | null, withYear = true): string {
  if (!iso) return "Date not documented";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return withYear ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${d}`;
}

export function relDays(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);
}

export function initials(name: string): string {
  const parts = name.replace(/^Dr\.?\s+/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.at(-1)?.[0] ?? "")).toUpperCase();
}

/** A stable hue per patient so the same person keeps the same avatar color everywhere. */
export function hueFor(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** Plain display of an engine timing sentence: ISO dates become "Apr 2, 2026", a repeated window is said once. */
export function plainWhy(text: string): string {
  let t = text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (iso) => fmtDate(iso));
  t = t.replace(/\s*Inside the window \(([^)]*)\)\./, (m, range) => (t.includes(range.split(" to ")[0]) ? " Inside the window now." : m));
  return t.replace(/^Service requested:\s*/i, "");
}

/**
 * An AI explanation in plain words: a sentence that talks in the engine's own labels
 * ("marked satisfies rather than clinician_reviewed_complete") is replaced by what it means.
 */
export function plainExplanation(text: string | undefined): string {
  if (!text) return "";
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const internal = /\b[a-z]+(?:_[a-z]+)+\b|\b(?:marked|relation(?: is)?|classified as)\s+(?:satisfies|partial|against|completion)\b/;
  const kept = parts.filter((p) => !internal.test(p));
  const dropped = kept.length < parts.length;
  let out = kept.join("").trim();
  if (dropped && /satisf|clinician_review|review/i.test(text) && !/clinician still needs/i.test(out)) out = `${out} A clinician still needs to review it.`.trim();
  return out || "See the record's own words below.";
}

/**
 * A next step written with a date ("Retry the portal on 09/10") whose date has already passed.
 * Returns the passed date so the UI can say so instead of showing a stale instruction as current.
 */
export function passedDate(text: string | undefined, now: string): string | null {
  if (!text) return null;
  const m = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (!m) return null;
  const n = new Date(now);
  const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : n.getUTCFullYear();
  const d = Date.UTC(y, Number(m[1]) - 1, Number(m[2]));
  if (Number.isNaN(d) || Number(m[1]) > 12 || Number(m[2]) > 31) return null;
  return d < n.getTime() - 86_400_000 ? new Date(d).toISOString() : null;
}

/** The next step as it should read today: a passed date becomes "planned for X, not done". */
export function currentStep(text: string, now: string): string {
  const p = passedDate(text, now);
  const t = tidyStep(text);
  return p ? `Date passed (${fmtDate(p, false)}). Confirm it happened or set a new date: ${t}` : t;
}

/** The worklist's barrier field joins raw kinds ("no appointment, cant contact clinic"): show each in plain words. */
export function barrierWords(raw: string): string {
  return raw
    .split(/,\s*/)
    .map((k) => BARRIER[k.trim().replace(/\s+/g, "_") as Barrier["kind"]] ?? k)
    .join(" · ");
}

/** Light clean-up of model-written step text: a word typed twice in a row ("new new-patient"). */
export function tidyStep(text: string): string {
  return text.replace(/\b(\w+) (?=\1\b)/gi, "");
}
