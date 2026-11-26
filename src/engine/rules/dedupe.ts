/**
 * Duplicate detection (PURE): near-duplicate documents, duplicate tasks for the
 * same recommendation, copy-forward recommendations, grouped alerts.
 */
import type { Finding, Task, CaseState } from "@/shared/types";
import { similarity } from "../pipeline/citations";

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
    if (!sameRecommendation(other.recommendation.text, finding.recommendation.text)) continue;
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
