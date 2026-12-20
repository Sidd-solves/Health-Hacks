/**
 * Payload schema for every CaseEventType. appendEvent() validates against these,
 * so a malformed event can never enter the log.
 */
import { z } from "zod";
import * as S from "../schemas/contract";
import type { CaseEventType } from "@/shared/types";

/** Partial entity patches used by `*.updated` / correction events. */
const Patch = z.record(z.string(), z.unknown());

/** A classification produced by review_completion for one task + one document. */
export const EvidenceClassification = z.object({ taskId: S.ID, evidence: S.Evidence });
export type EvidenceClassification = z.infer<typeof EvidenceClassification>;

/** Suggested (never documented) reason for an order, kept apart from facts (spec §8). */
export const SuggestedReason = z.object({
  orderId: S.ID,
  text: z.string(),
  provenance: z.literal("ai_interpretation"),
  confidence: S.Confidence,
});

/** An apparent inconsistency surfaced by contextualize_result (spec §9). */
export const Inconsistency = z.object({
  description: z.string(),
  citations: z.array(S.Citation).min(2),
});

/** The batch of verified facts a single AI step produced. */
export const Facts = z.object({
  concerns: z.array(S.Concern).optional(),
  orders: z.array(S.Order).optional(),
  appointments: z.array(S.Appointment).optional(),
  results: z.array(S.Result).optional(),
  findings: z.array(S.Finding).optional(),
  barriers: z.array(S.Barrier).optional(),
  edges: z.array(S.CaseEdge).optional(),
  questions: z.array(S.ClarifyingQuestion).optional(),
  conflicts: z.array(S.Conflict).optional(),
  evidence: z.array(EvidenceClassification).optional(),
  suggestedReasons: z.array(SuggestedReason).optional(),
  inconsistencies: z.array(Inconsistency).optional(),
});
export type Facts = z.infer<typeof Facts>;

export const ReviewQueueItem = z.object({
  targetId: S.ID.optional(),
  documentId: S.ID.optional(),
  reason: z.string(),
  sources: z.array(S.UncertaintySource),
});
export type ReviewQueueItem = z.infer<typeof ReviewQueueItem>;

export const PAYLOADS = {
  "document.received": z.object({ document: S.Document }),
  "document.confirmed": z.object({ document: S.Document, decision: S.Decision }),
  "document.amended": z.object({ documentId: S.ID, amends: S.ID, note: z.string().optional() }),
  "document.failed": z.object({ documentId: S.ID, reason: z.string() }),
  "extraction.completed": z.object({
    runId: S.ID,
    step: S.AIStep,
    documentIds: z.array(S.ID),
    facts: Facts,
    /** Facts the post-check rejected (no citation, wording upgrade, ...). Kept for audit, never displayed as fact. */
    rejected: z.array(z.object({ reason: z.string(), item: z.unknown() })).default([]),
    reviewQueue: z.array(ReviewQueueItem).default([]),
    documentStatus: S.ProcessingStatus.optional(),
    issues: z.array(z.object({ documentId: S.ID, issue: S.DocumentIssue })).optional(),
  }),
  /** A person decided a review-queue item: accepted (it matters), corrected, or dismissed. */
  "review.resolved": z.object({
    key: z.string(),
    documentId: S.ID.optional(),
    reason: z.string(),
    decision: z.enum(["accepted", "corrected", "dismissed"]),
    note: z.string().max(1000).optional(),
    by: S.Decision,
  }),
  "extraction.corrected": z.object({
    targetId: S.ID,
    field: z.string().min(1),
    value: z.unknown(),
    previous: z.unknown().optional(),
    note: z.string().optional(),
    decision: S.Decision,
  }),
  "concern.added": z.object({ concern: S.Concern }),
  "concern.updated": z.object({ concernId: S.ID, patch: Patch, decision: S.Decision.optional() }),
  "result.linked": z.object({
    resultId: S.ID,
    orderId: S.ID.nullable(),
    match: S.Confidence,
    reasons: z.array(z.string()),
  }),
  "result.reviewed": z.object({ resultId: S.ID, decision: S.Decision }),
  "finding.added": z.object({ finding: S.Finding }),
  "task.created": z.object({ task: S.Task }),
  "task.outcome_changed": z.object({
    taskId: S.ID,
    outcome: S.TaskOutcome,
    from: S.TaskOutcome.optional(),
    explanation: z.string(),
    evidence: z.array(S.Evidence).optional(),
    decision: S.Decision.optional(),
  }),
  "task.deadline_changed": z.object({
    taskId: S.ID,
    timing: S.Timing,
    previous: S.Timing.optional(),
    decision: S.Decision,
  }),
  "task.reopened": z.object({
    taskId: S.ID,
    reason: z.string(),
    causedBy: S.ID.optional(),
    /** Evidence documents this reopen rejects (default: all non-"against" evidence). */
    excludeEvidenceFrom: z.array(S.ID).optional(),
  }),
  "owner.suggested": z.object({ taskId: S.ID, ownership: S.Ownership, reason: z.string() }),
  "owner.assigned": z.object({ taskId: S.ID, ownership: S.Ownership }),
  "owner.acknowledged": z.object({ taskId: S.ID, ownership: S.Ownership }),
  "owner.transfer_requested": z.object({ taskId: S.ID, ownership: S.Ownership, context: z.string().optional() }),
  "owner.transfer_accepted": z.object({ taskId: S.ID, ownership: S.Ownership }),
  "barrier.recorded": z.object({ barrier: S.Barrier }),
  "barrier.updated": z.object({ barrierId: S.ID, patch: Patch, note: z.string().optional() }),
  "edge.proposed": z.object({ edge: S.CaseEdge }),
  "edge.accepted": z.object({ edgeId: S.ID, decision: S.Decision }),
  "edge.rejected": z.object({ edgeId: S.ID, decision: S.Decision }),
  "conflict.detected": z.object({ conflict: S.Conflict }),
  "conflict.resolved": z.object({
    conflictId: S.ID,
    status: z.enum(["unresolved", "resolved", "evidence_requested"]),
    decision: S.Decision,
  }),
  "action.proposed": z.object({ action: S.ProposedAction }),
  "action.decided": z.object({ actionId: S.ID, decision: S.ActionDecision, by: S.Decision }),
  "action.delivered": z.object({
    actionId: S.ID,
    delivery: z.object({ system: z.string(), at: S.ISODate, simulated: z.boolean() }),
    /** "sent" = handed to the (simulated) outbox; "delivered" = a delivery receipt exists. Neither means read. */
    stage: z.enum(["sent", "delivered"]).default("sent"),
  }),
  "action.acknowledged": z.object({ actionId: S.ID, by: z.string(), at: S.ISODate }),
  "question.asked": z.object({ question: S.ClarifyingQuestion }),
  "question.answered": z.object({ questionId: S.ID, answer: S.ClarifyingQuestion.shape.answer.unwrap() }),
  "clinical.decision_recorded": z.object({
    taskId: S.ID,
    outcome: z.enum(["deferred", "declined", "replaced", "verified", "undeterminable"]),
    decision: S.Decision,
    reviewAt: S.ISODate.optional(),
    replacedBy: S.ID.optional(),
  }),
  "demo.clock_advanced": z.object({ from: S.ISODate, to: S.ISODate, days: z.number() }),
  "demo.reset": z.object({ scenario: z.string() }),
} satisfies Record<CaseEventType, z.ZodType>;

export type PayloadOf<K extends CaseEventType> = z.infer<(typeof PAYLOADS)[K]>;

/** Event types whose occurrence is shown in "What changed?" by default (brief §4.5). */
export const MEANINGFUL_TYPES: ReadonlySet<CaseEventType> = new Set<CaseEventType>([
  "document.confirmed",
  "document.amended",
  "result.linked",
  "result.reviewed",
  "finding.added",
  "task.created",
  "task.outcome_changed",
  "task.deadline_changed",
  "task.reopened",
  "owner.assigned",
  "owner.acknowledged",
  "owner.transfer_requested",
  "owner.transfer_accepted",
  "barrier.recorded",
  "barrier.updated",
  "conflict.detected",
  "conflict.resolved",
  "action.decided",
  "action.delivered",
  "question.answered",
  "clinical.decision_recorded",
  "extraction.corrected",
  "review.resolved",
  "concern.added",
  "concern.updated",
]);

/** extraction.completed is meaningful only when it actually added facts. */
export function isMeaningful(type: CaseEventType, payload: Record<string, unknown>): boolean {
  if (type === "extraction.completed") {
    const facts = (payload.facts ?? {}) as Record<string, unknown[] | undefined>;
    return ["results", "findings", "barriers", "conflicts", "concerns"].some((k) => (facts[k]?.length ?? 0) > 0);
  }
  return MEANINGFUL_TYPES.has(type);
}
