import { getPatientView } from "@/engine";
import { actorFromHeader, handle, ok, parse, PatientIdParam } from "@/engine/http";
import { PatientView } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Approved, patient-safe content only; filtered on the server for the actor in the x-carethread-actor header. */
export const GET = handle(async (req, ctx: { params: Promise<{ patientId: string }> }) => {
  const patientId = parse(PatientIdParam, (await ctx.params).patientId, "patient id");
  return ok(await getPatientView(patientId, (await actorFromHeader(req))), PatientView);
});
