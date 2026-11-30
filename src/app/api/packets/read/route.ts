import { handle, parse } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { readPacket, type PacketProgress } from "@/engine/pipeline/packet";
import { getStore } from "@/engine/db";
import * as S from "@/engine/schemas/contract";
import { EngineError } from "@/engine/errors";

export const maxDuration = 300;

/**
 * POST multipart { file, actor } -> a stream of JSON lines: progress events, then
 * { stage: "done", packet, match } (or { stage: "error", message }). Nothing is saved yet:
 * a person reviews the patient and the record list, then POST /api/packets/import.
 */
export const POST = handle(async (req) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new EngineError("validation_error", "Choose a PDF to upload.");
  const actor = parse(S.Actor, safeJson(form.get("actor")), "actor");
  assertAllowed(actor, "confirm_document");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "text/plain");
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const packet = await readPacket(bytes, mime, (p: PacketProgress) => send(p));
        const patients = await getStore().listPatients();
        const n = packet.patient.name?.toLowerCase();
        const match = patients.find((p) => n && p.name.toLowerCase() === n && (!packet.patient.dob || p.dob.slice(0, 10) === packet.patient.dob)) ?? null;
        send({ stage: "done", packet: { ...packet, pages: packet.pages.map((p) => ({ n: p.n, scanned: p.scanned, vision: p.vision, chars: p.text.length })) }, match: match ? { id: match.id, name: match.name } : null, file: file.name });
      } catch (e) {
        send({ stage: "error", message: e instanceof Error ? e.message : String(e) });
      }
      ctrl.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
});

function safeJson(v: FormDataEntryValue | null) {
  try {
    return typeof v === "string" ? JSON.parse(v) : undefined;
  } catch {
    return undefined;
  }
}

