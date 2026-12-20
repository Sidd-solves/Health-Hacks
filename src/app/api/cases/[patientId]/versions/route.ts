import { z } from "zod";
import { compareVersions } from "@/engine";
import { actorFromHeader, handle, ok, parse, PatientIdParam } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { ISODate } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Compare what CareThread knew at `from` with `to` (default now): which items changed and which events caused it. */
export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  assertAllowed((await actorFromHeader(req)), "read_case", { patientId });
  const q = parse(z.object({ from: ISODate, to: ISODate.optional() }), Object.fromEntries(new URL(req.url).searchParams), "query");
  return ok(await compareVersions(patientId, q.from, q.to));
});
