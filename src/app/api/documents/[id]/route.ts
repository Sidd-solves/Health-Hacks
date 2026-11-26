import { actorFromHeader, EntityIdParam, handle, ok, parse } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { getStore } from "@/engine/db";
import { notFound } from "@/engine/errors";
import { Document } from "@/engine/schemas/contract";
import { isPatientSideUpload } from "@/engine/pipeline/ingest";


export const GET = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "document id");
  const row = await getStore().getDocument(id);
  if (!row) throw notFound("Document", id);
  const actor = actorFromHeader(req);
  // Patients may poll their own uploads; staff may read any.
  assertAllowed(actor, actor.kind === "patient" || actor.kind === "caregiver" ? "upload_document" : "read_case", { patientId: row.document.patientId ?? undefined });
  // A patient sees only what came from the patient side (their portal uploads/messages), never a raw
  // clinical document: findings reach the patient only as clinician-approved wording (patient view).
  if (
    (actor.kind === "patient" || actor.kind === "caregiver") &&
    (row.document.patientId !== actor.patientId || !isPatientSideUpload(row.document))
  )
    throw notFound("Document", id);
  return ok(row.document, Document);
});
