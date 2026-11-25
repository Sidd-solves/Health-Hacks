import { getReviewQueue } from "@/engine";
import { actorFromHeader, handle, ok, parse, PatientIdParam } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

/** Everything waiting for a human: low-confidence/rejected extractions, failed steps, possible misses. Never silently dropped. */
export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  assertAllowed((await actorFromHeader(req)), "read_case", { patientId });
  return ok(await getReviewQueue(patientId));
});
