import { z } from "zod";
import { decideEdge } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { CaseEdge } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Accept or reject a proposed relationship: { actor, status, note? }. */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "edge id");
  const b = parse(withActor({ status: z.enum(["accepted", "rejected"]), note: z.string().max(2000).optional(), patientId: z.string().optional() }), await readJson(req), "body");
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await decideEdge(id, patientId, b.status, b.actor, b.note, idempotencyKey(req)), CaseEdge);
});
