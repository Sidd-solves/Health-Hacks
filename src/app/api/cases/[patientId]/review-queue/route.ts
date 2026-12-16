import { z } from "zod";
import { getReviewQueue } from "@/engine";
import { resolveReviewItem } from "@/engine/commands";
import { actorFromHeader, handle, ok, parse, PatientIdParam, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** Everything waiting for a human: low-confidence/rejected extractions, failed steps, possible misses. Never silently dropped. */
export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  assertAllowed((await actorFromHeader(req)), "read_case", { patientId });
  return ok(await getReviewQueue(patientId));
});

/** POST { actor, key, decision: accepted | corrected | dismissed, note? }: a person decides one review item. */
export const POST = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  const b = parse(withActor({ key: z.string().regex(/^rv_[a-z0-9]+$/), decision: z.enum(["accepted", "corrected", "dismissed"]), note: z.string().max(1000).optional() }), await readJson(req), "body");
  return ok(await resolveReviewItem(patientId, { key: b.key, decision: b.decision, note: b.note }, b.actor, req.headers.get("idempotency-key") ?? undefined));
});
