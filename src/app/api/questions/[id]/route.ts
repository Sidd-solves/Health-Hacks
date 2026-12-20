import { z } from "zod";
import { answerQuestion } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { ClarifyingQuestion } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Answer a clarifying question: { actor, answer }. The answer keeps its source (patient-reported stays patient-reported). */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "question id");
  const b = parse(withActor({ answer: z.string().min(1).max(4000), patientId: z.string().optional() }), await readJson(req), "body");
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await answerQuestion(id, patientId, b.answer, b.actor, idempotencyKey(req)), ClarifyingQuestion);
});
