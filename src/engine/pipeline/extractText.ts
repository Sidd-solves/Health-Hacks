/**
 * Text extraction for uploads. Allowlisted types only. PDFs: per-page text via
 * unpdf; pages with no extractable text become `unreadable` issues with page
 * numbers. Scanned pages and images are transcribed word for word by Claude vision
 * (vision.ts), marked as an AI transcription for a person to check; with no live AI
 * and no recording they are flagged unreadable, never guessed.
 * FHIR JSON: flattened to readable text with resource type and ids kept.
 */
import type { DocumentIssue } from "@/shared/types";
import { CONFIG } from "../config";
import { EngineError } from "../errors";
import { transcribeScan, type Transcription } from "./vision";

const VISION_NOTE = "[Text read from a scan by AI (Claude vision), word for word. Check it against the original before confirming.]";

/** Issues for an AI transcription: always marked, and flagged when much of it could not be read. */
function visionIssues(t: Transcription, page?: number): DocumentIssue[] {
  const out: DocumentIssue[] = [{ kind: "other", message: "Read from a scan by AI (vision). Check the text against the original image before confirming.", ...(page ? { page } : {}) }];
  if (!t.text) out.push({ kind: "unreadable", message: "The scan has no readable text, even for AI vision. Check the original.", ...(page ? { page } : {}) });
  else if (t.illegibleShare > 0.04) out.push({ kind: "incomplete", message: `Parts of the scan could not be read (${Math.round(t.illegibleShare * 100)}% of words marked illegible). Check the original before relying on it.` });
  return out;
}

export interface Extracted {
  text: string;
  issues: DocumentIssue[];
  mimeType: string;
}

export async function extractText(bytes: Uint8Array, mimeType: string, filename = ""): Promise<Extracted> {
  const type = mimeType || guessType(filename);
  if (!(CONFIG.upload.allowedMimeTypes as readonly string[]).includes(type))
    throw new EngineError("validation_error", `File type ${type || "unknown"} is not supported. Allowed: PDF, plain text, JSON/FHIR, PNG, JPEG.`);
  if (bytes.byteLength > CONFIG.upload.maxBytes) throw new EngineError("validation_error", `File is too large (max ${CONFIG.upload.maxBytes / 1024 / 1024} MB).`);
  if (bytes.byteLength === 0) throw new EngineError("validation_error", "The file is empty.");

  if (type === "text/plain") return { text: decode(bytes), issues: [], mimeType: type };

  if (type === "application/json" || type === "application/fhir+json") {
    let json: unknown;
    try {
      json = JSON.parse(decode(bytes));
    } catch {
      throw new EngineError("validation_error", "The JSON file could not be parsed.");
    }
    return { text: flattenFhir(json), issues: [], mimeType: type };
  }

  if (type === "application/pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    let pages: string[];
    try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const res = await pdfText(pdf, { mergePages: false });
      pages = Array.isArray(res.text) ? res.text : [String(res.text)];
    } catch {
      throw new EngineError("validation_error", "The PDF could not be read (damaged or encrypted).");
    }
    const issues: DocumentIssue[] = [];
    const parts: string[] = [];
    const scanned = pages.map((p) => p.trim().replace(/\s/g, "").length < 20);
    // Scanned PDF (no text layer on some page): Claude vision transcribes the whole file word for word.
    // Vision reads short scanned files whole; a long one is flagged to split, never silently half-read.
    if (scanned.some(Boolean) && pages.length > CONFIG.upload.maxVisionPages)
      issues.push({ kind: "incomplete", message: `This scanned PDF has ${pages.length} pages; AI scan reading handles up to ${CONFIG.upload.maxVisionPages}. Split it into smaller files so every page is read.` });
    if (scanned.some(Boolean) && pages.length <= CONFIG.upload.maxVisionPages) {
      const t = await transcribeScan(bytes, type).catch(() => null);
      if (t) return { text: t.text ? `${VISION_NOTE}\n\n${t.text}` : "", issues: visionIssues(t), mimeType: type };
    }
    pages.forEach((p, i) => {
      const t = p.trim();
      if (scanned[i]) issues.push({ kind: "unreadable", message: `Page ${i + 1} has no readable text layer (scanned image?). AI reading of scans is off in this preview; check the original.`, page: i + 1 });
      parts.push(`--- Page ${i + 1} ---\n${t}`);
    });
    return { text: parts.join("\n\n"), issues, mimeType: type };
  }

  // Images (photos, scans): Claude vision transcribes them word for word when live AI or a recording is available.
  const t = await transcribeScan(bytes, type).catch(() => null);
  if (t) return { text: t.text ? `${VISION_NOTE}\n\n${t.text}` : `[Image upload: ${filename || "image"}. No readable text.]`, issues: visionIssues(t), mimeType: type };
  return {
    text: `[Image upload: ${filename || "image"}. No text could be extracted (AI reading of scans is off in this preview).]`,
    issues: [{ kind: "unreadable", message: "Image file: AI reading of scans is off in this preview, so its content cannot be analyzed yet. Upload a text or PDF version, or retry when live AI is on." }],
    mimeType: type,
  };
}

function decode(bytes: Uint8Array) {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
}

function guessType(name: string) {
  const ext = name.toLowerCase().split(".").pop();
  return ({ txt: "text/plain", pdf: "application/pdf", json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" } as Record<string, string>)[ext ?? ""] ?? "";
}

/** Readable text from a FHIR resource or Bundle (keeps resourceType and ids for traceability). */
export function flattenFhir(json: unknown, depth = 0): string {
  if (depth > 6) return "";
  if (Array.isArray(json)) return json.map((x) => flattenFhir(x, depth + 1)).filter(Boolean).join("\n");
  if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    if (o.resourceType === "Bundle" && Array.isArray(o.entry))
      return (o.entry as { resource?: unknown }[]).map((e) => flattenFhir(e.resource, depth + 1)).join("\n\n");
    const lines: string[] = [];
    if (o.resourceType) lines.push(`${o.resourceType}${o.id ? ` ${o.id}` : ""}`);
    for (const [k, v] of Object.entries(o)) {
      if (k === "resourceType" || k === "id" || k === "meta") continue;
      if (k === "text" && v && typeof v === "object" && "div" in (v as object)) {
        lines.push(String((v as { div: string }).div).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
        continue;
      }
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") lines.push(`${k}: ${v}`);
      else {
        const inner = flattenFhir(v, depth + 1);
        if (inner) lines.push(`${k}: ${inner.replace(/\n/g, "; ")}`);
      }
    }
    return lines.join("\n");
  }
  return json == null ? "" : String(json);
}
