import { z } from "zod";
import { changeOwner } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { Task } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** { actor, op: assign | acknowledge | transfer | accept, to? } */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "task id");
  const b = parse(
    withActor({ op: z.enum(["assign", "acknowledge", "transfer", "accept"]), to: z.string().max(200).optional(), patientId: z.string().optional() }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await changeOwner(id, patientId, { op: b.op, to: b.to }, b.actor, idempotencyKey(req)), Task);
});
