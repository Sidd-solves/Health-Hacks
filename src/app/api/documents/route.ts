import { createHash } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { actorFromHeader, handle, idempotencyKey, ok, parse, readJson, rememberBody } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { PATIENT_PORTAL, patientUploadSource, receiveDocument, validateDocument } from "@/engine/pipeline/ingest";
import { extractText } from "@/engine/pipeline/extractText";
import { getStore } from "@/engine/db";
import * as S from "@/engine/schemas/contract";
import { EngineError } from "@/engine/errors";

export const maxDuration = 300;

const Meta = z.object({
  patientId: z.string().regex(/^pat_[a-z0-9_]+$/i).optional(),
  type: S.DocumentType.optional(),
  title: z.string().max(300).optional(),
  author: z.string().max(200).optional(),
  organization: z.string().max(200).optional(),
  occurredAt: S.ISODate.optional(),
  documentedAt: S.ISODate.optional(),
  availableAt: S.ISODate.optional(),
  sourceName: z.string().max(200).optional(),
  amends: z.string().max(100).optional(),
});
const PasteBody = Meta.extend({ actor: S.Actor, text: z.string().min(1) });

/**
 * Upload (multipart: file + fields + actor JSON) or paste ({ actor, text, ... }).
 * Responds immediately with status "received"; validation runs after the
 * response. Poll GET /api/documents/:id until awaiting_confirmation / needs_attention.
 */
export const POST = handle(async (req) => {
  const ct = req.headers.get("content-type") ?? "";
  let input: z.infer<typeof Meta> & { actor: z.infer<typeof S.Actor>; text: string; mimeType?: string; extractionIssues?: z.infer<typeof S.DocumentIssue>[] };
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new EngineError("validation_error", "A multipart upload needs a 'file' field.");
    const fields = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "file" && typeof v === "string")) as Record<string, string>;
    const actor = parse(S.Actor, safeJson(fields.actor), "actor");
    delete fields.actor;
    const meta = parse(Meta, fields, "fields");
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Fingerprint the upload (fields + file content) so an Idempotency-Key is bound to this exact file.
    rememberBody(req, `${JSON.stringify(fields)}\n${createHash("sha256").update(bytes).digest("hex")}\n${JSON.stringify(actor)}`);
    const ex = await extractText(bytes, file.type, file.name);
    input = { ...meta, actor, text: ex.text, mimeType: ex.mimeType, extractionIssues: ex.issues, title: meta.title ?? file.name };
  } else {
    // readJson (not req.json) so the Idempotency-Key fingerprint includes the pasted text.
    const body = parse(PasteBody, await readJson(req).catch(() => ({})), "body");
    input = { ...body, mimeType: "text/plain" };
  }
  const a = input.actor;
  if (a.kind === "patient" || a.kind === "caregiver") {
    // Patient-side uploads always land in the sender's own record, labeled as such, so they stay
    // patient-reported (never clinician-authored evidence) and the sender can follow them.
    if (input.patientId && input.patientId !== a.patientId) throw new EngineError("forbidden", "You can only add records to your own case.");
    input = { ...input, patientId: a.patientId, type: "patient_message", sourceName: patientUploadSource(a.kind === "caregiver" ? `caregiver: ${a.name}` : "patient"), amends: undefined };
  } else if (input.sourceName?.trim().toLowerCase().startsWith(PATIENT_PORTAL.toLowerCase())) {
    // "Patient portal" marks what patients may read back. Only the server sets it (above), so staff
    // can't make a clinical document patient-visible by typing the label.
    throw new EngineError("validation_error", `"${PATIENT_PORTAL}" is reserved for messages patients send. Use another source name.`);
  }
  assertAllowed(input.actor, "upload_document", { patientId: input.patientId });
  let doc;
  try {
    doc = await receiveDocument(input);
  } catch (e) {
    // A retried upload (same Idempotency-Key, same content, same patient) returns the original document.
    const existingId = e instanceof EngineError && e.code === "conflict" ? (e.details as { existingDocumentId?: string } | undefined)?.existingDocumentId : undefined;
    if (existingId && idempotencyKey(req)) {
      const row = await getStore().getDocument(existingId);
      if (row) return ok(row.document, S.Document, 202);
    }
    throw e;
  }
  after(async () => {
    try {
      await validateDocument(doc.id, input.actor);
    } catch (e) {
      console.error("[documents] validation failed", doc.id, e);
    }
  });
  return ok(doc, S.Document, 202);
});

/** Intake inbox: documents not yet confirmed into a case (?status=, ?patientId=). */
export const GET = handle(async (req) => {
  const actor = actorFromHeader(req);
  assertAllowed(actor, "confirm_document");
  const q = parse(z.object({ status: S.ProcessingStatus.optional(), patientId: z.string().optional() }), Object.fromEntries(new URL(req.url).searchParams), "query");
  const rows = await getStore().listDocuments(q.patientId ? { patientId: q.patientId } : undefined);
  const docs = rows.map((r) => r.document).filter((d) => (q.status ? d.status === q.status : !d.confirmedBy));
  return ok(docs, z.array(S.Document));
});

function safeJson(s: string | undefined) {
  try {
    return s ? JSON.parse(s) : undefined;
  } catch {
    return undefined;
  }
}
