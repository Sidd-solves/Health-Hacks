import { z } from "zod";
import { reviewResult } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { Result } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Acknowledge review of a result. Never closes any task by itself (spec §22). */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "result id");
  const b = parse(withActor({ patientId: z.string().optional(), note: z.string().max(2000).optional() }), await readJson(req), "body");
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await reviewResult(id, patientId, b.actor, b.note, idempotencyKey(req)), Result);
});
