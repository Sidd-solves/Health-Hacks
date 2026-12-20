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

const MONTHS = [
  ["jan", "january"],
  ["feb", "february"],
  ["mar", "march"],
  ["apr", "april"],
  ["may", "may"],
  ["jun", "june"],
  ["jul", "july"],
  ["aug", "august"],
  ["sep", "sept", "september"],
  ["oct", "october"],
  ["nov", "november"],
  ["dec", "december"],
];

/**
 * Does the text contain this exact calendar date, written in a recognizable
 * format? Every format is anchored at word boundaries and the day sits next to
 * its month: "may" the verb or "dec" in "decreased" never count.
 */
export function dateAppearsIn(iso: string, text: string, opts: { impliedYear?: string } = {}): boolean {
  const ymd = iso.slice(0, 10);
  if (!isRealDate(ymd)) return false;
  const [y, m, d] = ymd.split("-");
  const nm = Number(m);
  const nd = Number(d);
  const y2 = y.slice(2);
  const t = text.toLowerCase();
  const D = `0?${nd}`;
  const M = `0?${nm}`;
  const sep = "[/\\-.]";
  const numeric = [
    `\\b${y}-${M}-${D}\\b`, // 2026-03-09 / 2026-3-9
    `\\b${M}${sep}${D}${sep}(${y}|${y2})\\b`, // 03/09/2026, 3-9-26
    `\\b${y}/${M}/${D}\\b`,
  ];
  if (numeric.some((r) => new RegExp(r).test(t))) return true;
  // "6/2" with no year: only when the document's own date supplies that year.
  if (opts.impliedYear === y && new RegExp(`(^|[^\\d/])${M}/${D}(?![\\d/])`).test(t)) return true;
  const names = MONTHS[nm - 1].map((n) => n.replace(".", "\\.")).join("|");
  const ord = "(st|nd|rd|th)?";
  const named = [
    `\\b(${names})\\.?\\s+${D}${ord},?\\s+${y}\\b`, // March 9, 2026 / Mar. 9th 2026
    `\\b${D}${ord}[\\s-]+(${names})\\.?[\\s,-]+${y}\\b`, // 9 March 2026 / 09-Mar-2026
  ];
  return named.some((r) => new RegExp(r).test(t));
}

// ---------------- sentences ----------------

const ABBREV = /\b(dr|mr|mrs|ms|pt|approx|vs|no|st|e\.g|i\.e|cf|fig|ser|img)\.$/i;

/** Is the period at `i` a real sentence end (not a decimal, initial or abbreviation)? */
function isSentenceEnd(text: string, i: number): boolean {
  const ch = text[i];
  if (ch === "\n" || ch === "!" || ch === "?") return true;
  if (ch !== ".") return false;
  const prev = text[i - 1] ?? "";
  const next = text[i + 1] ?? "";
  if (/\d/.test(prev) && /\d/.test(next)) return false; // 8.5 mm
  if (ABBREV.test(text.slice(Math.max(0, i - 6), i + 1))) return false; // Dr. / approx.
  if (next && !/\s/.test(next)) return false; // e.g. "v.1", "U.S."
  return true;
}

/** The sentence (or line) containing [start, end) in text. */
export function sentenceAround(text: string, start: number, end: number): { start: number; end: number; text: string } {
  let s = start;
  while (s > 0 && !isSentenceEnd(text, s - 1)) s--;
  while (s < start && /\s/.test(text[s])) s++;
  let e = end;
  // A quote that already ends its sentence must not swallow the next one.
  if (e > start && isSentenceEnd(text, e - 1)) return { start: s, end: e, text: text.slice(s, e) };
  while (e < text.length && !isSentenceEnd(text, e)) e++;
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

/** Common clinical abbreviations: a label may use either form of the document's word. */
const SYNONYMS: [RegExp, string][] = [
  [/\br\/o\b/g, " rule out "],
  [/\bruq\b/g, " right upper quadrant "],
  [/\bluq\b/g, " left upper quadrant "],
  [/\brlq\b/g, " right lower quadrant "],
  [/\bllq\b/g, " left lower quadrant "],
  [/\bw\/o\b/g, " without "],
  [/\bw\/\b/g, " with "],
  [/\bhepatic\b/g, " liver "],
  [/\brenal\b/g, " kidney "],
  [/\bpulmonary\b/g, " lung "],
  [/\bcxr\b/g, " chest x-ray "],
  [/\bus\b/g, " ultrasound "],
  [/\bortho\b/g, " orthopedic "],
  [/\bcbc\b/g, " complete blood count "],
  [/\bf\/u\b/g, " follow-up "],
  [/\bh\/o\b/g, " history of "],
  [/\bdx\b/g, " diagnosis "],
  [/\bbx\b/g, " biopsy "],
  [/\blesion\b/g, " lesion mass "],
];

/** Light stemming so "orthopedics"/"orthopedic", "lesions"/"lesion" match. */
const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(es|s|al|ic|ics)$/, "");

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9./]+/g, " ")
    .split(" ")
    .map((w) => w.replace(/[./]+$/, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));

function expand(s: string) {
  let x = ` ${s.toLowerCase()} `;
  for (const [re, rep] of SYNONYMS) x = x.replace(re, (m) => `${m} ${rep}`);
  return x;
}

/**
 * A model label/description is accepted only if (nearly) all its content words
 * come from the cited context (abbreviations and simple plurals understood).
 * Otherwise the document's own words are used.
 */
export function groundLabel(label: string, context: string, fallback: string): { text: string; grounded: boolean } {
  const ctx = new Set(words(expand(context)).flatMap((w) => [w, stem(w)]));
  const w = words(label);
  if (!w.length) return { text: fallback, grounded: false };
  const missing = w.filter((x) => !ctx.has(x) && !ctx.has(stem(x)) && !words(expand(x)).some((e) => ctx.has(e) || ctx.has(stem(e))));
  // Allow at most one connective/paraphrase word for longer labels.
  if (missing.length === 0 || (missing.length === 1 && w.length >= 4)) return { text: label, grounded: true };
  return { text: fallback.trim().replace(/\s+/g, " ").slice(0, 200), grounded: false };
}

// ---------------- negation ----------------

const NEG = /\b(no|not|never|denies|denied|without|negative for|ruled out|free of|absence of|did not|does not|doesn't|didn't|no plan to|not planning to)\b/i;

/** Is the quoted phrase negated in its sentence (e.g. "never diagnosed with X")? */
export function negatedInContext(quote: string, context: string): boolean {
  const idx = context.toLowerCase().indexOf(quote.toLowerCase().slice(0, 30));
  const before = idx > 0 ? context.slice(Math.max(0, idx - 40), idx) : "";
  return NEG.test(before) && !NEG.test(quote);
}

/** Is the first match of `re` in `text` preceded (within a few words) by a negation? */
export function negatedMatch(re: RegExp, text: string): boolean {
  const m = new RegExp(re.source, re.flags.replace("g", "")).exec(text);
  if (!m) return false;
  const before = text.slice(Math.max(0, m.index - 30), m.index);
  return NEG.test(before);
}

// ---------------- timing words ----------------

const UNIT: Record<string, Duration["unit"]> = {
  day: "days",
  days: "days",
  week: "weeks",
  weeks: "weeks",
  wk: "weeks",
  wks: "weeks",
  month: "months",
  months: "months",
  mo: "months",
  mos: "months",
  year: "years",
  years: "years",
  yr: "years",
  yrs: "years",
};
const NUM_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  eighteen: 18,
  "twenty-four": 24,
  "twenty four": 24,
  twenty: 20,
  thirty: 30,
};
const num = (s: string) => (s in NUM_WORDS ? NUM_WORDS[s] : Number(s));
const N = "(\\d+(?:\\.\\d+)?|twenty[- ]four|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|twenty|thirty|an?)";
const U = "(days?|weeks?|wks?|months?|mos?|years?|yrs?)";

/** Total length in days (for ordering mixed-unit ranges). */
const days = (d: Duration) => d.value * { days: 1, weeks: 7, months: 30.44, years: 365.25 }[d.unit];

/**
 * Deterministically parse timing words: "6-12 months", "in 3 months",
 * "within 4 to 6 weeks", "one year", "6 months to 1 year", "annually".
 * Returns null when the phrase is ambiguous (e.g. "at 3, 6 and 12 months").
 */
export function parseTimingWords(w: string): { min: Duration; max?: Duration } | null {
  const t = w
    .toLowerCase()
    .replace(/–|—/g, "-")
    .replace(/['’]s\b/g, "")
    .replace(/\btwenty[- ]four\b/g, "24")
    // Typos and scan/OCR damage a person reads straight through: "monhts", "rnonths", "6-l2", "1O".
    .replace(/\b(?:monhts|mnths|montsh|moths|monthes|rnonths|m0nths|rnonhts)\b/g, "months")
    .replace(/\b(?:weks|wekes|vveeks|weeeks)\b/g, "weeks")
    .replace(/\b(?:yeras|yaers|yeers|vears)\b/g, "years")
    .replace(/(\d)[lI](?=\d|\b)/g, "$11")
    .replace(/(?<=[\s-]|^)[lI](\d)/g, "1$1")
    .replace(/(\d)[oO](?=\d|\b)/g, "$10")
    .replace(/(?<=[\s-]|^)[oO](\d)/g, "0$1");
  if (/\b(annual(ly)?|yearly|every year|once a year)\b/.test(t)) return { min: { value: 12, unit: "months" } };
  // Several separate numbers that are not one range are ambiguous.
  if (/\d+\s*,\s*\d+.*\band\b/.test(t) || /\b\d+\s*\/\s*\d+\s*(months?|weeks?)\b/.test(t)) return null;
  const mixed = new RegExp(`\\b${N}\\s*-?\\s*${U}\\b\\s*(?:-|to|or)\\s*${N}\\s*-?\\s*${U}\\b`).exec(t);
  if (mixed) {
    const a = { value: num(mixed[1]), unit: UNIT[mixed[2]] } as Duration;
    const b = { value: num(mixed[3]), unit: UNIT[mixed[4]] } as Duration;
    if (!a.unit || !b.unit || !(a.value > 0) || !(b.value > 0)) return null;
    return days(b) > days(a) ? { min: a, max: b } : { min: a };
  }
  const range = new RegExp(`\\b${N}\\s*(?:-|to|or)\\s*${N}\\s*-?\\s*${U}\\b`).exec(t);
  if (range) {
    const unit = UNIT[range[3]];
    const a = num(range[1]);
    const b = num(range[2]);
    if (!unit || !(a > 0) || !(b > 0)) return null;
    return b > a ? { min: { value: a, unit }, max: { value: b, unit } } : { min: { value: a, unit } };
  }
  const all = [...t.matchAll(new RegExp(`\\b${N}\\s*-?\\s*${U}\\b`, "g"))];
  if (all.length > 1) return null; // e.g. "3 months and again at 12 months"
  const single = all[0];
  if (single) {
    // "3 more days" is not "3 months" (the \b after the unit), and "more"/"additional" means relative to something else.
    if (/\b(more|additional|further)\s*$/.test(t.slice(0, single.index + single[1].length + 8).replace(single[2], ""))) return null;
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

/** Shorten text at a word boundary (never mid-word), adding an ellipsis when cut. */
export function clipWords(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,;:(\-]+$/, "")}\u2026`;
}
