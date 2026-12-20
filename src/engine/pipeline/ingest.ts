/**
 * Ingest: receive -> hash -> dedupe -> validate -> issues ->
 * awaiting_confirmation. Nothing is silently guessed: missing dates, uncertain
 * patient matches, unreadable text and embedded instructions all become
 * visible DocumentIssues. A document joins a case only after a person confirms
 * it (or, for seeded fictional history, the labeled demo seed confirms it).
 */
import type { Actor, DataSource, Document, DocumentIssue, DocumentType } from "@/shared/types";
import { getStore } from "../db";
import { now } from "../clock";
import { newId, sha256 } from "../ids";
import { CONFIG } from "../config";
import { EngineError } from "../errors";
import { appendEvents } from "../events/append";
import { detectInjection } from "./injection";
import { locateQuote } from "./citations";
import { findNearDuplicate } from "../rules/dedupe";
import { dateAppearsIn, normalizeIsoDate } from "./grounding";
import { runValidateInput, type ValidateOutput } from "./steps/validateInput";

export interface IngestInput {
  text: string;
  /** Deterministic id (fixtures), so re-seeding yields identical prompts and cache hits. */
  id?: string;
  patientId?: string | null;
  type?: DocumentType;
  title?: string;
  author?: string;
  organization?: string;
  occurredAt?: string;
  documentedAt?: string;
  availableAt?: string;
  sourceName?: string;
  sourceStatus?: DataSource["status"];
  mimeType?: string;
  amends?: string;
  /** Issues found while extracting text (e.g. unreadable PDF pages). */
  extractionIssues?: DocumentIssue[];
  actor: Actor;
}

/** Share of characters that are not letters/digits/punctuation/whitespace. */
export function garbageRatio(text: string): number {
  const sample = stripInvisible(text).replace(/FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT/g, "");
  const words = sample.split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  // A "garbage" token mixes symbols into letters, or is a Latin-letter run with no vowels (OCR noise).
  const bad = words.filter((w) => {
    if (w.length <= 2) return false;
    if (/[^\p{L}\p{N}\p{M}.,:;()/%'"\-+<>=#&?!*\[\]°]/u.test(w)) return true;
    const latin = /^[A-Za-z]+$/.test(w);
    return latin && w.length > 3 && !/[aeiouy]/i.test(w);
  }).length;
  return bad / words.length;
}

/** Zero-width and other invisible formatting characters (kept in stored text, ignored for checks). */
export function stripInvisible(text: string): string {
  return text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, "");
}

/** Text normalized for safety screening: NFKC (full-width -> ASCII) and no invisible characters. */
export function screeningText(text: string): string {
  return stripInvisible(text.normalize("NFKC"));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Deterministic patient check: exact (normalized) name AND DOB, or it's uncertain. */
export function matchPatient(
  text: string,
  candidate: { name: string; dob: string } | null,
  claimed: { name: string | null; dob: string | null },
  docType?: string,
): { match: "exact" | "mismatch" | "no_identifiers"; detail: string } {
  if (!candidate) return { match: "no_identifiers", detail: "No patient selected" };
  const [y, m, d] = candidate.dob.split("-");
  const dobForms = [
    candidate.dob,
    `${m}/${d}/${y}`,
    `${Number(m)}/${Number(d)}/${y}`,
    `${m}-${d}-${y}`,
    `${m}/${d}/${y.slice(2)}`,
    `${Number(m)}/${Number(d)}/${y.slice(2)}`,
  ];
  const textHasDob = dobForms.some((f) => text.includes(f));
  const parts = candidate.name.split(/\s+/).map(norm).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  // Accents folded ("José" = "Jose"); a compound surname may be written with a hyphen, a space or
  // nothing between its parts ("Quintero-Vega" = "QUINTERO VEGA" = "Quinterovega").
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const plain = fold(stripInvisible(text));
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`);
  const rawParts = candidate.name.trim().split(/\s+/);
  const namePattern = (raw: string) =>
    fold(raw)
      .split(/[-\s']+/)
      .map((p) => p.replace(/[^a-z]/g, ""))
      .filter(Boolean)
      .map(esc)
      .join("[\\s'-]?");
  const firstPat = namePattern(rawParts[0] ?? "");
  const lastPat = namePattern(rawParts[rawParts.length - 1] ?? "");
  const textHasName =
    parts.length >= 2 &&
    (new RegExp(`\\b${firstPat}\\b[\\s\\w.'-]{0,25}?\\b${lastPat}\\b`).test(plain) || new RegExp(`\\b${lastPat}\\s*,\\s*${firstPat}\\b`).test(plain));
  // Any DOB-looking date in the header that is not this patient's DOB is a mismatch signal.
  const otherDob = /\b(dob|d\.o\.b\.?|date of birth|born)\b[^\n]{0,15}?(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(text);
  const dobConflict = otherDob ? !dobForms.includes(otherDob[2]) : false;
  const claimedName = claimed.name ? norm(claimed.name) : null;
  const claimedDob = claimed.dob;
  const nameMismatch = claimedName !== null && !(claimedName.includes(first) && claimedName.includes(last));
  const dobMismatch = claimedDob !== null && claimedDob.slice(0, 10) !== candidate.dob;
  if (nameMismatch || dobMismatch || dobConflict)
    return { match: "mismatch", detail: `Document names ${claimed.name ?? "?"} (DOB ${claimedDob ?? "?"}); selected patient is ${candidate.name} (DOB ${candidate.dob})` };
  if (textHasName && textHasDob) return { match: "exact", detail: "Name and date of birth match" };
  // Portal messages come from the patient's own authenticated account; the name is enough.
  if (docType === "patient_message" && textHasName && !textHasDob && !otherDob) return { match: "exact", detail: "Sent from the patient's portal account; name matches" };
  if (!claimed.name && !claimed.dob && !textHasName && !textHasDob) return { match: "no_identifiers", detail: "Document has no patient identifiers" };
  return { match: "mismatch", detail: "Only partial identifiers match (name or DOB missing/different)" };
}

/** Receive + validate in one call (seed, tests, inject). */
export async function ingestDocument(input: IngestInput): Promise<Document> {
  const doc = await receiveDocument(input);
  return validateDocument(doc.id, input.actor);
}

/**
 * Phase 1 (fast, synchronous with the request): size/empty checks, hash,
 * exact-duplicate rejection, insert with status "received".
 */
export async function receiveDocument(input: Omit<IngestInput, "actor"> & { actor?: Actor }): Promise<Document> {
  const store = getStore();
  const text = (input.text ?? "").replace(/\r\n/g, "\n");
  if (!stripInvisible(text).trim()) throw new EngineError("validation_error", "The document is empty; nothing to import.");
  if (text.length > CONFIG.upload.maxTextChars)
    throw new EngineError("validation_error", `The document is too long (${text.length} characters; limit ${CONFIG.upload.maxTextChars}).`);

  const receivedAt = await now();
  const id = input.id ?? newId("document");
  const contentHash = sha256(text.trim());
  const patient = input.patientId ? await store.getPatient(input.patientId) : null;
  if (input.patientId && !patient) throw new EngineError("not_found", `Patient ${input.patientId} was not found`);

  const doc: Document = {
    id,
    patientId: input.patientId ?? null,
    type: input.type ?? "outside_record",
    title: input.title?.trim() || "Untitled document",
    source: { name: input.sourceName ?? "Manual upload", status: input.sourceStatus ?? "demo_data", lastRefreshedAt: receivedAt },
    text,
    receivedAt,
    status: "received",
    issues: [...(input.extractionIssues ?? [])],
    fictional: true,
  };
  if (input.author) doc.author = input.author;
  if (input.organization) doc.organization = input.organization;
  if (input.occurredAt) doc.occurredAt = input.occurredAt;
  if (input.documentedAt) doc.documentedAt = input.documentedAt;
  if (input.availableAt) doc.availableAt = input.availableAt;
  if (input.amends) {
    // The amended document must exist, belong to the same patient, and be the same kind of record.
    const target = await store.getDocument(input.amends);
    // A missing or other-patient target is refused outright (never link across patients).
    if (!target || !target.document.patientId || target.document.patientId !== (input.patientId ?? null))
      throw new EngineError("validation_error", "The document this upload says it amends does not exist for this patient.");
    if (target.document.type === doc.type) doc.amends = input.amends;
    else doc.issues.push({ kind: "other", message: "This upload says it amends another document, but that document is not a matching record for this patient; the link was not applied.", field: "amends" });
  }

  const inserted = await store.insertDocument({ document: doc, contentHash, createdAt: receivedAt, mimeType: input.mimeType });
  if (!inserted.inserted) {
    // Only reveal the existing id when it belongs to the same patient (no cross-patient leak).
    const existing = await store.getDocument(inserted.existingId);
    const same = existing && existing.document.patientId === (input.patientId ?? null);
    throw new EngineError("conflict", "This exact document was already imported.", same ? { existingDocumentId: inserted.existingId } : undefined);
  }

  return doc;
}

/**
 * Phase 2 (after the response): deterministic checks + the validate_input AI
 * step, then awaiting_confirmation / needs_attention. Never throws for a
 * model failure; the failure becomes a visible issue.
 */
export async function validateDocument(id: string, actor: Actor): Promise<Document> {
  try {
    return await validateDocumentInner(id, actor);
  } catch (e) {
    // Never leave a document stuck in "validating": surface the failure as a visible issue.
    const store = getStore();
    const row = await store.getDocument(id);
    if (!row) throw e;
    const doc = row.document;
    if (doc.status === "validating" || doc.status === "received") {
      doc.status = "needs_attention";
      doc.issues.push({ kind: "other", message: `Validation did not complete (${e instanceof Error ? e.message : String(e)}). Review manually.` });
      await store.updateDocument(id, doc);
    }
    return doc;
  }
}

const validating = new Set<string>();

async function validateDocumentInner(id: string, actor: Actor): Promise<Document> {
  const store = getStore();
  // One validation per document at a time (concurrent after() / retries).
  if (validating.has(id)) return (await store.getDocument(id))!.document;
  validating.add(id);
  try {
    return await validateOnce(id, actor);
  } finally {
    validating.delete(id);
  }
}

async function validateOnce(id: string, actor: Actor): Promise<Document> {
  const store = getStore();
  const row = await store.getDocument(id);
  if (!row) throw new EngineError("not_found", `Document ${id} was not found`);
  const doc = row.document;
  if (doc.status !== "received") return doc; // already validated (idempotent)
  const text = doc.text;
  const patient = doc.patientId ? await store.getPatient(doc.patientId) : null;
  doc.status = "validating";
  await store.updateDocument(id, doc);

  // ---- Deterministic checks ----
  if (garbageRatio(text) > CONFIG.garbageRatioThreshold)
    doc.issues.push({ kind: "unreadable", message: "Most of the text is unreadable (OCR noise). Do not rely on it without the original." });
  for (const hit of dedupeHits(detectInjection(screeningText(text))))
    doc.issues.push({ kind: "embedded_instructions_ignored", message: `Text that looks like instructions to software was found and ignored: "${hit.excerpt.trim().slice(0, 120)}"` });
  if (patient) {
    const others = (await store.listDocuments({ patientId: patient.id })).filter((r) => r.document.id !== id);
    const dup = findNearDuplicate(text, others.map((r) => ({ id: r.document.id, text: r.document.text })));
    if (dup) doc.issues.push({ kind: "duplicate_suspected", message: `Nearly identical to document ${dup.id} (${Math.round(dup.score * 100)}% overlap).`, field: dup.id });
  }

  // ---- Model validation (real AIRun); failure is visible, never fatal ----
  let v: ValidateOutput | null = null;
  try {
    v = (await runValidateInput(doc, { patientId: doc.patientId ?? "_intake", trigger: `document.received ${id}` })).output;
  } catch (e) {
    {
      const msg = e instanceof Error ? e.message : String(e);
      const off = /no recorded response|no model credentials|credit balance|budget reached/i.test(msg);
      const broke = /budget reached/i.test(msg);
      doc.issues.push({
        kind: "other",
        message: broke
          ? "Saved, not read: this deployment's live AI spending limit is reached, so Claude was not called. Nothing was guessed; the deterministic checks below still ran. It will be read when the limit is raised (retry then)."
          : off
          ? "Not analyzed yet: live AI is off in this preview, so this new document is held. The deterministic checks below still ran. It will be read when live analysis is on (re-upload or retry then)."
          : `AI check failed (${msg.slice(0, 160)}). The deterministic checks below still ran; retry the upload to analyze it.`,
      });
    }
  }
  if (v) applyValidation(doc, v);

  // ---- Patient match (deterministic, exact or uncertain) ----
  const claimed = { name: v?.patient_name ?? null, dob: v?.patient_dob ?? null };
  if (patient) {
    const m = matchPatient(text, patient, claimed, doc.type);
    if (m.match === "mismatch") {
      doc.issues.push({ kind: "patient_match_uncertain", message: `Patient match uncertain: ${m.detail}. Confirm the patient before this joins a case.`, field: "patientId" });
      doc.patientId = null;
    } else if (m.match === "no_identifiers" && doc.type !== "patient_message") {
      doc.issues.push({ kind: "patient_match_uncertain", message: "The document has no patient name/DOB; confirm it belongs to this patient.", field: "patientId" });
    }
  } else {
    doc.issues.push({ kind: "patient_match_uncertain", message: "No patient selected; choose the patient before this joins a case.", field: "patientId" });
  }

  // ---- Missing metadata stays missing (R4/R5) ----
  if (!doc.occurredAt) doc.issues.push({ kind: "date_missing", message: "When this happened is not documented.", field: "occurredAt" });
  if (!doc.author) doc.issues.push({ kind: "author_missing", message: "Author not documented.", field: "author" });
  if (doc.occurredAt && doc.occurredAt.slice(0, 10) < "1900-01-01") doc.issues.push({ kind: "other", message: "Implausible date.", field: "occurredAt" });
  if (doc.occurredAt && doc.occurredAt.slice(0, 10) > doc.receivedAt.slice(0, 10))
    doc.issues.push({ kind: "other", message: "The document says it happened after it was received.", field: "occurredAt" });

  const blocking = doc.issues.some((i) => i.kind === "unreadable" || i.kind === "patient_match_uncertain");
  doc.status = blocking ? "needs_attention" : "awaiting_confirmation";
  await store.updateDocument(id, doc);

  if (doc.patientId) {
    await appendEvents([
      { patientId: doc.patientId, type: "document.received", actor, payload: { document: doc }, effectiveAt: doc.occurredAt },
    ]);
  }
  return doc;
}

function dedupeHits<T extends { start: number; end: number }>(hits: T[]): T[] {
  const out: T[] = [];
  for (const h of hits) if (!out.some((o) => h.start < o.end && o.start < h.end)) out.push(h);
  return out;
}

/** Fill only what the uploader did not provide, and only with dates the text actually contains. */
function applyValidation(doc: Document, v: ValidateOutput) {
  const quoted = (q: string | null) => (q ? locateQuote(doc.id, doc.text, q) : null);
  const setDate = (field: "occurredAt" | "documentedAt" | "availableAt", d: { date: string | null; quote: string | null }) => {
    if (doc[field]) return;
    const date = normalizeIsoDate(d.date);
    const q = quoted(d.quote);
    if (date && q && dateAppearsIn(date, q.citation.quote)) doc[field] = date;
  };
  setDate("occurredAt", v.occurred);
  setDate("documentedAt", v.documented);
  setDate("availableAt", v.available);
  if (!doc.author && v.author && quoted(v.author_quote)) doc.author = v.author;
  if (!doc.organization && v.organization && quoted(v.organization_quote)) doc.organization = v.organization;
  if (doc.type === "outside_record" && v.detected_type !== "unknown" && v.detected_type !== "outside_record") {
    // Keep the uploader's/source's classification as outside_record, but note what it looks like.
    doc.issues.push({ kind: "other", message: `Looks like a ${v.detected_type.replace(/_/g, " ")}; confirm the type.`, field: "type" });
  }
  if (v.readability === "unreadable" && !doc.issues.some((i) => i.kind === "unreadable"))
    doc.issues.push({ kind: "unreadable", message: `Unreadable: ${v.unreadable_reason ?? "most text is illegible"}.` });
  if (v.readability === "partly_unreadable")
    doc.issues.push({ kind: "unreadable", message: `Partly unreadable: ${v.unreadable_reason ?? "some passages are illegible"}.` });
  if (v.incomplete) doc.issues.push({ kind: "incomplete", message: `Document looks incomplete: ${v.incomplete_reason ?? "missing pages or sections"}.` });
  for (const e of v.embedded_instructions) {
    const l = quoted(e.quote);
    if (l && !doc.issues.some((i) => i.kind === "embedded_instructions_ignored" && i.message.includes(l.citation.quote.slice(0, 40))))
      doc.issues.push({ kind: "embedded_instructions_ignored", message: `Text that looks like instructions to software was found and ignored: "${l.citation.quote.slice(0, 120)}"` });
  }
}
