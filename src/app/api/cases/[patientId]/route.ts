import { z } from "zod";
import { getCaseState, notFuture } from "@/engine";
import { actorFromHeader, handle, ok, parse, PatientIdParam } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { CaseState, ISODate } from "@/engine/schemas/contract";


export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  assertAllowed(actorFromHeader(req), "read_case", { patientId });
  const { asOf } = parse(z.object({ asOf: ISODate.optional() }), Object.fromEntries(new URL(req.url).searchParams), "query");
  if (asOf) await notFuture(asOf, "asOf");
  return ok(await getCaseState(patientId, asOf), CaseState);
});
