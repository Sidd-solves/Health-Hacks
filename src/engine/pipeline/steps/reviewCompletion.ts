/**
 * review_completion: for each open task and a candidate evidence document, the
 * MODEL classifies how the document relates to the task (satisfies, partly
 * satisfies, argues against, documents a clinician decision, unrelated), with
 * quotes and a plain explanation. rules/completion.ts then decides the outcome.
 * The model never closes a task.
 */
import { z } from "zod";
import type { Evidence } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { describeOpenTasks, EmbeddedInstructions, PostCheck, type StepInput, type StepOutcome } from "./common";

export const PROMPT_VERSION = "review_completion@4";

export const Relation = z.enum([
  "satisfies", // the requested exam/action was performed (and resulted) after the recommendation
  "partially_satisfies", // part of a multi-part request was done
  "scheduled_only", // booked but not yet performed
  "unrelated_or_against", // looks like progress but is a different exam/body part/side/purpose, canceled, or no-show
  "references_older_exam", // only mentions/compares an earlier exam; not a new one
  "clinician_reviewed_complete", // a clinician documents reviewing the completing result and that no further follow-up is needed
  "declined", // documented discussion; patient declined
  "deferred", // documented decision to postpone, with or without a review date
  "replaced", // documented different plan instead
  "patient_reports_done", // patient/caregiver says it happened; no documentation from the performing site
  "no_relation",
]);
export type Relation = z.infer<typeof Relation>;

const Output = z.object({
  assessments: z.array(
    z.object({
      task_id: z.string(),
      relation: Relation,
      quotes: z.array(z.string()).describe("verbatim passages supporting the relation"),
      explanation: z.string().describe("plain words, e.g. 'Visit was orthopedics for knee pain; the task requires a chest CT'"),
      performed_date: z.string().nullable().describe("ISO date the relevant exam/visit happened, if written"),
      review_date: z.string().nullable().describe("for deferred: ISO date of the documented review/revisit, if written"),
    }),
  ),
  embedded_instructions: EmbeddedInstructions,
});
export type ReviewOutput = z.infer<typeof Output>;

const SYSTEM = `${SHARED_RULES}

Task: decide how ONE newly arrived document relates to each open follow-up task. Be strict:
- "satisfies" only if the document shows the SAME requested exam/action (same modality, same body site, same side) was PERFORMED on/after the recommendation date. A report that only compares with or mentions an earlier exam is "references_older_exam".
- An appointment for a different specialty/purpose, a different body part or side, a canceled visit or a no-show is "unrelated_or_against" (explain exactly why).
- Booked but not yet done is "scheduled_only".
- If a clinician documents having reviewed the completing result and that no further follow-up is needed, use "clinician_reviewed_complete".
- Documented decisions: "declined" (after discussion), "deferred" (postponed), "replaced" (a different plan instead). Only when the text documents the decision.
- A patient saying it happened elsewhere is "patient_reports_done" (not "satisfies").
- If the document has nothing to do with a task, use "no_relation" (you may omit such tasks).
Use the task_id values exactly as given.`;

export async function runReviewCompletion(input: StepInput): Promise<StepOutcome & { assessments: ReviewOutput["assessments"] }> {
  const doc = input.documents[0];
  const res = await runStep(
    {
      step: "review_completion",
      model: MODELS.reasoning,
      promptVersion: PROMPT_VERSION,
      effort: "medium",
      system: SYSTEM,
      prompt: `Open tasks:\n${describeOpenTasks(input.state)}\n\nNEW DOCUMENT:\n${wrapDocument(doc)}`,
      schema: Output,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: [doc.id] },
  );
  return postCheck(res.output, input, res.runId, res.model);
}

const SUPPORTS: Partial<Record<Relation, Evidence["supports"]>> = {
  satisfies: "completion",
  clinician_reviewed_complete: "completion",
  patient_reports_done: "completion",
  partially_satisfies: "partial",
  unrelated_or_against: "against",
  references_older_exam: "against",
  scheduled_only: "against",
};

export function postCheck(out: ReviewOutput, input: StepInput, runId: string, model: string) {
  const doc = input.documents[0];
  const pc = new PostCheck(input.documents);
  const taskIds = new Set(input.state.tasks.map((t) => t.id));
  const accepted: ReviewOutput["assessments"] = [];

  for (const a of out.assessments) {
    if (a.relation === "no_relation") continue;
    if (!taskIds.has(a.task_id)) {
      pc.reject("Assessment for an unknown task id", a);
      continue;
    }
    const cites = a.quotes.map((q) => pc.cite(q, doc.id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
    if (!cites.length) {
      pc.reject("Completion assessment had no locatable quote", a, { targetId: a.task_id, documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    accepted.push({ ...a, quotes: cites.map((c) => c.quote) });
    const supports = SUPPORTS[a.relation];
    if (supports) {
      const patientVoice = a.relation === "patient_reports_done" || doc.type === "patient_message";
      pc.add("evidence", {
        taskId: a.task_id,
        evidence: {
          documentId: doc.id,
          citations: cites,
          provenance: patientVoice ? "patient_reported" : "documented_fact",
          supports,
          explanation: a.explanation,
        },
      });
    }
  }
  pc.embedded(doc.id, out.embedded_instructions);
  return {
    runId,
    model,
    facts: pc.facts,
    rejected: pc.rejected,
    reviewQueue: pc.reviewQueue,
    issues: pc.issues,
    assessments: accepted,
    signals: { assessments: accepted },
  };
}
