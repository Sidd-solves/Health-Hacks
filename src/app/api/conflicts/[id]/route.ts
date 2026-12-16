import { z } from "zod";
import { resolveConflict } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { Conflict } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Resolve, request evidence, or leave a conflict explicitly unresolved: { actor, status, note }. */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "conflict id");
  const b = parse(
    withActor({ status: z.enum(["unresolved", "resolved", "evidence_requested"]), note: z.string().min(1).max(4000), patientId: z.string().optional() }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await resolveConflict(id, patientId, { status: b.status, note: b.note }, b.actor, idempotencyKey(req)), Conflict);
});
