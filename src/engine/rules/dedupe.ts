/**
 * Duplicate detection (PURE): near-duplicate documents, duplicate tasks for the
 * same recommendation, copy-forward recommendations, grouped alerts.
 */
import type { Finding, Order, Task, CaseState } from "@/shared/types";
import { similarity } from "../pipeline/citations";
import { examTraits, modalitiesIn, sitesIn } from "./matching";

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/fictional record - synthetic demo data - not a real patient/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Jaccard similarity over word 3-grams (fast, robust to header changes). */
export function shingleSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const w = normalizeText(s).split(" ");
    const out = new Set<string>();
    for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    return out;
  };
  const A = grams(a);
  const B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

export function findNearDuplicate(text: string, candidates: { id: string; text: string }[], threshold = 0.85) {
  let best: { id: string; score: number } | null = null;
  for (const c of candidates) {
    const s = shingleSimilarity(text, c.text);
    if (s >= threshold && (!best || s > best.score)) best = { id: c.id, score: s };
  }
  return best;
}

export function sameRecommendation(a: string, b: string): boolean {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  return na === nb || similarity(na, nb) >= 0.9;
}

/** Rough length of a timing in days (for comparing "in 6 months" with "6 mo"); null when unknown. */
function timingDays(t: NonNullable<Finding["recommendation"]>["timing"]): number | null {
  const per = { days: 1, weeks: 7, months: 30.4, years: 365 } as const;
  if (t.kind === "interval") return t.min.value * per[t.min.unit];
  return null;
}

/**
 * Same recommendation by MEANING, not wording: the same kind of exam of the same organ, on a
 * compatible side, with a compatible interval. Catches restatements in other words, e.g. a
 * problem list's "recommend follow-up CT in 6 months" for a radiologist's "Recommend follow-up
 * CT chest in 6 months", or an ED note's "12 month f/u CT" for "adrenal protocol CT in 12 months".
 */
export function sameRecommendationByMeaning(a: Finding, b: Finding): boolean {
  if (!a.recommendation || !b.recommendation) return false;
  const traits = (f: Finding) => examTraits([f.recommendation!.text, f.location ?? "", f.description].join(" "));
  const ta = traits(a);
  const tb = traits(b);
  if (!ta.modality || ta.modality !== tb.modality) return false;
  // the same organ: at least one shared site, and neither names a site the other contradicts
  if (!ta.sites.length || !tb.sites.length || !ta.sites.some((s) => tb.sites.includes(s))) return false;
  if (ta.laterality && tb.laterality && ta.laterality !== tb.laterality && ta.laterality !== "bilateral" && tb.laterality !== "bilateral") return false;
  const da = timingDays(a.recommendation.timing);
  const db = timingDays(b.recommendation.timing);
  if (da !== null && db !== null && Math.abs(da - db) > Math.max(da, db) * 0.35) return false;
  return true;
}

export type DuplicateVerdict =
  | { kind: "new" }
  | { kind: "duplicate"; taskId: string; reason: string }
  | { kind: "copy_forward"; taskId: string; reason: string };

/**
 * Should a task be created for this finding? A finding whose recommendation
 * repeats an existing task's recommendation is a duplicate (same report from
 * two feeds) or a copy-forward (a later note repeating text for an item that
 * is already addressed). Neither creates a second task or reopens the first.
 */
export function classifyRecommendation(finding: Finding, state: CaseState): DuplicateVerdict {
  if (!finding.recommendation) return { kind: "new" };
  const docOf = (f: Finding) => state.documents.find((d) => d.id === f.citations[0]?.documentId);
  const myDoc = docOf(finding);
  const isReport = (t?: string) => t === "imaging_report" || t === "lab_report" || t === "outside_record";
  for (const t of state.tasks) {
    if (t.recommendationOf === finding.id) return { kind: "duplicate", taskId: t.id, reason: "Task already exists for this finding" };
    const other = t.recommendationOf ? state.findings.find((f) => f.id === t.recommendationOf) : undefined;
    if (!other?.recommendation) continue;
    if (!sameRecommendation(other.recommendation.text, finding.recommendation.text) && !sameRecommendationByMeaning(other, finding)) continue;
    const closed = ["verified", "declined", "replaced"].includes(t.outcome) || t.evidence.some((e) => e.supports === "completion");
    // A NEW report (e.g. the completing CT) that repeats the recommendation starts the next cycle.
    // Notes that copy the old text forward are not.
    if (closed && isReport(myDoc?.type) && myDoc?.id !== docOf(other)?.id) return { kind: "new" };
    return closed
      ? { kind: "copy_forward", taskId: t.id, reason: `Repeats a recommendation already addressed (task ${t.id})` }
      : { kind: "duplicate", taskId: t.id, reason: `Same recommendation as open task ${t.id}` };
  }
  return { kind: "new" };
}

/** Group outstanding notifications so one task never produces stacked alerts (R18). */
export function hasPendingNotification(task: Task, notifications: { taskId: string; acknowledged: boolean }[]): boolean {
  return notifications.some((n) => n.taskId === task.id && !n.acknowledged);
}

/**
 * Is this order just scheduling a follow-up that a recommendation already asked for (e.g. a note
 * that books "repeat HRCT + PFTs per radiology")? Then it is part of that task, not new work:
 * same exam type named in the recommendation, a compatible body site, ordered on/after it.
 */
export function orderFulfilsRecommendation(order: Order, state: CaseState): Task | null {
  const orderText = [order.label, ...order.citations.map((c) => c.quote)].join(" ");
  const orderMods = modalitiesIn(order.label).size ? modalitiesIn(order.label) : modalitiesIn(orderText);
  if (!orderMods.size) return null;
  const orderSites = sitesIn(orderText);
  for (const t of state.tasks) {
    if (t.kind !== "follow_up_recommendation" || !t.recommendationOf) continue;
    const f = state.findings.find((x) => x.id === t.recommendationOf);
    if (!f?.recommendation) continue;
    const recText = [f.recommendation.text, f.location ?? "", f.description].join(" ");
    const recMods = modalitiesIn(f.recommendation.text);
    if (![...orderMods].some((m) => recMods.has(m))) continue;
    const recSites = sitesIn(recText);
    if (orderSites.length && recSites.length && !orderSites.some((s) => recSites.includes(s))) continue;
    const recDoc = state.documents.find((d) => d.id === f.citations[0]?.documentId);
    const recDate = recDoc?.occurredAt ?? recDoc?.documentedAt;
    if (recDate && order.orderedAt && order.orderedAt.slice(0, 10) < recDate.slice(0, 10)) continue;
    return t;
  }
  return null;
}
