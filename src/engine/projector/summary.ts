/**
 * Case summary (PURE, deterministic). Every line carries citations and a
 * provenance label. Lines are assembled from extracted facts; no model writes
 * free text here, so nothing can be upgraded or invented. A line without a
 * citation is never produced (product rule: no citation, no display).
 */
import type { CaseState, Citation, Provenance } from "@/shared/types";
import type { CaseExtras } from "./project";

type Line = { text: string; provenance: Provenance; citations: Citation[] };

const STATUS_WORDS: Record<string, string> = {
  suspected: "suspected",
  investigating: "being investigated",
  established: "documented as established",
  previously_considered: "previously considered",
  not_pursued: "no longer being pursued",
  unclear: "status unclear from the record",
};

export function buildSummary(state: CaseState, extras: CaseExtras): Line[] {
  const lines: Line[] = [];
  const push = (text: string, provenance: Provenance, citations: Citation[]) => {
    if (citations.length) lines.push({ text, provenance, citations });
  };

  for (const c of state.concerns) {
    push(`Documented concern: ${c.label} (${STATUS_WORDS[c.status] ?? c.status}).`, c.provenance, c.citations);
  }

  for (const o of state.orders) {
    const reason = o.reason ? ` to investigate ${o.reason}` : " (reason not documented)";
    push(`Requested: ${o.label}${reason}.`, "documented_fact", o.citations);
  }

  for (const r of state.results) {
    const order = r.orderId ? state.orders.find((o) => o.id === r.orderId) : undefined;
    push(`${order ? `${order.label} result` : "Result"}: ${r.summary}`, "documented_fact", r.summaryCitations);
    if (r.clinicianInterpretation)
      push(
        `${r.clinicianInterpretation.author} wrote: ${r.clinicianInterpretation.text}`,
        "clinician_opinion",
        r.clinicianInterpretation.citations,
      );
  }

  for (const f of state.findings) {
    if (f.noFollowUpNeeded) {
      push(`${f.description}: the report states no further follow-up is needed.`, "documented_fact", f.citations);
    } else if (f.recommendation) {
      push(
        `${f.incidental ? "Separate finding" : "Finding"}: ${f.description}. Report recommends: "${f.recommendation.text}"`,
        "documented_fact",
        f.recommendation.citations.length ? f.recommendation.citations : f.citations,
      );
    }
  }

  for (const t of state.tasks) {
    const finding = t.recommendationOf ? state.findings.find((f) => f.id === t.recommendationOf) : undefined;
    const cites = finding?.recommendation?.citations ?? finding?.citations ?? [];
    const evidence = t.evidence.flatMap((e) => e.citations);
    switch (t.outcome) {
      case "open":
      case "partial":
        push(
          `Still unresolved: ${t.title}. No follow-up record that satisfies it is available in the connected sources.`,
          "ai_interpretation",
          cites,
        );
        break;
      case "evidence_found":
      case "awaiting_review":
        push(`Completion evidence found for: ${t.title} (awaiting clinician review).`, "ai_interpretation", [...evidence, ...cites]);
        break;
      case "verified":
        push(`Completed and verified: ${t.title}.`, "documented_fact", [...evidence, ...(t.decision?.citations ?? [])]);
        break;
      case "declined":
      case "deferred":
      case "replaced":
        push(`${t.title}: ${t.outcome} by a documented decision.`, "clinician_opinion", t.decision?.citations ?? cites);
        break;
      case "undeterminable":
        push(`Cannot determine from available records whether this was done: ${t.title}.`, "ai_interpretation", cites);
        break;
    }
  }

  const closedTask = new Set(state.tasks.filter((t) => ["verified", "declined", "replaced"].includes(t.outcome)).map((t) => t.id));
  for (const b of state.barriers.filter((x) => x.status !== "addressed" && !closedTask.has(x.taskId))) {
    push(
      `Barrier (${b.provenance === "patient_reported" ? "patient-reported" : "documented"}): ${b.kind.replace(/_/g, " ")}.`,
      b.provenance,
      b.citations,
    );
  }

  for (const c of state.conflicts.filter((x) => x.status !== "resolved")) {
    push(`Records disagree: ${c.description}`, "documented_fact", [c.sideA.citation, c.sideB.citation]);
  }

  void extras;
  return lines;
}
