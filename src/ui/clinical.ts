/**
 * Read-only helpers that only restate what the record already says (no inference):
 * reference-range flags, alternatives a note lists, and how confident the extraction was.
 */
import type { CaseState, Confidence } from "@/shared/types";

/** "L" / "H" only when the value and the report's own reference range are both numeric. */
export function rangeFlag(value: string, refRange?: string): "L" | "H" | null {
  const v = Number.parseFloat(value.replace(/[^\d.\-]/g, ""));
  if (!refRange || Number.isNaN(v)) return null;
  const r = refRange.replace(/\s/g, "");
  const between = r.match(/^(-?\d+(?:\.\d+)?)[-–](-?\d+(?:\.\d+)?)$/);
  if (between) {
    const [lo, hi] = [Number(between[1]), Number(between[2])];
    return v < lo ? "L" : v > hi ? "H" : null;
  }
  const lt = r.match(/^<=?(-?\d+(?:\.\d+)?)$/);
  if (lt) return v > Number(lt[1]) ? "H" : null;
  const gt = r.match(/^>=?(-?\d+(?:\.\d+)?)$/);
  if (gt) return v < Number(gt[1]) ? "L" : null;
  return null;
}

/**
 * Alternatives the clinician's own words name ("aortic sclerosis vs mild AS", "r/o ovarian cyst",
 * "differential includes IBS, constipation"). Returned verbatim; never generated.
 */
export function alternativesIn(text: string): string[] {
  const out = new Set<string>();
  const clean = (x: string) => x.replace(/[.;:)(]+$/g, "").replace(/^[-–\s(]+/, "").trim();
  const vs = text.split(/\b(?:vs\.?|versus)\s+/i);
  if (vs.length > 1) vs.forEach((p, i) => out.add(clean(i === 0 ? (p.split(/[-–:,]\s+/).pop() ?? p) : p.split(/[,;.]/)[0])));
  for (const m of text.matchAll(/\b(?:r\/o|rule out|ruling out|evaluate for|eval for)\s+([^.;,\n]+)/gi)) out.add(clean(m[1]));
  const dd = text.match(/\bdifferential (?:includes|diagnosis|dx)?:?\s*([^.\n]+)/i);
  if (dd) dd[1].split(/,|\bor\b|\band\b/).forEach((x) => out.add(clean(x)));
  return [...out].filter((x) => x.length > 2 && x.length < 80);
}

/** Tally of extraction / matching confidence across the case (never a diagnosis probability). */
export function confidenceTally(s: CaseState) {
  const all: Confidence[] = [
    ...s.concerns.map((c) => c.confidence),
    ...s.findings.map((f) => f.confidence),
    ...s.appointments.map((a) => a.confidence),
    ...s.results.map((r) => r.orderMatch).filter(Boolean),
    ...s.edges.map((e) => e.confidence),
  ] as Confidence[];
  const t = { high: 0, medium: 0, low: 0 };
  for (const c of all) t[c.level]++;
  return { ...t, total: all.length, flagged: s.aiRuns.filter((r) => r.needsHumanReview).length };
}

/** An "order" that exists only because it was said in a visit; no written order or note names it yet. */
export function spokenOnly(s: CaseState, orderId: string): boolean {
  return s.tasks.some((t) => t.orderId === orderId && /^said in the visit/i.test(t.title) && !["verified", "declined", "replaced", "deferred", "evidence_found"].includes(t.outcome));
}

/**
 * Critical values: the common "call the clinician now" list labs publish (thresholds are the usual
 * adult critical-call limits; a lab's own list wins when the report states one). Pure lookup, no inference.
 */
const CRITICAL: { test: RegExp; low?: number; high?: number }[] = [
  { test: /^potassium|^k\b/i, low: 2.8, high: 6.0 },
  { test: /^sodium|^na\b/i, low: 120, high: 160 },
  { test: /^glucose/i, low: 50, high: 450 },
  { test: /^h(?:a)?emoglobin|^hgb/i, low: 7 },
  { test: /^platelet/i, low: 20, high: 1000 },
  { test: /^inr\b/i, high: 5 },
  { test: /^calcium/i, low: 6.5, high: 13 },
  { test: /^wbc|white blood/i, low: 2, high: 30 },
  { test: /^troponin/i, high: 0.04 },
  { test: /^lactate/i, high: 4 },
];
export function criticalFlag(name: string, value: string): boolean {
  const v = Number.parseFloat(value.replace(/[^\d.\-]/g, ""));
  if (Number.isNaN(v)) return false;
  const c = CRITICAL.find((x) => x.test.test(name.trim()));
  return !!c && ((c.low !== undefined && v <= c.low) || (c.high !== undefined && v >= c.high));
}
const CRITICAL_LABELS = ["Potassium (mmol/L)", "Sodium (mmol/L)", "Glucose (mg/dL)", "Hemoglobin (g/dL)", "Platelets (10^3/uL)", "INR", "Calcium (mg/dL)", "WBC (10^3/uL)", "Troponin I (ng/mL)", "Lactate (mmol/L)"];
export const CRITICAL_LIST = CRITICAL.map((c, i) => ({ test: CRITICAL_LABELS[i], low: c.low, high: c.high }));
