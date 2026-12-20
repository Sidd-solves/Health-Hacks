import { z } from "zod";
import { acknowledgeAction } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { ProposedAction } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** The recipient acknowledges a sent action (stops escalation for it). { actor } */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "action id");
  const b = parse(withActor({ patientId: z.string().optional() }), await readJson(req), "body");
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await acknowledgeAction(id, patientId, b.actor, idempotencyKey(req)), ProposedAction);
});
