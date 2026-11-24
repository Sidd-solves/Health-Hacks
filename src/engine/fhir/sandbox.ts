/**
 * Read-only FHIR R4 sandbox reader. Pulls a sandbox patient's DiagnosticReport,
 * DocumentReference, ServiceRequest, Appointment and Encounter resources and
 * turns each into a Document labeled source.status = "sandbox" with
 * lastRefreshedAt. It is NEVER described as a hospital connection.
 *
 * The base URL comes only from server config (FHIR_SANDBOX_URL), never from a
 * request, so the route cannot be used to fetch arbitrary URLs.
 */
import type { Actor, Document, DocumentType } from "@/shared/types";
import { EngineError } from "../errors";
import { flattenFhir } from "../pipeline/extractText";
import { receiveDocument, validateDocument } from "../pipeline/ingest";

export const DEFAULT_SANDBOX = "https://hapi.fhir.org/baseR4";
export const SANDBOX_NAME = "HAPI FHIR public test server (Sandbox)";

export function sandboxBase(): string {
  const base = process.env.FHIR_SANDBOX_URL || DEFAULT_SANDBOX;
  const u = new URL(base);
  if (u.protocol !== "https:") throw new EngineError("validation_error", "FHIR sandbox URL must be https");
  return base.replace(/\/$/, "");
}

const TYPE_MAP: Record<string, DocumentType> = {
  DiagnosticReport: "imaging_report",
  DocumentReference: "outside_record",
  ServiceRequest: "order",
  Appointment: "appointment",
  Encounter: "visit_note",
};

type Resource = { resourceType: string; id?: string; [k: string]: unknown };

async function fetchJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetcher(url, { headers: { accept: "application/fhir+json" }, signal: ctrl.signal });
    if (!res.ok) throw new EngineError("internal", `FHIR sandbox returned ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw new EngineError("internal", "The FHIR sandbox is unavailable right now (source status: unavailable).");
  } finally {
    clearTimeout(t);
  }
}

export async function sandboxStatus(fetcher: typeof fetch = fetch) {
  const base = sandboxBase();
  const at = new Date().toISOString();
  try {
    await fetchJson(`${base}/metadata?_summary=true`, fetcher);
    return { name: SANDBOX_NAME, base, status: "sandbox" as const, reachable: true, checkedAt: at, note: "Public test server with synthetic data. Read-only. Not a hospital connection." };
  } catch {
    return { name: SANDBOX_NAME, base, status: "unavailable" as const, reachable: false, checkedAt: at, note: "Sandbox not reachable; CareThread's view is limited to uploaded records." };
  }
}

export function fhirTitle(r: Resource): string {
  const code = r.code as { text?: string; coding?: { display?: string }[] } | undefined;
  const t = code?.text ?? code?.coding?.[0]?.display ?? (r.description as string | undefined) ?? (r.serviceType as { text?: string }[] | undefined)?.[0]?.text;
  return `${r.resourceType}${t ? `: ${t}` : ""} (${r.id ?? "no id"})`.slice(0, 200);
}

export function fhirDate(r: Resource): string | undefined {
  const cand = [r.effectiveDateTime, r.issued, r.date, r.authoredOn, r.start, (r.period as { start?: string } | undefined)?.start, (r.effectivePeriod as { start?: string } | undefined)?.start];
  const d = cand.find((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x));
  return d;
}

/** Import a sandbox patient's resources as Documents awaiting confirmation (nothing joins a case unconfirmed). */
export async function importSandboxPatient(args: { patientId: string; fhirPatientId: string; actor: Actor; max?: number; fetcher?: typeof fetch }) {
  if (!/^[A-Za-z0-9\-.]{1,64}$/.test(args.fhirPatientId)) throw new EngineError("validation_error", "Invalid FHIR patient id");
  const base = sandboxBase();
  const fetcher = args.fetcher ?? fetch;
  const max = Math.min(args.max ?? 25, 100);
  const refreshedAt = new Date().toISOString();
  const resources: Resource[] = [];
  for (const type of Object.keys(TYPE_MAP)) {
    const bundle = (await fetchJson(`${base}/${type}?patient=${encodeURIComponent(args.fhirPatientId)}&_count=${max}`, fetcher)) as { entry?: { resource?: Resource }[] };
    for (const e of bundle.entry ?? []) if (e.resource?.resourceType === type) resources.push(e.resource);
  }
  const imported: Document[] = [];
  const skipped: { id?: string; reason: string }[] = [];
  for (const r of resources.slice(0, max)) {
    const text = `SANDBOX RECORD (synthetic public test data) - ${SANDBOX_NAME}\n${flattenFhir(r)}`;
    try {
      const doc = await receiveDocument({
        text,
        patientId: args.patientId,
        type: TYPE_MAP[r.resourceType],
        title: fhirTitle(r),
        occurredAt: fhirDate(r),
        sourceName: SANDBOX_NAME,
        sourceStatus: "sandbox",
        mimeType: "application/fhir+json",
      });
      imported.push(await validateDocument(doc.id, args.actor));
    } catch (e) {
      skipped.push({ id: r.id, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return { source: { name: SANDBOX_NAME, status: "sandbox" as const, lastRefreshedAt: refreshedAt }, found: resources.length, imported, skipped };
}
