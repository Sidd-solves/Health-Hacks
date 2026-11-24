/**
 * CareThread shared contract.
 *
 * This file is the ONE agreement between the frontend (Sidd-solves) and the
 * engine (StinkyIndian1). The UI renders these shapes; the engine produces them.
 * Change it only through a pull request the other person approves.
 *
 * Core model: an append-only event log. Case state is computed by replaying
 * events up to a point in time, which gives time-travel, "what changed",
 * corrections and the audit trail.
 */

// ---------- Basics ----------

export type ID = string;
export type ISODate = string; // "2026-08-12" or full ISO timestamp

/** Who or what produced a fact. AI output is never shown as a human decision. */
export type Actor =
  | { kind: "ai"; step: AIStep; model: string }
  | { kind: "user"; userId: ID; role: Role }
  | { kind: "system"; rule: string }
  | { kind: "patient"; patientId: ID }
  | { kind: "external"; system: string };

export type Role = "clinician" | "coordinator" | "supervisor" | "patient" | "caregiver";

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
  | "prepare_action";

/** Points at the exact text an AI statement came from. Powers click-to-source. */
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

// ---------- Records ----------

export type DocumentType =
  | "visit_note" | "order" | "imaging_report" | "lab_report" | "consult_note"
  | "referral" | "appointment" | "discharge" | "patient_message"
  | "correspondence" | "outside_record" | "fhir_resource";

export type ProcessingStatus = "received" | "validating" | "needs_attention" | "extracting" | "ready" | "failed";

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
  issues: string[]; // e.g. "Page 2 unreadable", "Date missing"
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
  careTeam: { userId: ID; name: string; role: Role }[];
  caregivers: { name: string; scope: string[] }[];
}

// ---------- The case graph ----------

export type ConcernStatus = "suspected" | "investigating" | "established" | "previously_considered" | "not_pursued" | "unclear";

export interface Concern {
  id: ID;
  label: string; // "Evaluate for pulmonary nodule", never upgraded to a diagnosis
  status: ConcernStatus;
  provenance: Provenance;
  citations: Citation[];
  confidence: Confidence;
}

export interface Order {
  id: ID;
  label: string;
  reason?: string; // undefined = "Reason not documented"
  concernIds: ID[];
  orderedAt?: ISODate;
  state: "requested" | "scheduled" | "attended" | "performed" | "resulted" | "reviewed" | "canceled" | "replaced";
  citations: Citation[];
}

export interface Result {
  id: ID;
  orderId: ID | null;
  documentId: ID;
  summary: string;
  values?: { name: string; value: string; unit?: string; refRange?: string; collectedAt?: ISODate }[];
  clinicianInterpretation?: { text: string; author: string; citations: Citation[] };
  reviewedBy?: { userId: ID; at: ISODate };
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
  citations: Citation[];
}

export interface Recommendation {
  text: string; // original wording, always kept
  timing: Timing;
  conditions?: string[];
  citations: Citation[];
}

export type Timing =
  | { kind: "date"; date: ISODate; derivation: string }
  | { kind: "interval"; anchor: ISODate | null; months: number; derivation: string }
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
  title: string;
  recommendationOf?: ID; // Finding id
  concernIds: ID[];
  outcome: TaskOutcome;
  due: { state: DueState; timing: Timing; why: string };
  owner: Ownership;
  barrierIds: ID[];
  evidence: Evidence[];
  whyInList: string; // shown on worklist rows, inspectable priority
}

export interface Ownership {
  state: "none" | "suggested" | "assigned" | "acknowledged" | "waiting_on_other_team";
  userId?: ID;
  name?: string;
  team?: string;
  transfer?: { from: string; to: string; requestedBy: string; acceptedBy?: string; at: ISODate };
}

export interface Evidence {
  documentId: ID;
  citations: Citation[];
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
}

export interface ProposedAction {
  id: ID;
  taskId: ID;
  kind: "request_result" | "message_clinic" | "clarify_recommendation" | "assign" | "agenda_item"
    | "review_conflict" | "patient_explanation" | "doc_checklist" | "record_barrier" | "confirm_ownership";
  what: string;
  why: string;
  citations: Citation[];
  performer: string;
  needsApproval: boolean;
  draft?: string;
  /** Draft is not sent, sent is not delivered, delivered is not read. */
  state: "proposed" | "edited" | "approved" | "rejected" | "deferred" | "sent_simulated" | "delivered" | "acknowledged";
}

export interface ClarifyingQuestion {
  id: ID;
  question: string;
  wouldResolve: string;
  answer?: { text: string; by: Actor; at: ISODate };
}

// ---------- Event log ----------

export interface CaseEvent {
  id: ID;
  patientId: ID;
  at: ISODate;
  actor: Actor;
  type: string; // "document.received", "task.outcome_changed", "relationship.accepted", ...
  payload: unknown;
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
  from: ID;
  to: ID;
  kind: "investigates" | "result_of" | "recommended_by" | "depends_on" | "assigned_to"
    | "blocked_by" | "reviewed_in" | "completed_by" | "replaced_by";
  confidence: Confidence;
  status: "proposed" | "accepted" | "rejected";
}

/** Real record of an AI step running. The "agents working" animation reads these. */
export interface AIRun {
  id: ID;
  step: AIStep;
  trigger: string; // "document.received doc_12"
  startedAt: ISODate;
  finishedAt?: ISODate;
  inputDocumentIds: ID[];
  output: unknown;
  needsHumanReview: boolean;
}

/** One row on the dashboard worklist. */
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
  category: "new_result" | "due_soon" | "overdue" | "unowned" | "blocked" | "conflict" | "evidence_to_verify" | "resolved";
}
