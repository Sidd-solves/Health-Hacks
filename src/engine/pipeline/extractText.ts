/**
 * Text extraction for uploads. Allowlisted types only. PDFs: per-page text via
 * unpdf; pages with no extractable text become `unreadable` issues with page
 * numbers (scanned pages are NOT silently guessed; OCR is not available in the
 * hackathon build). Images: no OCR -> the document is flagged unreadable.
 * FHIR JSON: flattened to readable text with resource type and ids kept.
 */
import type { DocumentIssue } from "@/shared/types";
import { CONFIG } from "../config";
import { EngineError } from "../errors";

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
    pages.forEach((p, i) => {
      const t = p.trim();
      if (t.replace(/\s/g, "").length < 20) issues.push({ kind: "unreadable", message: `Page ${i + 1} has no readable text layer (scanned image?). OCR is not available; check the original.`, page: i + 1 });
      parts.push(`--- Page ${i + 1} ---\n${t}`);
    });
    return { text: parts.join("\n\n"), issues, mimeType: type };
  }

  // Images: no OCR in this build. Record an honest issue rather than guessing.
  return {
    text: `[Image upload: ${filename || "image"}. No text could be extracted (OCR not available in this build).]`,
    issues: [{ kind: "unreadable", message: "Image file: text extraction (OCR) is not available, so its content cannot be analyzed. Upload a text or PDF version." }],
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
