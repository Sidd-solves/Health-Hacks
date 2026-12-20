/**
 * Runtime (zod) mirrors of every shape in src/shared/types.ts.
 *
 * The contract test (contract.test.ts) proves at compile time that each
 * schema's inferred type is exactly equal to its TypeScript counterpart, so if
 * types.ts changes, the build fails until these mirrors are updated.
 */
import { z } from "zod";

// ---------- Basics ----------

export const ID = z.string().min(1);
export const ISODate = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/,
    "Expected an ISO date (YYYY-MM-DD) or ISO timestamp",
  )
  .refine(isRealIso, "Not a real calendar date/time");

/** Real calendar date (no Feb 30 / month 13) and a valid time when present. */
function isRealIso(s: string): boolean {
  const [y, mo, d] = s.slice(0, 10).split("-").map(Number);
  if (y < 1000 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return false;
  if (s.length > 10) {
    const hh = Number(s.slice(11, 13));
    const mm = Number(s.slice(14, 16));
    if (hh > 23 || mm > 59 || Number.isNaN(Date.parse(s))) return false;
  }
  return true;
}

export const Role = z.enum(["clinician", "coordinator", "supervisor", "patient", "caregiver"]);

export const AIStep = z.enum([
  "validate_input",
  "extract_concerns",
  "check_completeness",
  "assess_uncertainty",
  "contextualize_result",
  "find_incidental",
  "propose_owner",
  "review_completion",
  "propose_escalation",
  "find_barriers",
  "prepare_action",
  "judge_concern_status",
]);

export const Actor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ai"), step: AIStep, model: z.string(), runId: ID }),
  z.object({ kind: z.literal("user"), userId: ID, name: z.string(), role: Role }),
  z.object({ kind: z.literal("system"), rule: z.string() }),
  z.object({ kind: z.literal("patient"), patientId: ID }),
  z.object({ kind: z.literal("caregiver"), name: z.string(), patientId: ID }),
  z.object({ kind: z.literal("external"), system: z.string() }),
]);

export const Citation = z.object({
  documentId: ID,
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  quote: z.string(),
});

export const UncertaintySource = z.enum([
  "poor_readability",
  "missing_source_info",
  "ambiguous_language",
  "conflicting_records",
  "uncertain_match",
  "unclear_timing",
  "incomplete_extraction",
  "model_uncertain",
]);

export const Confidence = z.object({
  level: z.enum(["high", "medium", "low"]),
  sources: z.array(UncertaintySource),
  wouldResolve: z.string().optional(),
});

export const Provenance = z.enum(["documented_fact", "clinician_opinion", "patient_reported", "ai_interpretation"]);

export const Decision = z.object({
  by: Actor,
  at: ISODate,
  note: z.string().optional(),
  citations: z.array(Citation),
});

// ---------- Records ----------

export const DocumentType = z.enum([
  "visit_note",
  "order",
  "imaging_report",
  "lab_report",
  "consult_note",
  "referral",
  "appointment",
  "discharge",
  "patient_message",
  "correspondence",
  "outside_record",
  "fhir_resource",
]);

export const ProcessingStatus = z.enum([
  "received",
  "validating",
  "awaiting_confirmation",
  "needs_attention",
  "extracting",
  "ready",
  "failed",
]);

export const DocumentIssue = z.object({
  kind: z.enum([
    "unreadable",
    "incomplete",
    "patient_match_uncertain",
    "date_missing",
    "author_missing",
    "source_missing",
    "duplicate_suspected",
    "embedded_instructions_ignored",
    "other",
  ]),
  message: z.string(),
  field: z.string().optional(),
  page: z.number().int().positive().optional(),
});

export const DataSource = z.object({
  name: z.string(),
  status: z.enum(["connected_verified", "sandbox", "demo_data", "read_only", "awaiting_auth", "unavailable"]),
  lastRefreshedAt: ISODate.optional(),
});

export const Document = z.object({
  id: ID,
  patientId: ID.nullable(),
  type: DocumentType,
  title: z.string(),
  author: z.string().optional(),
  organization: z.string().optional(),
  source: DataSource,
  text: z.string(),
  occurredAt: ISODate.optional(),
  documentedAt: ISODate.optional(),
  availableAt: ISODate.optional(),
  receivedAt: ISODate,
  status: ProcessingStatus,
  issues: z.array(DocumentIssue),
  confirmedBy: Decision.optional(),
  amends: ID.optional(),
  fictional: z.literal(true),
});

export const Patient = z.object({
  id: ID,
  name: z.string(),
  dob: ISODate,
  careTeam: z.array(z.object({ userId: ID, name: z.string(), role: Role, team: z.string().optional() })),
  caregivers: z.array(z.object({ name: z.string(), scope: z.array(z.string()) })),
});

// ---------- The case graph ----------

export const ConcernStatus = z.enum([
  "suspected",
  "investigating",
  "established",
  "previously_considered",
  "not_pursued",
  "unclear",
]);

export const ConcernStep = z.object({
  documentId: ID,
  at: z.string(),
  status: ConcernStatus,
  citation: Citation,
  reason: z.string(),
  by: z.enum(["rules", "ai"]),
});

export const Concern = z.object({
  id: ID,
  label: z.string(),
  status: ConcernStatus,
  provenance: Provenance,
  citations: z.array(Citation),
  confidence: Confidence,
  statusReason: z.object({ text: z.string(), by: z.enum(["rules", "ai"]) }).optional(),
  history: z.array(ConcernStep).optional(),
});

export const OrderState = z.enum([
  "requested",
  "scheduled",
  "attended",
  "performed",
  "resulted",
  "reviewed",
  "canceled",
  "replaced",
]);

export const Order = z.object({
  id: ID,
  kind: z.enum(["test", "imaging", "referral", "consult"]).optional(),
  label: z.string(),
  reason: z.string().optional(),
  concernIds: z.array(ID),
  orderedAt: ISODate.optional(),
  state: OrderState,
  replacedBy: ID.optional(),
  citations: z.array(Citation),
});

export const Appointment = z.object({
  id: ID,
  documentId: ID,
  scheduledFor: ISODate.optional(),
  status: z.enum(["scheduled", "attended", "canceled", "rescheduled", "no_show", "unknown"]),
  purpose: z.string().optional(),
  department: z.string().optional(),
  relatedOrderIds: z.array(ID),
  citations: z.array(Citation),
  confidence: Confidence,
});

export const ResultValue = z.object({
  name: z.string(),
  value: z.string(),
  unit: z.string().optional(),
  refRange: z.string().optional(),
  collectedAt: ISODate.optional(),
  citation: Citation,
});

export const Result = z.object({
  id: ID,
  orderId: ID.nullable(),
  orderMatch: Confidence.optional(),
  documentId: ID,
  summary: z.string(),
  summaryCitations: z.array(Citation),
  values: z.array(ResultValue).optional(),
  clinicianInterpretation: z
    .object({ text: z.string(), author: z.string(), citations: z.array(Citation) })
    .optional(),
  reviewedBy: Decision.optional(),
});

export const Duration = z.object({
  value: z.number().positive(),
  unit: z.enum(["days", "weeks", "months", "years"]),
});

export const Timing = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("date"), date: ISODate, derivation: z.string() }),
  z.object({
    kind: z.literal("interval"),
    anchor: ISODate.nullable(),
    anchorDescription: z.string().optional(),
    min: Duration,
    max: Duration.optional(),
    derivation: z.string(),
  }),
  z.object({ kind: z.literal("range"), from: ISODate, to: ISODate, derivation: z.string() }),
  z.object({ kind: z.literal("conditional"), condition: z.string() }),
  z.object({ kind: z.literal("unspecified") }),
]);

export const Recommendation = z.object({
  text: z.string(),
  timing: Timing,
  conditions: z.array(z.string()).optional(),
  citations: z.array(Citation),
});

export const Evidence = z.object({
  documentId: ID,
  citations: z.array(Citation),
  provenance: Provenance,
  supports: z.enum(["completion", "partial", "against"]),
  explanation: z.string(),
});

export const Finding = z.object({
  id: ID,
  resultId: ID,
  description: z.string(),
  location: z.string().optional(),
  incidental: z.boolean(),
  previouslyDocumented: z.boolean().optional(),
  recommendation: Recommendation.optional(),
  noFollowUpNeeded: z.boolean().optional(),
  alreadyAddressedBy: Evidence.optional(),
  citations: z.array(Citation),
  confidence: Confidence,
});

// ---------- Work ----------

export const TaskOutcome = z.enum([
  "open",
  "partial",
  "evidence_found",
  "awaiting_review",
  "verified",
  "deferred",
  "declined",
  "replaced",
  "undeterminable",
]);

export const DueState = z.enum(["upcoming", "due", "overdue", "needs_clarification", "none"]);

export const Ownership = z.object({
  state: z.enum(["none", "suggested", "assigned", "acknowledged", "waiting_on_other_team"]),
  userId: ID.optional(),
  name: z.string().optional(),
  team: z.string().optional(),
  suggestedBy: Actor.optional(),
  transfer: z
    .object({
      from: z.string(),
      to: z.string(),
      requestedBy: z.string(),
      requestedAt: ISODate,
      acceptedBy: z.string().optional(),
      acceptedAt: ISODate.optional(),
    })
    .optional(),
});

export const TaskKind = z.enum(["follow_up_recommendation", "missing_result", "result_review", "clarification", "barrier"]);

export const TaskDue = z.object({ state: DueState, timing: Timing, why: z.string() });

export const Task = z.object({
  id: ID,
  patientId: ID,
  kind: TaskKind,
  title: z.string(),
  recommendationOf: ID.optional(),
  orderId: ID.optional(),
  concernIds: z.array(ID),
  outcome: TaskOutcome,
  due: TaskDue,
  owner: Ownership,
  barrierIds: z.array(ID),
  evidence: z.array(Evidence),
  decision: Decision.optional(),
  reviewAt: ISODate.optional(),
  whyInList: z.string(),
});

export const BarrierKind = z.enum([
  "no_appointment",
  "referral_not_received",
  "missing_docs",
  "insurance",
  "transportation",
  "language",
  "cant_contact_clinic",
  "patient_preference",
  "financial",
  "unclear_owner",
  "outside_record_missing",
  "prerequisite",
]);

export const Barrier = z.object({
  id: ID,
  taskId: ID,
  kind: BarrierKind,
  status: z.enum(["open", "investigating", "addressed"]),
  provenance: Provenance,
  citations: z.array(Citation),
  ownerName: z.string().optional(),
  nextAction: z.string().optional(),
});

const ConflictSide = z.object({ documentId: ID, citation: Citation, date: ISODate.optional() });

export const Conflict = z.object({
  id: ID,
  description: z.string(),
  sideA: ConflictSide,
  sideB: ConflictSide,
  status: z.enum(["unresolved", "resolved", "evidence_requested"]),
  resolution: Decision.optional(),
});

export const ProposedActionKind = z.enum([
  "request_result",
  "message_clinic",
  "clarify_recommendation",
  "assign",
  "agenda_item",
  "review_conflict",
  "patient_explanation",
  "doc_checklist",
  "record_barrier",
  "confirm_ownership",
]);

export const ProposedActionState = z.enum([
  "proposed",
  "edited",
  "approved",
  "rejected",
  "deferred",
  "sent",
  "delivered",
  "acknowledged",
]);

export const ProposedAction = z.object({
  id: ID,
  taskId: ID.optional(),
  targetId: ID.optional(),
  kind: ProposedActionKind,
  what: z.string(),
  why: z.string(),
  citations: z.array(Citation),
  performer: z.string(),
  needsApproval: z.boolean(),
  draft: z.string().optional(),
  proposedBy: Actor,
  decidedBy: Decision.optional(),
  state: ProposedActionState,
  delivery: z.object({ system: z.string(), at: ISODate, simulated: z.boolean() }).optional(),
  outdated: z.string().optional(),
});

export const ActionDecision = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve") }),
  z.object({ decision: z.literal("reject"), note: z.string().optional() }),
  z.object({ decision: z.literal("defer"), until: ISODate, note: z.string().optional() }),
  z.object({ decision: z.literal("edit"), draft: z.string() }),
]);

export const ClarifyingQuestion = z.object({
  id: ID,
  question: z.string(),
  wouldResolve: z.string(),
  about: z.array(ID),
  askedOf: Role.optional(),
  answer: z.object({ text: z.string(), by: Actor, at: ISODate, provenance: Provenance }).optional(),
});

// ---------- Event log ----------

export const CaseEventType = z.enum([
  "document.received",
  "document.confirmed",
  "document.amended",
  "document.failed",
  "extraction.completed",
  "extraction.corrected",
  "review.resolved",
  "concern.added",
  "concern.updated",
  "result.linked",
  "result.reviewed",
  "finding.added",
  "task.created",
  "task.outcome_changed",
  "task.deadline_changed",
  "task.reopened",
  "owner.suggested",
  "owner.assigned",
  "owner.acknowledged",
  "owner.transfer_requested",
  "owner.transfer_accepted",
  "barrier.recorded",
  "barrier.updated",
  "edge.proposed",
  "edge.accepted",
  "edge.rejected",
  "conflict.detected",
  "conflict.resolved",
  "action.proposed",
  "action.decided",
  "action.delivered",
  "action.acknowledged",
  "question.asked",
  "question.answered",
  "clinical.decision_recorded",
  "demo.clock_advanced",
  "demo.reset",
]);

export const CaseEvent = z.object({
  id: ID,
  patientId: ID,
  type: CaseEventType,
  recordedAt: ISODate,
  effectiveAt: ISODate.optional(),
  actor: Actor,
  payload: z.record(z.string(), z.unknown()),
  meaningful: z.boolean().optional(),
  supersedes: ID.optional(),
});

export const CaseEdge = z.object({
  id: ID,
  from: ID,
  to: ID,
  kind: z.enum([
    "investigates",
    "result_of",
    "recommended_by",
    "depends_on",
    "assigned_to",
    "blocked_by",
    "reviewed_in",
    "completed_by",
    "replaced_by",
  ]),
  citations: z.array(Citation),
  confidence: Confidence,
  status: z.enum(["proposed", "accepted", "rejected"]),
  decidedBy: Decision.optional(),
});

export const AIRun = z.object({
  id: ID,
  patientId: ID,
  step: AIStep,
  model: z.string(),
  trigger: z.string(),
  status: z.enum(["running", "succeeded", "failed"]),
  error: z.string().optional(),
  startedAt: ISODate,
  finishedAt: ISODate.optional(),
  inputDocumentIds: z.array(ID),
  output: z.unknown(),
  needsHumanReview: z.boolean(),
});

export const SummaryLine = z.object({ text: z.string(), provenance: Provenance, citations: z.array(Citation) });

export const CaseState = z.object({
  patient: Patient,
  asOf: ISODate,
  summary: z.array(SummaryLine),
  documents: z.array(Document),
  concerns: z.array(Concern),
  orders: z.array(Order),
  appointments: z.array(Appointment),
  results: z.array(Result),
  findings: z.array(Finding),
  tasks: z.array(Task),
  barriers: z.array(Barrier),
  conflicts: z.array(Conflict),
  actions: z.array(ProposedAction),
  questions: z.array(ClarifyingQuestion),
  edges: z.array(CaseEdge),
  aiRuns: z.array(AIRun),
});

export const WorklistCategory = z.enum([
  "new_result",
  "due_soon",
  "overdue",
  "unowned",
  "transfer_pending",
  "blocked",
  "conflict",
  "evidence_to_verify",
  "needs_review",
  "resolved",
]);

export const WorklistRow = z.object({
  taskId: ID,
  patientId: ID,
  patientName: z.string(),
  title: z.string(),
  outcome: TaskOutcome,
  due: TaskDue,
  owner: Ownership,
  barrier: z.string().optional(),
  lastChange: z.object({ text: z.string(), at: ISODate }),
  whyInList: z.string(),
  categories: z.array(WorklistCategory),
});

export const PatientView = z.object({
  patientId: ID,
  nextSteps: z.array(
    z.object({
      taskId: ID.optional(),
      title: z.string(),
      why: z.string(),
      timing: z.string().optional(),
      appointment: z.object({ at: ISODate, where: z.string() }).optional(),
      instructions: z.string().optional(),
    }),
  ),
  contact: z.object({ name: z.string(), how: z.string() }),
  documentsNeeded: z.array(z.string()),
});

/** Every contract schema, keyed by its type name. The contract test walks this. */
export const ContractSchemas = {
  Actor,
  Citation,
  Confidence,
  Decision,
  DocumentIssue,
  DataSource,
  Document,
  Patient,
  Concern,
  Order,
  Appointment,
  Result,
  Finding,
  Recommendation,
  Duration,
  Timing,
  Task,
  Ownership,
  Evidence,
  Barrier,
  Conflict,
  ProposedAction,
  ActionDecision,
  ClarifyingQuestion,
  CaseEvent,
  CaseState,
  CaseEdge,
  AIRun,
  WorklistRow,
  PatientView,
} as const;



