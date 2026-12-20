/**
 * find_barriers: practical obstacles stated in messages and notes (R14: only
 * what the text says; never inferred from demographics). Each barrier is cited,
 * labeled with provenance (patient-reported vs documented by staff) and
 * attached to the task it blocks. Also captures patient statements that a step
 * "may already have happened" (kept patient_reported, R13).
 */
import { z } from "zod";
import type { Barrier } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { stableId } from "../../ids";
import { runStep, SHARED_RULES, wrapDocument } from "../llm";
import { describeOpenTasks, EmbeddedInstructions, PostCheck, type StepInput, type StepOutcome } from "./common";
import { sentenceAround } from "../grounding";

/**
 * R14: a barrier is accepted only when its cited sentence actually states it.
 * Names, addresses and demographics never imply a barrier.
 */
export const BARRIER_WORDS: Record<string, RegExp> = {
  no_appointment: /\b(earliest|first available|fully booked|no openings|can'?t get (an )?appointment|months? out|wait(ing)? list)\b|\b(no|not any|none) (appointments?|openings?|slots?|availability)\b|\bnext available\b|\bbooked (up|out)\b|\bwait ?list\b|\bnot until\b|\bnot (yet )?rescheduled\b|\b(opening|slot|schedule)s? (\w+ ){0,3}not (yet )?(released|available|open)\b/i,
  referral_not_received: /\bno referral (on file|received)\b|\breferral (is )?(missing|lost|not on file)\b|\breferral\b.*\b(not|never|hasn'?t|haven'?t) (been )?(received|arrived|sent)\b|\b(no|never) (got|received) (the|a|my)? ?referral\b|\bdon'?t have (the|a|my) referral\b|\b(nobody|no one|never)\b[^.]{0,40}\b(ever )?(called|contacted|reached out|heard)\b/i,
  missing_docs: /\b(missing|need|needs|required|lost|don'?t have)\b.*\b(form|paperwork|documents?|records?|card|letter|order)\b/i,
  insurance: /\b(won'?t cover|not covered|my plan|out of network|insurance|prior auth|authori[sz]ation|pre-?auth|coverage|denied|copay|deductible|payer)\b/i,
  transportation: /\b(can'?t take me|take me|get to|too far|far away|no transportation|ride|drive|driving|car|bus|transport|transportation|get there|taxi|uber|lyft|across town|no way to)\b/i,
  language: /\b(habla|español|solo habla|only speaks|doesn'?t speak|interpreter|translator|translation|speak[s]? (only|little)|(spanish|english|mandarin|arabic|vietnamese|language)\b)/i,
  cant_contact_clinic: /\b(nobody|no one) (picks? up|answers?|called back)\b|\bnever heard back\b|\bno call ?back\b|\b(can'?t|cannot|couldn'?t|unable to|no one|nobody)\b.*\b(reach|call|contact|get through|answer|call(ed)? back)\b/i,
  patient_preference: /\b(rather wait|wait and see|not ready|don'?t think i need|prefer|don'?t want|do not want|worried|scared|afraid|anxious|not comfortable|declin|hesitant|concern)/i,
  financial: /\b(pricey|can'?t afford|too much money|afford|cost|money|bill|expensive|pay|payment|financial|income|job)\b/i,
  unclear_owner: /\b(who (is|will)|not (our|my) (job|responsibility)|should be handled by|responsible|to arrange|which team|not sure who)\b/i,
  outside_record_missing: /\bhasn'?t sent|haven'?t sent|not (been )?sent|never sent|still waiting (for|on) (the )?(images|report|records)\b|\b(outside|other (hospital|facility|clinic)|records?|report|portal|retrieve|images?)\b.*\b(not|never|unable|missing|unavailable|down|pending|haven'?t)\b|\b(unable to|can'?t|cannot) (retrieve|obtain|get|access)\b/i,
  prerequisite: /\b(before|first|prior to|until|need[s]? to|must|requires?|pending)\b/i,
};

export const PROMPT_VERSION = "find_barriers@4";

const BARRIER_KINDS = [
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
] as const;

const Output = z.object({
  barriers: z.array(
    z.object({
      kind: z.enum(BARRIER_KINDS),
      quote: z.string().describe("verbatim sentence stating the obstacle"),
      speaker: z.enum(["patient", "caregiver", "staff", "clinician", "unknown"]),
      task_id: z.string().nullable().describe("task_id from the open task list this obstacle blocks, or null if unclear"),
      next_action: z.string().nullable().describe("a concrete coordination step that would address it, e.g. 'Arrange medical transportation for the CT appointment'"),
    }),
  ),
  patient_says_already_done: z.array(
    z.object({ quote: z.string(), task_id: z.string().nullable() }),
  ),
  patient_questions: z.array(z.object({ quote: z.string() })),
  embedded_instructions: EmbeddedInstructions,
});
type Output = z.infer<typeof Output>;

const SYSTEM = `${SHARED_RULES}

Task: find practical obstacles that stop a recommended step from happening, as STATED in the text (no appointments available, referral not received, missing paperwork, insurance authorization, transportation, language/communication, cannot reach the clinic, patient preference or concern, financial difficulty the patient reports, unclear responsibility, outside records not arrived, an unmet prerequisite).
Never infer a barrier from a name, age, address or any demographic detail. If the text does not state it, it is not a barrier.
Pick the kind by what the text says, using these meanings (software checks your kind against the cited words):
- referral_not_received: the referral or order never reached the place that should act, or nobody ever contacted the patient to set it up ("nobody ever called me", "no one reached out to schedule it", "they never got the referral").
- no_appointment: the place was contacted but has no time to offer (fully booked, wait list, "earliest is months out", "no appointments available").
- cant_contact_clinic: the patient or staff tried to reach the clinic and could not get through ("nobody picks up", "never called back").
- insurance: coverage, authorization, denial, copay or deductible problems.
- financial: the patient says they cannot afford it or worries about cost or lost work.
- transportation: no way to get there (no ride, too far, no car, bus).
- language: needs an interpreter or did not understand because of language.
- missing_docs, outside_record_missing, unclear_owner, prerequisite, patient_preference: as named.
Attach each barrier to the open task it blocks only when the text makes the link clear; otherwise task_id is null.
patient_says_already_done: statements by the patient/caregiver that a test or visit already happened (e.g. "I had it done at another hospital").`;

export async function runFindBarriers(input: StepInput): Promise<StepOutcome> {
  const doc = input.documents[0];
  const res = await runStep(
    {
      step: "find_barriers",
      model: MODELS.extraction,
      promptVersion: PROMPT_VERSION,
      effort: "medium",
      system: SYSTEM,
      prompt: `Open tasks in this case:\n${describeOpenTasks(input.state)}\n\n${wrapDocument(doc)}`,
      schema: Output,
    },
    { patientId: input.patientId, trigger: input.trigger, inputDocumentIds: [doc.id] },
  );
  return postCheck(res.output, input, res.runId, res.model);
}

export function postCheck(out: Output, input: StepInput, runId: string, model: string): StepOutcome {
  const doc = input.documents[0];
  const pc = new PostCheck(input.documents);
  const openTaskIds = new Set(input.state.tasks.map((t) => t.id));
  const reports: { quote: string; taskId: string | null; citation: unknown }[] = [];

  for (const b of out.barriers) {
    const cite = pc.cite(b.quote, doc.id);
    if (!cite) {
      pc.reject("Barrier quote not found", b, { documentId: doc.id, sources: ["incomplete_extraction"] });
      continue;
    }
    const sentence = sentenceAround(doc.text, cite.start, cite.end).text + " " + cite.quote;
    // Words that clearly state this kind of obstacle make it an open barrier; otherwise it is kept,
    // cited, as an obstacle TO INVESTIGATE (never dropped, never asserted).
    const stated = BARRIER_WORDS[b.kind]?.test(sentence) ?? false;
    if (!stated) {
      // R14: words that don't state the obstacle (e.g. a name line) never become a barrier; a person checks.
      pc.review({ documentId: doc.id, reason: `Possible ${b.kind.replace(/_/g, " ")} obstacle not stated in the cited words ("${cite.quote.slice(0, 100)}")`, sources: ["ambiguous_language"] });
      pc.add("questions", {
        id: stableId("question", doc.id, "barrier-check", b.kind, cite.start),
        question: `Is there a ${b.kind.replace(/_/g, " ")} obstacle? The record does not say so directly: "${cite.quote.slice(0, 120)}"`,
        wouldResolve: "Whether to record an obstacle (CareThread does not infer obstacles)",
        about: [b.task_id && openTaskIds.has(b.task_id) ? b.task_id : doc.id],
        askedOf: "coordinator",
      });
      continue;
    }
    const patientVoice = b.speaker === "patient" || b.speaker === "caregiver" || doc.type === "patient_message";
    // Barriers must attach to a known task; otherwise they are a question to investigate.
    const taskId = b.task_id && openTaskIds.has(b.task_id) ? b.task_id : null;
    if (!taskId) {
      pc.review({ documentId: doc.id, reason: `Barrier (${b.kind.replace(/_/g, " ")}) stated but not clearly linked to a task: "${cite.quote}"`, sources: ["uncertain_match"] });
      pc.add("questions", {
        id: stableId("question", doc.id, "barrier", cite.start),
        question: `Which follow-up does this obstacle affect: "${cite.quote.slice(0, 140)}"?`,
        wouldResolve: "Linking the obstacle to the right task so the right person can address it",
        about: [doc.id],
        askedOf: "coordinator",
      });
      continue;
    }
    const barrier: Barrier = {
      id: stableId("barrier", doc.id, b.kind, cite.start),
      taskId,
      kind: b.kind,
      status: "open",
      provenance: patientVoice ? "patient_reported" : "documented_fact",
      citations: [cite],
    };
    if (b.next_action) barrier.nextAction = b.next_action;
    pc.add("barriers", barrier);
    pc.add("edges", {
      id: stableId("edge", taskId, barrier.id, "blocked_by"),
      from: taskId,
      to: barrier.id,
      kind: "blocked_by",
      citations: [cite],
      confidence: { level: "high", sources: [] },
      status: "accepted",
    });
  }

  for (const r of out.patient_says_already_done) {
    const cite = pc.cite(r.quote, doc.id);
    if (!cite) continue;
    const taskId = r.task_id && openTaskIds.has(r.task_id) ? r.task_id : null;
    reports.push({ quote: cite.quote, taskId, citation: cite });
    if (taskId)
      pc.add("evidence", {
        taskId,
        evidence: {
          documentId: doc.id,
          citations: [cite],
          provenance: "patient_reported",
          supports: "completion",
          explanation: "Patient reports this already happened elsewhere; no report from the performing site yet.",
        },
      });
    pc.add("questions", {
      id: stableId("question", doc.id, "done-elsewhere", cite.start),
      question: "Was this examination completed outside the connected organizations? If so, where and when?",
      wouldResolve: "Requesting the outside report so completion can be verified with documentation",
      about: [taskId ?? doc.id],
      askedOf: "coordinator",
    });
  }

  pc.embedded(doc.id, out.embedded_instructions);
  return { runId, model, facts: pc.facts, rejected: pc.rejected, reviewQueue: pc.reviewQueue, issues: pc.issues, signals: { reports } };
}
