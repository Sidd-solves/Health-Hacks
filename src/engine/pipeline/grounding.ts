/**
 * Grounding helpers used by every post-check. Model text is never trusted on
 * its own: dates must be real calendar dates whose parts appear in the quoted
 * words; labels/descriptions must be made of words from the cited sentence;
 * status and timing are re-derived from the located text.
 */
import type { Citation, Duration } from "@/shared/types";

// ---------------- dates ----------------

/** Real calendar date check for YYYY-MM-DD. */
export function isRealDate(ymd: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000 || y > 9999 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/**
 * Normalize a model-supplied date to a contract ISODate, or undefined.
 * Accepts "2026-09-20", "2026-09-20T10:30", "2026-09-20 10:30", trailing words
 * ("2026-09-01 (approx)") are dropped; impossible dates are rejected.
 */
export function normalizeIsoDate(s: string | null | undefined): string | undefined {
  if (!s) return undefined;
  const m = /^\s*(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m || !isRealDate(m[1])) return undefined;
  if (!m[2]) return m[1];
  const [hh, mm] = m[2].split(":").map(Number);
  if (hh > 23 || mm > 59) return m[1];
  return `${m[1]}T${m[2]}:${m[3] ?? "00"}`;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Does the quoted text actually contain this date (any common format)? */
export function dateAppearsIn(iso: string, quote: string): boolean {
  const ymd = iso.slice(0, 10);
  if (!isRealDate(ymd)) return false;
  const [y, m, d] = ymd.split("-");
  const q = quote.toLowerCase();
  const nm = Number(m);
  const nd = Number(d);
  const forms = [
    ymd,
    `${m}/${d}/${y}`,
    `${nm}/${nd}/${y}`,
    `${m}-${d}-${y}`,
    `${nm}/${nd}/${y.slice(2)}`,
    `${m}/${d}/${y.slice(2)}`,
    `${d}.${m}.${y}`,
    `${y}/${m}/${d}`,
  ];
  if (forms.some((f) => q.includes(f))) return true;
  const mon = MONTH_NAMES[nm - 1];
  // "Mar 9, 2026", "9 March 2026", "March 9 2026"
  return q.includes(y) && q.includes(mon) && new RegExp(`(^|\\D)0?${nd}(\\D|$)`).test(q);
}

// ---------------- sentences ----------------

/** The sentence (or line) containing [start, end) in text. */
export function sentenceAround(text: string, start: number, end: number): { start: number; end: number; text: string } {
  let s = start;
  while (s > 0 && !/[.\n!?]/.test(text[s - 1])) s--;
  let e = end;
  // A quote that already ends its sentence must not swallow the next one.
  if (e > start && /[.!?]/.test(text[e - 1])) return { start: s, end: e, text: text.slice(s, e) };
  while (e < text.length && !/[.\n!?]/.test(text[e])) e++;
  if (e < text.length && text[e] !== "\n") e++;
  return { start: s, end: e, text: text.slice(s, e) };
}

export function citationContext(c: Citation, text: string) {
  return sentenceAround(text, c.start, c.end);
}

// ---------------- grounded labels ----------------

const STOP = new Set(
  "a an the of for to in on at by with and or no not is are was were be been this that these those as from into per vs via its it his her their patient pt follow up followup".split(" "),
);
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .split(" ")
    .map((w) => w.replace(/\.$/, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));

/**
 * A model label/description is accepted only if (nearly) all its content words
 * come from the cited context. Otherwise the document's own words are used.
 */
export function groundLabel(label: string, context: string, fallback: string): { text: string; grounded: boolean } {
  const ctx = new Set(words(context));
  const w = words(label);
  if (!w.length) return { text: fallback, grounded: false };
  const missing = w.filter((x) => !ctx.has(x) && !ctx.has(x.replace(/s$/, "")) && !ctx.has(`${x}s`));
  // Allow at most one connective/paraphrase word for short labels.
  if (missing.length === 0 || (missing.length === 1 && w.length >= 4)) return { text: label, grounded: true };
  return { text: fallback.trim().replace(/\s+/g, " ").slice(0, 200), grounded: false };
}

// ---------------- negation ----------------

const NEG = /\b(no|not|never|denies|denied|without|negative for|ruled out|free of|absence of)\b/i;

/** Is the quoted phrase negated in its sentence (e.g. "never diagnosed with X")? */
export function negatedInContext(quote: string, context: string): boolean {
  const idx = context.toLowerCase().indexOf(quote.toLowerCase().slice(0, 30));
  const before = idx > 0 ? context.slice(Math.max(0, idx - 40), idx) : "";
  return NEG.test(before) && !NEG.test(quote);
}

// ---------------- timing words ----------------

const UNIT: Record<string, Duration["unit"]> = { day: "days", days: "days", week: "weeks", weeks: "weeks", wk: "weeks", wks: "weeks", month: "months", months: "months", mo: "months", mos: "months", year: "years", years: "years", yr: "years", yrs: "years" };
const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, twenty: 20, twenty4: 24 };
const num = (s: string) => (s in NUM_WORDS ? NUM_WORDS[s] : Number(s));

/** Deterministically parse "6-12 months", "in 3 months", "within 4 to 6 weeks", "one year". */
export function parseTimingWords(w: string): { min: Duration; max?: Duration } | null {
  const t = w.toLowerCase().replace(/–|—/g, "-");
  const N = "(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|twenty)";
  const U = "(days?|weeks?|wks?|months?|mos?|years?|yrs?)";
  const range = new RegExp(`${N}\\s*(?:-|to|or)\\s*${N}\\s*${U}`).exec(t);
  if (range) {
    const unit = UNIT[range[3]];
    const a = num(range[1]);
    const b = num(range[2]);
    if (!unit || !(a > 0) || !(b > 0)) return null;
    return b > a ? { min: { value: a, unit }, max: { value: b, unit } } : { min: { value: a, unit } };
  }
  const single = new RegExp(`${N}\\s*-?\\s*${U}`).exec(t);
  if (single) {
    const unit = UNIT[single[2]];
    const a = num(single[1]);
    if (!unit || !(a > 0)) return null;
    return { min: { value: a, unit } };
  }
  return null;
}

/** Do two spans overlap or sit within `gap` characters of each other? */
export function near(a: { start: number; end: number }, b: { start: number; end: number }, gap = 0): boolean {
  return a.start <= b.end + gap && b.start <= a.end + gap;
}
