/**
 * Citation locator (R2). The model returns VERBATIM quotes; this code finds
 * them in the document and computes offsets. The model never supplies offsets.
 *
 * Strategy, in order:
 *  1. exact substring
 *  2. whitespace/quote/dash-normalized match, mapped back to original offsets
 *  3. fuzzy sliding-window match (similarity >= threshold), snapped to the
 *     best-scoring original span
 * The returned citation ALWAYS satisfies quote === text.slice(start, end): the
 * quote is re-read from the document, so a paraphrase can never be displayed.
 */
import type { Citation } from "@/shared/types";
import { CONFIG } from "../config";

export type LocateMethod = "exact" | "normalized" | "fuzzy";

export interface Located {
  citation: Citation;
  method: LocateMethod;
  similarity: number;
}

const CHAR_MAP: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "−": "-",
  " ": " ",
};

/** Normalize and keep a map from normalized index -> original index. */
function normalizeWithMap(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < text.length; i++) {
    let ch = CHAR_MAP[text[i]] ?? text[i];
    if (/\s/.test(ch)) {
      if (prevSpace) continue;
      ch = " ";
      prevSpace = true;
    } else prevSpace = false;
    norm += ch.toLowerCase();
    map.push(i);
  }
  return { norm, map };
}

function normalize(s: string): string {
  return normalizeWithMap(s).norm.trim();
}

/** Levenshtein-based similarity in [0,1] (bounded, fine for quote-sized strings). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const prev = new Array(b.length + 1);
  const cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

function trimSpan(text: string, start: number, end: number): [number, number] {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return [start, end];
}

export function locateQuote(
  documentId: string,
  text: string,
  quote: string,
  opts: { threshold?: number; hint?: number; exactOnly?: boolean } = {},
): Located | null {
  const q = quote.trim();
  if (q.length < 3 || q.length > 2000) return null;

  // 1. exact (prefer the occurrence nearest the hint)
  let idx = text.indexOf(q);
  if (idx >= 0) {
    if (opts.hint !== undefined) {
      let best = idx;
      for (let k = idx; k >= 0; k = text.indexOf(q, k + 1)) {
        if (Math.abs(k - opts.hint) < Math.abs(best - opts.hint)) best = k;
      }
      idx = best;
    }
    return { citation: { documentId, start: idx, end: idx + q.length, quote: q }, method: "exact", similarity: 1 };
  }

  // 2. normalized
  const { norm, map } = normalizeWithMap(text);
  const nq = normalize(q);
  const nIdx = norm.indexOf(nq);
  if (nIdx >= 0) {
    const start = map[nIdx];
    const end = map[nIdx + nq.length - 1] + 1;
    const [s, e] = trimSpan(text, start, end);
    return { citation: { documentId, start: s, end: e, quote: text.slice(s, e) }, method: "normalized", similarity: 1 };
  }

  // 3. fuzzy match, anchored on exact 8-char seeds of the quote (fast on long documents).
  if (opts.exactOnly) return null;
  const threshold = opts.threshold ?? CONFIG.citationFuzzyThreshold;
  if (nq.length < 12 || nq.length > 600) return null; // too short to be safe / too long to be a quote
  const SEED = 8;
  const candidates = new Set<number>();
  for (let k = 0; k + SEED <= nq.length && candidates.size < 200; k += Math.max(1, Math.floor(SEED / 2))) {
    const seed = nq.slice(k, k + SEED);
    for (let p = norm.indexOf(seed); p >= 0 && candidates.size < 200; p = norm.indexOf(seed, p + 1)) {
      const startGuess = p - k;
      if (startGuess >= -SEED && startGuess < norm.length) candidates.add(Math.max(0, startGuess));
    }
  }
  if (!candidates.size) return null;
  const maxDist = Math.floor(nq.length * (1 - threshold));
  let best = { score: 0, i: -1, len: 0 };
  for (const c0 of candidates) {
    for (let shift = -maxDist; shift <= maxDist; shift++) {
      const i = c0 + shift;
      if (i < 0) continue;
      for (const len of [nq.length - maxDist, nq.length, nq.length + maxDist]) {
        if (len <= 0 || i + len > norm.length) continue;
        const d = boundedDistance(nq, norm.slice(i, i + len), maxDist);
        if (d < 0) continue;
        const s = 1 - d / Math.max(nq.length, len);
        if (s > best.score) best = { score: s, i, len };
      }
    }
  }
  if (best.score >= threshold && best.i >= 0) {
    const start = map[best.i];
    const end = map[Math.min(best.i + best.len, map.length) - 1] + 1;
    const [s, e] = trimSpan(text, start, end);
    return { citation: { documentId, start: s, end: e, quote: text.slice(s, e) }, method: "fuzzy", similarity: best.score };
  }
  return null;
}

/** Banded Levenshtein distance; returns -1 if it exceeds `max`. O(n * max). */
export function boundedDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return -1;
  const INF = max + 1;
  let prev = new Array(b.length + 1).fill(INF);
  for (let j = 0; j <= Math.min(b.length, max); j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(INF);
    if (i <= max) cur[0] = i;
    const lo = Math.max(1, i - max);
    const hi = Math.min(b.length, i + max);
    let rowMin = cur[0];
    for (let j = lo; j <= hi; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return -1;
    prev = cur;
  }
  return prev[b.length] > max ? -1 : prev[b.length];
}

/** R2 invariant check used by post-checks, tests and the API boundary. */
export function isExactCitation(c: Citation, docs: Map<string, string>): boolean {
  const text = docs.get(c.documentId);
  return text !== undefined && c.start >= 0 && c.end > c.start && c.end <= text.length && text.slice(c.start, c.end) === c.quote;
}
