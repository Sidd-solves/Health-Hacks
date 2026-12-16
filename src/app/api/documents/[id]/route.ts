import { actorFromHeader, EntityIdParam, handle, ok, parse } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { getStore } from "@/engine/db";
import { notFound } from "@/engine/errors";
import { Document } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


export const GET = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "document id");
  const row = await getStore().getDocument(id);
  if (!row) throw notFound("Document", id);
  const actor = (await actorFromHeader(req));
  // Patients may poll their own uploads; staff may read any.
  assertAllowed(actor, actor.kind === "patient" || actor.kind === "caregiver" ? "upload_document" : "read_case", { patientId: row.document.patientId ?? undefined });
  if ((actor.kind === "patient" || actor.kind === "caregiver") && row.document.patientId !== actor.patientId) throw notFound("Document", id);
  return ok(row.document, Document);
});
