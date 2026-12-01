/**
 * CareThread shared contract.
 *
 * This file is the ONE agreement between the frontend (Sidd-solves) and the
 * engine (StinkyIndian1). The UI renders these shapes; the engine produces them.
 * Change it only through a pull request the other person approves.
 *
 * Core model: an append-only event log. Case state is computed by replaying
 * events CareThread had recorded up to a point in time (recordedAt), which
 * gives time-travel, "what changed", corrections and the audit trail.
 */

// ---------- Basics ----------

export type ID = string;
export type ISODate = string; // "2026-08-12" or full ISO timestamp

export type Role = "clinician" | "coordinator" | "supervisor" | "patient" | "caregiver";

/** Who or what produced a fact. AI output is never shown as a human decision. */
export type Actor =
  | { kind: "ai"; step: AIStep; model: string; runId: ID }
  | { kind: "user"; userId: ID; name: string; role: Role }
  | { kind: "system"; rule: string }
  | { kind: "patient"; patientId: ID }
  | { kind: "caregiver"; name: string; patientId: ID }
  | { kind: "external"; system: string };

/** The named AI responsibilities (spec §25). Each run is inspectable. */
export type AIStep =
  | "validate_input"
  | "extract_concerns"
  | "check_completeness"
  | "assess_uncertainty"
  | "contextualize_result"
  | "find_incidental"
  | "propose_owner"
  | "review_completion"
  | "propose_escalation"
  | "find_barriers"
  | "prepare_action"
  | "judge_concern_status";

/** Points at the exact text a statement came from. Powers click-to-source. */
export interface Citation {
  documentId: ID;
  start: number; // character offset in Document.text
  end: number;
  quote: string;
}

/** An extraction or matching indicator. Never a diagnosis probability. */
export interface Confidence {
  level: "high" | "medium" | "low";
  sources: UncertaintySource[];
  wouldResolve?: string; // what info would remove the uncertainty
}

export type UncertaintySource =
  | "poor_readability"
  | "missing_source_info"
  | "ambiguous_language"
  | "conflicting_records"
  | "uncertain_match"
  | "unclear_timing"
  | "incomplete_extraction"
  | "model_uncertain";

/** How a statement should be labeled in the UI. */
export type Provenance = "documented_fact" | "clinician_opinion" | "patient_reported" | "ai_interpretation";

/** A recorded human (or documented) decision, kept separate from AI suggestions. */
export interface Decision {
  by: Actor;
  at: ISODate;
  note?: string;
  citations: Citation[];
}

// ---------- Records ----------

export type DocumentType =
  | "visit_note" | "order" | "imaging_report" | "lab_report" | "consult_note"
  | "referral" | "appointment" | "discharge" | "patient_message"
  | "correspondence" | "outside_record" | "fhir_resource";

export type ProcessingStatus =
  | "received"
  | "validating"
  | "awaiting_confirmation" // a person checks patient, type, dates, source before it joins the case
  | "needs_attention"
  | "extracting"
  | "ready"
  | "failed";

export interface DocumentIssue {
  kind: "unreadable" | "incomplete" | "patient_match_uncertain" | "date_missing" | "author_missing"
    | "source_missing" | "duplicate_suspected" | "embedded_instructions_ignored" | "other";
  message: string; // plain words, shown in the UI
  field?: keyof Document | string;
  page?: number;
}

export interface Document {
  id: ID;
  patientId: ID | null; // null = patient match uncertain
  type: DocumentType;
  title: string;
  author?: string;
  organization?: string;
  source: DataSource;
  text: string;
  /** The four different dates (spec §5). Missing ones stay undefined, never guessed. */
  occurredAt?: ISODate;
  documentedAt?: ISODate;
  availableAt?: ISODate;
  receivedAt: ISODate;
  status: ProcessingStatus;
  issues: DocumentIssue[];
  confirmedBy?: Decision;
  amends?: ID; // this document corrects another
  fictional: true; // hackathon: every record is synthetic
}

export interface DataSource {
  name: string;
  status: "connected_verified" | "sandbox" | "demo_data" | "read_only" | "awaiting_auth" | "unavailable";
  lastRefreshedAt?: ISODate;
}

export interface Patient {
  id: ID;
  name: string;
  dob: ISODate;
  careTeam: { userId: ID; name: string; role: Role; team?: string }[];
  caregivers: { name: string; scope: string[] }[];
}

// ---------- The case graph ----------

export type ConcernStatus = "suspected" | "investigating" | "established" | "previously_considered" | "not_pursued" | "unclear";

export interface ConcernStep {
  documentId: ID;
  at: ISODate; // when the document says it happened
  status: ConcernStatus;
  citation: Citation; // the words that set this status
  reason: string; // plain-words rule that decided it
  by: "rules" | "ai"; // rulebook decided, or the AI judge on a borderline case
}

export interface Concern {
  id: ID;
  label: string; // "Evaluate for pulmonary nodule", never upgraded to a diagnosis
  status: ConcernStatus;
  provenance: Provenance;
  citations: Citation[];
  confidence: Confidence;
  /** Why the current status (optional; added 2026-11-30). */
  statusReason?: { text: string; by: "rules" | "ai" };
  /** How the question moved, one step per record that spoke to it (optional; added 2026-11-30). */
  history?: ConcernStep[];
}

export interface Order {
  id: ID;
  kind?: "test" | "imaging" | "referral" | "consult";
  label: string;
  reason?: string; // undefined = "Reason not documented"
  concernIds: ID[];
  orderedAt?: ISODate;
  state: "requested" | "scheduled" | "attended" | "performed" | "resulted" | "reviewed" | "canceled" | "replaced";
  replacedBy?: ID;
  citations: Citation[];
}

/** Needed for the false-completion catch: what an appointment was for, and whether it happened. */
export interface Appointment {
  id: ID;
  documentId: ID;
  scheduledFor?: ISODate;
  status: "scheduled" | "attended" | "canceled" | "rescheduled" | "no_show" | "unknown";
  purpose?: string; // undefined = "Purpose not documented"
  department?: string;
  relatedOrderIds: ID[];
  citations: Citation[];
  confidence: Confidence;
}

export interface Result {
  id: ID;
  orderId: ID | null;
  orderMatch?: Confidence; // how sure the engine is about orderId
  documentId: ID;
  summary: string;
  summaryCitations: Citation[];
  values?: { name: string; value: string; unit?: string; refRange?: string; collectedAt?: ISODate; citation: Citation }[];
  clinicianInterpretation?: { text: string; author: string; citations: Citation[] };
  reviewedBy?: Decision; // reading a result is NOT closing its follow-up
}

export interface Finding {
  id: ID;
  resultId: ID;
  description: string;
  location?: string;
  incidental: boolean;
  previouslyDocumented?: boolean;
  recommendation?: Recommendation;
  noFollowUpNeeded?: boolean; // report explicitly says none, so no task is created
  alreadyAddressedBy?: Evidence;
  citations: Citation[];
  confidence: Confidence;
}

export interface Recommendation {
  text: string; // original wording, always kept
  timing: Timing;
  conditions?: string[];
  citations: Citation[];
}

export interface Duration {
  value: number;
  unit: "days" | "weeks" | "months" | "years";
}

export type Timing =
  | { kind: "date"; date: ISODate; derivation: string }
  /** "6-12 weeks after the CT". anchor null = starting date unclear, ask for clarification. */
  | { kind: "interval"; anchor: ISODate | null; anchorDescription?: string; min: Duration; max?: Duration; derivation: string }
  | { kind: "range"; from: ISODate; to: ISODate; derivation: string }
  | { kind: "conditional"; condition: string }
  | { kind: "unspecified" };

// ---------- Work ----------

export type TaskOutcome =
  | "open" | "partial" | "evidence_found" | "awaiting_review" | "verified"
  | "deferred" | "declined" | "replaced" | "undeterminable";

export type DueState = "upcoming" | "due" | "overdue" | "needs_clarification" | "none";

export interface Task {
  id: ID;
  patientId: ID;
  kind: "follow_up_recommendation" | "missing_result" | "result_review" | "clarification" | "barrier";
  title: string;
  recommendationOf?: ID; // Finding id
  orderId?: ID; // for missing_result / result_review
  concernIds: ID[];
  outcome: TaskOutcome;
  due: { state: DueState; timing: Timing; why: string };
  owner: Ownership;
  barrierIds: ID[];
  evidence: Evidence[];
  decision?: Decision; // deferred / declined / replaced by a documented decision
  reviewAt?: ISODate; // a deferred task reappears here
  whyInList: string; // inspectable priority reason
}

export interface Ownership {
  state: "none" | "suggested" | "assigned" | "acknowledged" | "waiting_on_other_team";
  userId?: ID;
  name?: string;
  team?: string;
  suggestedBy?: Actor;
  transfer?: { from: string; to: string; requestedBy: string; requestedAt: ISODate; acceptedBy?: string; acceptedAt?: ISODate };
}

export interface Evidence {
  documentId: ID;
  citations: Citation[];
  provenance: Provenance; // patient-reported "done elsewhere" stays patient_reported
  supports: "completion" | "partial" | "against"; // "against" = e.g. unrelated appointment
  explanation: string; // "Appointment was for knee pain, not the chest CT"
}

export interface Barrier {
  id: ID;
  taskId: ID;
  kind: "no_appointment" | "referral_not_received" | "missing_docs" | "insurance" | "transportation"
    | "language" | "cant_contact_clinic" | "patient_preference" | "financial" | "unclear_owner"
    | "outside_record_missing" | "prerequisite";
  status: "open" | "investigating" | "addressed";
  provenance: Provenance; // must have a source or be an open question
  citations: Citation[];
  ownerName?: string;
  nextAction?: string;
}

export interface Conflict {
  id: ID;
  description: string;
  sideA: { documentId: ID; citation: Citation; date?: ISODate };
  sideB: { documentId: ID; citation: Citation; date?: ISODate };
  status: "unresolved" | "resolved" | "evidence_requested";
  resolution?: Decision;
}

export interface ProposedAction {
  id: ID;
  taskId?: ID;
  targetId?: ID; // conflict or question the action is about
  kind: "request_result" | "message_clinic" | "clarify_recommendation" | "assign" | "agenda_item"
    | "review_conflict" | "patient_explanation" | "doc_checklist" | "record_barrier" | "confirm_ownership";
  what: string;
  why: string;
  citations: Citation[];
  performer: string;
  needsApproval: boolean;
  draft?: string;
  proposedBy: Actor;
  decidedBy?: Decision;
  /** Draft is not sent, sent is not delivered, delivered is not read. */
  state: "proposed" | "edited" | "approved" | "rejected" | "deferred" | "sent" | "delivered" | "acknowledged";
  delivery?: { system: string; at: ISODate; simulated: boolean };
  /**
   * A patient explanation written before its follow-up changed (proof arrived, a clinician decided,
   * it was reopened, its timing or a cited report changed): why it no longer matches the case.
   * It cannot be approved, and the patient view never shows it as current.
   */
  outdated?: string;
}

export type ActionDecision =
  | { decision: "approve" }
  | { decision: "reject"; note?: string }
  | { decision: "defer"; until: ISODate; note?: string }
  | { decision: "edit"; draft: string };

export interface ClarifyingQuestion {
  id: ID;
  question: string;
  wouldResolve: string;
  about: ID[];
  askedOf?: Role;
  answer?: { text: string; by: Actor; at: ISODate; provenance: Provenance };
}

// ---------- Event log ----------

export type CaseEventType =
  | "document.received" | "document.confirmed" | "document.amended" | "document.failed"
  | "extraction.completed" | "extraction.corrected" | "review.resolved"
  | "concern.added" | "concern.updated"
  | "result.linked" | "result.reviewed"
  | "finding.added"
  | "task.created" | "task.outcome_changed" | "task.deadline_changed" | "task.reopened"
  | "owner.suggested" | "owner.assigned" | "owner.acknowledged" | "owner.transfer_requested" | "owner.transfer_accepted"
  | "barrier.recorded" | "barrier.updated"
  | "edge.proposed" | "edge.accepted" | "edge.rejected"
  | "conflict.detected" | "conflict.resolved"
  | "action.proposed" | "action.decided" | "action.delivered" | "action.acknowledged"
  | "question.asked" | "question.answered"
  | "clinical.decision_recorded"
  | "demo.clock_advanced" | "demo.reset";

export interface CaseEvent {
  id: ID;
  patientId: ID;
  type: CaseEventType;
  recordedAt: ISODate; // when CareThread learned it. asOf filters on this.
  effectiveAt?: ISODate; // when it happened clinically
  actor: Actor;
  payload: Record<string, unknown>;
  meaningful?: boolean; // shown in "What changed?"
  supersedes?: ID; // corrections point at what they replace, nothing is deleted
}

/** What GET /api/cases/:id?asOf=... returns. The whole workspace renders from this. */
export interface CaseState {
  patient: Patient;
  asOf: ISODate;
  summary: { text: string; provenance: Provenance; citations: Citation[] }[];
  documents: Document[];
  concerns: Concern[];
  orders: Order[];
  appointments: Appointment[];
  results: Result[];
  findings: Finding[];
  tasks: Task[];
  barriers: Barrier[];
  conflicts: Conflict[];
  actions: ProposedAction[];
  questions: ClarifyingQuestion[];
  edges: CaseEdge[];
  aiRuns: AIRun[];
}

export interface CaseEdge {
  id: ID;
  from: ID;
  to: ID;
  kind: "investigates" | "result_of" | "recommended_by" | "depends_on" | "assigned_to"
    | "blocked_by" | "reviewed_in" | "completed_by" | "replaced_by";
  citations: Citation[]; // answers "why is this connected?"
  confidence: Confidence;
  status: "proposed" | "accepted" | "rejected";
  decidedBy?: Decision;
}

/** Real record of an AI step running. The "agents working" animation reads these. */
export interface AIRun {
  id: ID;
  patientId: ID;
  step: AIStep;
  model: string; // honest model provenance
  trigger: string; // "document.received doc_12"
  status: "running" | "succeeded" | "failed";
  error?: string;
  startedAt: ISODate;
  finishedAt?: ISODate;
  inputDocumentIds: ID[];
  output: unknown;
  needsHumanReview: boolean;
}

export type WorklistCategory =
  | "new_result" | "due_soon" | "overdue" | "unowned" | "transfer_pending" | "blocked"
  | "conflict" | "evidence_to_verify" | "needs_review" | "resolved";

/** One row on the dashboard worklist. A task can be in several categories at once. */
export interface WorklistRow {
  taskId: ID;
  patientId: ID;
  patientName: string;
  title: string;
  outcome: TaskOutcome;
  due: Task["due"];
  owner: Ownership;
  barrier?: string;
  lastChange: { text: string; at: ISODate };
  whyInList: string;
  categories: WorklistCategory[];
}

/** What the patient/caregiver view gets. Filtered on the server: approved content only. */
export interface PatientView {
  patientId: ID;
  nextSteps: { taskId?: ID; title: string; why: string; timing?: string; appointment?: { at: ISODate; where: string }; instructions?: string }[];
  contact: { name: string; how: string };
  documentsNeeded: string[];
}
