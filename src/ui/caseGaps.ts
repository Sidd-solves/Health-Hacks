/**
 * What is still outstanding in a case, counted separately so a clear-looking case never hides
 * unreviewed results or records CareThread has not read yet. "No open follow-ups" is not "nothing left".
 */
import type { CaseState } from "@/shared/types";
import { isClosed } from "./data";

/** Records CareThread has not fully read: no reading step finished, or a reading step failed and never succeeded later. */
export function unanalyzedDocs(s: CaseState) {
  return s.documents.filter((d) => {
    if (d.status === "failed") return false;
    const runs = s.aiRuns.filter((r) => r.inputDocumentIds.includes(d.id));
    const ok = new Set(runs.filter((r) => r.status === "succeeded").map((r) => r.step));
    return !ok.size || runs.some((r) => r.status === "failed" && !ok.has(r.step));
  });
}

export function caseGaps(s: CaseState) {
  const open = s.tasks.filter((t) => !isClosed(t.outcome));
  return {
    open,
    overdue: open.filter((t) => t.due.state === "overdue").length,
    unreviewed: s.results.filter((r) => !r.reviewedBy).length,
    waitingOrders: s.orders.filter((o) => o.state === "requested").length,
    unanalyzed: unanalyzedDocs(s),
  };
}

/** A barrier on a follow-up that is already closed: kept as history, never shown as a next step. */
export function barrierIsPast(s: CaseState, taskId: string) {
  const t = s.tasks.find((x) => x.id === taskId);
  return !!t && isClosed(t.outcome);
}
