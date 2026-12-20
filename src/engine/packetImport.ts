/**
 * Import a read packet into a case: start (or reuse) the patient, then add every record the person
 * confirmed and read each one AS OF ITS OWN DATE, oldest first, exactly like records that arrived
 * one by one (and exactly how the fictional demo cases are built). So:
 *   - a lab drawn on Apr 7 is matched to the Apr 6 order before any "result missing" rule fires,
 *   - a later record is read against the earlier ones,
 *   - the case's replay shows the story as it unfolded.
 * Each record keeps its source ("imported from <file>") so nobody mistakes the replay for live arrival.
 * A final rules pass at today's date sets what is due or overdue now.
 *
 * Record ids are stable (patient + text), so the same file for the same patient never doubles up
 * and a recorded demo replays its AI answers instead of paying for them twice.
 */
import type { Actor, DocumentIssue, DocumentType } from "@/shared/types";
import { getStore } from "./db";
import { EngineError } from "./errors";
import { assertAllowed } from "./permissions";
import { confirmDocument } from "./commands";
import { now, withClock } from "./clock";
import { stableId } from "./ids";
import { receiveDocument, validateDocument } from "./pipeline/ingest";
import { processDocument, rulesPass } from "./pipeline/orchestrator";
import { createPatient } from "./index";

export interface ImportRecord {
  title: string;
  type: DocumentType;
  text: string;
  occurredAt?: string;
  author?: string;
  organization?: string;
  issues?: DocumentIssue[];
}

export interface ImportResult {
  patientId: string;
  created: boolean;
  documents: { id: string; title: string; occurredAt?: string; arrivedAt: string }[];
  skipped: { title: string; reason: string }[];
}

const running = new Map<string, Promise<void>>();
const MIN = 60_000;

/** When each record "arrives": its own date (noon if no time), in order, after anything already in the case, never in the future. */
export function arrivals(records: ImportRecord[], after: string, today: string): string[] {
  let cursor = Date.parse(after);
  return records.map((r) => {
    const own = r.occurredAt ? Date.parse(r.occurredAt.length === 10 ? `${r.occurredAt}T12:00:00.000Z` : r.occurredAt) : NaN;
    let at = Number.isNaN(own) ? Date.parse(today) : own + 5 * MIN; // a few minutes after it was written
    if (at <= cursor) at = cursor + MIN;
    // Never in the future: a record stamped even a minute after "now" would be hidden from the case.
    // Records that land on the same instant keep their order through the event log's sequence.
    if (at > Date.parse(today)) at = Date.parse(today);
    cursor = at;
    return new Date(at).toISOString();
  });
}

export async function importPacket(
  input: { patient: { id: string } | { name: string; dob: string }; records: ImportRecord[]; sourceName: string },
  actor: Actor,
): Promise<ImportResult> {
  assertAllowed(actor, "confirm_document");
  if (!input.records.length) throw new EngineError("validation_error", "Choose at least one record to import.");
  const store = getStore();
  let patientId: string;
  let created = false;
  if ("id" in input.patient) {
    if (!(await store.getPatient(input.patient.id))) throw new EngineError("not_found", "That patient was not found.");
    patientId = input.patient.id;
  } else {
    const before = (await store.listPatients()).length;
    patientId = (await createPatient(input.patient, actor)).id;
    created = (await store.listPatients()).length > before;
  }
  const today = await now();
  const events = await store.listEvents(patientId);
  const latest = events.map((e) => e.recordedAt).sort().pop() ?? "1900-01-01T00:00:00.000Z";
  const ordered = [...input.records].sort((a, b) => (a.occurredAt ?? "9999").localeCompare(b.occurredAt ?? "9999"));
  const when = arrivals(ordered, latest, today);

  const documents: ImportResult["documents"] = [];
  const skipped: ImportResult["skipped"] = [];
  for (const [i, r] of ordered.entries()) {
    try {
      const doc = await withClock(when[i], () =>
        receiveDocument({
          id: stableId("document", patientId, r.text.trim()),
          text: r.text,
          patientId,
          type: r.type,
          title: r.title,
          author: r.author,
          organization: r.organization,
          occurredAt: r.occurredAt,
          sourceName: `${input.sourceName} (imported ${today.slice(0, 10)})`,
          mimeType: "application/pdf",
          extractionIssues: r.issues,
          actor,
        }),
      );
      documents.push({ id: doc.id, title: r.title, occurredAt: r.occurredAt, arrivedAt: when[i] });
    } catch (e) {
      skipped.push({ title: r.title, reason: e instanceof EngineError && e.code === "conflict" ? "Already in this case" : e instanceof Error ? e.message : String(e) });
    }
  }
  return { patientId, created, documents, skipped };
}

/**
 * Check every record in parallel (they are independent), then read them one after another in date
 * order, each as of its own arrival, then run the rules once more as of today.
 */
/**
 * A record split out of a fax keeps the fax's page header ("P.07/08"), so on its own it can look
 * like pages are missing. When the whole file was received, page completeness was already checked
 * at the file level: drop that page-count warning (any other "incomplete" finding stays).
 */
export function pagesCheckedAtFileLevel(text: string, reason: string, filePages?: number): boolean {
  if (!filePages || !/\bpages?\b|\bP\.\s?\d/i.test(reason)) return false;
  const totals = [...text.matchAll(/\bP\.?\s*\d{1,3}\s*\/\s*(\d{1,3})\b|\bpage\s+\d{1,3}\s+of\s+(\d{1,3})\b/gi)].map((m) => Number(m[1] ?? m[2]));
  return totals.length > 0 && Math.max(...totals) <= filePages;
}

export function processImported(patientId: string, docs: { id: string; arrivedAt: string }[], actor: Actor, filePages?: number): Promise<void> {
  const prev = running.get(patientId) ?? Promise.resolve();
  const next = prev.then(async () => {
    const t0 = Date.now();
    const lap = (what: string) => console.log(`[packet] ${patientId} ${what} at ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    await Promise.all(docs.map((d) => withClock(d.arrivedAt, () => validateDocument(d.id, actor)).catch((e) => console.error("[packet] validate", d.id, e))));
    if (filePages) {
      const store = getStore();
      for (const d of docs) {
        const row = await store.getDocument(d.id);
        if (!row) continue;
        const doc = row.document;
        const keep = doc.issues.filter((i) => !(i.kind === "incomplete" && pagesCheckedAtFileLevel(doc.text, i.message, filePages)));
        if (keep.length !== doc.issues.length) await store.updateDocument(d.id, { ...doc, issues: keep });
      }
    }
    lap("checked");
    for (const d of docs) {
      try {
        await withClock(d.arrivedAt, async () => {
          await confirmDocument(d.id, { patientId }, actor, { runPipeline: "deferred" });
          await processDocument(d.id);
        });
        lap(`read ${d.id}`);
      } catch (e) {
        console.error("[packet] processing failed", d.id, e);
      }
    }
    await rulesPass(patientId, "packet import: rules as of today");
    lap("done");
  });
  running.set(patientId, next);
  return next;
}
