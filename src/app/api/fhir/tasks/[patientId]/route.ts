import { getCaseState } from "@/engine";
import { toFhirTaskBundle } from "@/engine/fhir/tasks";
import { actorFromHeader, handle, parse, PatientIdParam } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** GET: the patient's follow-ups as a FHIR R4 Task Bundle (read-only export; fictional data). */
export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  const actor = await actorFromHeader(req);
  assertAllowed(actor, "read_case", { patientId });
  return Response.json(toFhirTaskBundle(await getCaseState(patientId)), { headers: { "content-type": "application/fhir+json", "cache-control": "no-store" } });
});
