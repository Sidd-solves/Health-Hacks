import { z } from "zod";
import { correctExtraction } from "@/engine/commands";
import { toContractEvent } from "@/engine/events/append";
import { handle, idempotencyKey, ok, parse, patientForEntity, readJson, withActor } from "@/engine/http";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Correct an extracted fact: { actor, targetId, field, value, note }. A new event supersedes the old value; nothing is deleted. */
export const POST = handle(async (req) => {
  const b = parse(
    withActor({ targetId: z.string(), field: z.string().min(1).max(100), value: z.unknown(), note: z.string().min(1).max(4000), patientId: z.string().optional() }),
    await readJson(req),
    "body",
  );
  const patientId = await patientForEntity(b.targetId, b.patientId);
  const r = await correctExtraction(patientId, { targetId: b.targetId, field: b.field, value: b.value, note: b.note }, b.actor, idempotencyKey(req));
  return ok({ event: toContractEvent(r.event), diff: r.diff }, undefined, 201);
});
