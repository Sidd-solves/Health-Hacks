import { z } from "zod";
import { getCaseState } from "@/engine";
import { actorFromHeader, handle, ok, parse, PatientIdParam } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { CaseState, ISODate } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  assertAllowed((await actorFromHeader(req)), "read_case", { patientId });
  const { asOf } = parse(z.object({ asOf: ISODate.optional() }), Object.fromEntries(new URL(req.url).searchParams), "query");
  return ok(await getCaseState(patientId, asOf), CaseState);
});
