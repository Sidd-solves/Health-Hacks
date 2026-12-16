import { z } from "zod";
import { getCaseState } from "@/engine";
import { EngineError } from "@/engine/errors";
import { handle, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { LANGUAGES, explainForPatient, type Lang } from "@/ai/patientExplanation";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/**
 * POST { actor, taskId, language, patientId? } -> { title, text, language, source, needsReview }
 * A DRAFT for clinician approval. Nothing reaches the patient until a clinician approves it.
 */
export const POST = handle(async (req) => {
  const b = parse(withActor({ taskId: z.string(), language: z.enum(Object.keys(LANGUAGES) as [Lang, ...Lang[]]), patientId: z.string().optional() }), await readJson(req), "body");
  assertAllowed(b.actor, "propose_action");
  const patientId = await patientForEntity(b.taskId, b.patientId);
  const state = await getCaseState(patientId);
  const task = state.tasks.find((t) => t.id === b.taskId);
  if (!task) throw new EngineError("not_found", "Task not found");
  try {
    return Response.json(await explainForPatient(task, state, b.language), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    throw new EngineError("business_rule", e instanceof Error ? e.message : "Could not draft the explanation");
  }
});
