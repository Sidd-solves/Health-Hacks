import { z } from "zod";
import { recordBarrier, updateBarrier } from "@/engine/commands";
import { handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";
import { Barrier, BarrierKind, Citation } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Record a barrier: { actor, taskId, kind, note, citations? }. Without a cited source it is recorded as a question to investigate. */
export const POST = handle(async (req) => {
  const b = parse(
    withActor({ taskId: z.string(), kind: BarrierKind, note: z.string().min(1).max(4000), citations: z.array(Citation).optional(), patientId: z.string().optional() }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(b.taskId, b.patientId);
  return ok(await recordBarrier(patientId, { taskId: b.taskId, kind: b.kind, note: b.note, citations: b.citations }, b.actor, idempotencyKey(req)), Barrier, 201);
});

/** Update a barrier: { actor, barrierId, status?, ownerName?, nextAction?, note? }. Addressing a barrier never completes the follow-up. */
export const PATCH = handle(async (req) => {
  const b = parse(
    withActor({
      barrierId: z.string(),
      status: z.enum(["open", "investigating", "addressed"]).optional(),
      ownerName: z.string().max(200).optional(),
      nextAction: z.string().max(2000).optional(),
      note: z.string().max(2000).optional(),
      patientId: z.string().optional(),
    }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(b.barrierId, b.patientId);
  const patch: { status?: "open" | "investigating" | "addressed"; ownerName?: string; nextAction?: string } = {};
  if (b.status) patch.status = b.status;
  if (b.ownerName) patch.ownerName = b.ownerName;
  if (b.nextAction) patch.nextAction = b.nextAction;
  return ok(await updateBarrier(patientId, b.barrierId, patch, b.actor, b.note), Barrier);
});
