import { z } from "zod";
import { reviewTask } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { ISODate, Task, TaskOutcome } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Clinician review: verified (needs documented evidence), deferred (needs reviewAt), declined, replaced, undeterminable, or open (reopen). */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "task id");
  const b = parse(
    withActor({ outcome: TaskOutcome, note: z.string().max(4000).optional(), reviewAt: ISODate.optional(), patientId: z.string().optional() }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(id, b.patientId);
  return ok(await reviewTask(id, patientId, { outcome: b.outcome, note: b.note, reviewAt: b.reviewAt }, b.actor, idempotencyKey(req)), Task);
});
