/**
 * Secondary AI responsibilities:
 *  - check_completeness: a second pass that looks for recommendations, orders,
 *    findings or dates the first pass missed. Agreement between passes is an
 *    extraction-quality signal only, never clinical proof. Misses go to the
 *    review queue; they are not auto-added as facts.
 *  - propose_owner: suggests who should own a task from the care team. A
 *    suggestion is never shown as an assignment.
 *  - propose_escalation: drafts the text for an escalation the RULES already
 *    chose. It never chooses whether to escalate and never sends anything.
 *  - assess_uncertainty: deterministic combination of signals (no model call),
 *    recorded as a run so the inspection view is complete and honest.
 */
import { z } from "zod";
import type { CaseState, Ownership, Task } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { getStore } from "../../db";
import { now } from "../../clock";
import { newId } from "../../ids";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { PostCheck, type StepInput } from "./common";
import type { ReviewQueueItem } from "../../events/payloads";

// ---------------- check_completeness ----------------

export const COMPLETENESS_VERSION = "check_completeness@2";

const CompletenessOutput = z.object({
  missed: z.array(
    z.object({
      kind: z.enum(["recommendation", "order", "finding", "date", "barrier", "decision"]),
      quote: z.string(),
      description: z.string(),
    }),
  ),
});

export async function runCheckCompleteness(input: StepInput, extractedSummary: string) {
  const doc = input.documents[0];
  const res = await runStep(
    {
      step: "check_completeness",
      model: MODELS.extraction,
      promptVersion: COMPLETENESS_VERSION,
      effort: "medium",
      system: `${SHARED_RULES}\n\nTask: a second, independent read of one document. Compare it with what was already extracted and list anything actionable that was MISSED (a recommendation, an order, a finding needing follow-up, a date, a barrier, a documented decision). Quote it verbatim. If nothing was missed, return an empty list. Do not repeat items that were extracted.`,
      prompt: `Already extracted from this document:\n${extractedSummary || "(nothing)"}\n\n${wrapDocument(doc)}`,
      schema: CompletenessOutput,
      maxTokens: 6000,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: [doc.id] },
  );
  const pc = new PostCheck(input.documents);
  const review: ReviewQueueItem[] = [];
  for (const m of res.output.missed) {
    const c = pc.cite(m.quote, doc.id);
    if (!c) continue;
    review.push({
      documentId: doc.id,
      reason: `Second pass found a possible missed ${m.kind}: "${c.quote.slice(0, 160)}" (${m.description})`,
      sources: ["incomplete_extraction"],
    });
  }
  return { runId: res.runId, review, missedCount: review.length };
}

// ---------------- propose_owner ----------------

export const OWNER_VERSION = "propose_owner@2";

const OwnerOutput = z.object({
  user_id: z.string().nullable().describe("a userId from the care team list, or null if no one is clearly responsible"),
  team: z.string().nullable(),
  reason: z.string(),
  quote: z.string().nullable().describe("verbatim text that indicates responsibility, if any"),
});

export async function runProposeOwner(task: Task, state: CaseState, trigger: string, docs: StepInput["documents"]) {
  const team = state.patient.careTeam.map((m) => `- userId=${m.userId} name="${m.name}" role=${m.role}${m.team ? ` team="${m.team}"` : ""}`).join("\n");
  const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
  const res = await runStep(
    {
      step: "propose_owner",
      model: MODELS.extraction,
      promptVersion: OWNER_VERSION,
      effort: "low",
      system: `${SHARED_RULES}\n\nTask: suggest who should own a follow-up task. Prefer the clinician who ordered the original study or who is documented as responsible. Only choose from the care team list. If responsibility is genuinely unclear (e.g. documents disagree about who should arrange it), return null so it goes to the ownership-review queue.`,
      prompt: `Care team:\n${team}\n\nTask: ${task.title}\n${finding?.recommendation ? `Recommendation: "${finding.recommendation.text}"` : ""}\n\nRelevant records:\n${docs.map((d) => wrapDocument(d)).join("\n\n")}`,
      schema: OwnerOutput,
      maxTokens: 2000,
    },
    { patientId: state.patient.id, trigger, inputDocumentIds: docs.map((d) => d.id) },
  );
  const o = res.output;
  const member = o.user_id ? state.patient.careTeam.find((m) => m.userId === o.user_id) : undefined;
  if (!member) return { runId: res.runId, model: res.model, ownership: null as Ownership | null, reason: o.reason };
  const ownership: Ownership = {
    state: "suggested",
    userId: member.userId,
    name: member.name,
    suggestedBy: { kind: "ai", step: "propose_owner", model: res.model, runId: res.runId },
  };
  if (member.team) ownership.team = member.team;
  return { runId: res.runId, model: res.model, ownership, reason: o.reason };
}

// ---------------- propose_escalation ----------------

export const ESCALATION_VERSION = "propose_escalation@2";

const EscalationOutput = z.object({
  what: z.string().describe("one line: the proposed action"),
  why: z.string().describe("one or two lines, citing the facts given"),
  draft: z.string().describe("a short professional draft message or agenda item text; no diagnoses beyond the report's own words"),
});

export async function runProposeEscalation(args: {
  patientId: string;
  trigger: string;
  option: string;
  facts: string[];
  performer: string;
}) {
  const res = await runStep(
    {
      step: "propose_escalation",
      model: MODELS.reasoning,
      promptVersion: ESCALATION_VERSION,
      effort: "low",
      system: `${SHARED_RULES}\n\nTask: write the text for an escalation that CareThread's rules have ALREADY chosen. Do not change the chosen option, do not add urgency that is not documented, and do not state diagnoses. This is a draft for human approval; nothing is sent.`,
      prompt: `Chosen option: ${args.option}\nPerformer: ${args.performer}\nFacts (each already cited in the case):\n${args.facts.map((f) => `- ${f}`).join("\n")}`,
      schema: EscalationOutput,
      maxTokens: 2000,
    },
    { patientId: args.patientId, trigger: args.trigger, inputDocumentIds: [] },
  );
  return { runId: res.runId, model: res.model, ...res.output };
}

// ---------------- assess_uncertainty (deterministic) ----------------

export async function recordUncertaintyRun(patientId: string, trigger: string, documentIds: string[], output: unknown, needsHumanReview: boolean) {
  const t = await now();
  const id = newId("run");
  await getStore().insertRun({
    id,
    patientId,
    step: "assess_uncertainty",
    model: "deterministic-rules (no model call)",
    promptVersion: "assess_uncertainty@rules-1",
    trigger,
    status: "succeeded",
    startedAt: t,
    finishedAt: t,
    inputDocumentIds: documentIds,
    output,
    needsHumanReview,
    cacheHit: false,
    latencyMs: 0,
  });
  return id;
}
