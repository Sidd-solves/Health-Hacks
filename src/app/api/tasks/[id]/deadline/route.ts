import { z } from "zod";
import { changeDeadline } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { Task, Timing } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** A clinician sets/changes a task's timing: { actor, timing, note }. The original recommendation wording is kept. */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "task id");
  const b = parse(withActor({ timing: Timing, note: z.string().min(1).max(4000), patientId: z.string().optional() }), await readJson(req), "body");
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await changeDeadline(id, patientId, { timing: b.timing, note: b.note }, b.actor, idempotencyKey(req)), Task);
});
