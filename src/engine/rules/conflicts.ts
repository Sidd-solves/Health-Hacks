/**
 * Structured contradiction checks (PURE). Each conflict carries both exact
 * passages with dates and sources. Model-reported inconsistencies (with both
 * quotes located) are also turned into conflicts here.
 */
import type { Appointment, CaseState, Citation, Conflict } from "@/shared/types";
import { stableId } from "../ids";

export function conflictFromInconsistency(
  description: string,
  a: Citation,
  b: Citation,
  dates: Map<string, string | undefined>,
): Conflict {
  const [x, y] = a.documentId < b.documentId ? [a, b] : [b, a];
  const c: Conflict = {
    id: stableId("conflict", x.documentId, x.start, y.documentId, y.start),
    description,
    sideA: { documentId: x.documentId, citation: x },
    sideB: { documentId: y.documentId, citation: y },
    status: "unresolved",
  };
  const da = dates.get(x.documentId);
  const db = dates.get(y.documentId);
  if (da) c.sideA.date = da;
  if (db) c.sideB.date = db;
  return c;
}

const COMPLETED = /\b(completed|done|attended|seen)\b/i;
const CANCELED = /\b(cancel+ed|no[- ]show|did not attend|not rescheduled)\b/i;

/** Referral/appointment status contradictions across documents (e.g. completed vs canceled). */
export function appointmentStatusConflicts(state: CaseState): Conflict[] {
  const out: Conflict[] = [];
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  const byDay = new Map<string, Appointment[]>();
  for (const a of state.appointments) {
    if (!a.scheduledFor) continue;
    const k = a.scheduledFor.slice(0, 10);
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  for (const [day, appts] of byDay) {
    const done = appts.find((a) => a.status === "attended" || a.citations.some((c) => COMPLETED.test(c.quote)));
    const canceled = appts.find((a) => a.status === "canceled" || a.status === "no_show" || a.citations.some((c) => CANCELED.test(c.quote)));
    if (done && canceled && done.documentId !== canceled.documentId) {
      out.push(
        conflictFromInconsistency(
          `One record says the ${day} visit happened; another says it was canceled.`,
          done.citations[done.citations.length - 1],
          canceled.citations[canceled.citations.length - 1],
          dates,
        ),
      );
    }
  }
  return out;
}

/** An amended document vs. the original it corrects. */
export function amendmentConflict(state: CaseState, amendedId: string, originalId: string, amendedCite: Citation, originalCite: Citation): Conflict {
  const dates = new Map(state.documents.map((d) => [d.id, d.documentedAt ?? d.occurredAt]));
  void amendedId;
  void originalId;
  return { ...conflictFromInconsistency("An amended report corrects an earlier version.", originalCite, amendedCite, dates), status: "unresolved" };
}
