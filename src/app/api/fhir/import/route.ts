import { z } from "zod";
import { importSandboxPatient } from "@/engine/fhir/sandbox";
import { handle, ok, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

export const maxDuration = 300;

/**
 * Pull a FHIR SANDBOX patient's resources (read-only, public synthetic test
 * data) into the intake inbox as documents awaiting confirmation.
 * { actor, patientId (CareThread), fhirPatientId, max? }
 */
export const POST = handle(async (req) => {
  const b = parse(withActor({ patientId: z.string().regex(/^pat_[a-z0-9_]+$/i), fhirPatientId: z.string().max(64), max: z.number().int().min(1).max(100).optional() }), await readJson(req), "body");
  assertAllowed(b.actor, "upload_document", { patientId: b.patientId });
  return ok(await importSandboxPatient({ patientId: b.patientId, fhirPatientId: b.fhirPatientId, actor: b.actor, max: b.max }));
});
