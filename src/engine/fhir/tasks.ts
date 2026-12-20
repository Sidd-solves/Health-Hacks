/**
 * FHIR R4 Task export (PURE). Every CareThread follow-up as a standard Task resource, so any EHR or
 * agent platform can track it: owner, deadline window, the recommendation it came from and the
 * exact cited passages. Read-only export; nothing is written to any external server.
 */
import type { CaseState, Task } from "@/shared/types";
import { evaluateTiming } from "../rules/timing";

export const CITATION_EXT = "https://carethread.dev/fhir/StructureDefinition/citation";
export const RECOMMENDATION_EXT = "https://carethread.dev/fhir/StructureDefinition/structured-recommendation";

type FhirStatus = "requested" | "accepted" | "in-progress" | "on-hold" | "completed" | "cancelled" | "rejected";

/** CareThread outcome -> FHIR Task.status (+ a plain-words businessStatus). */
export function fhirStatus(t: Task): { status: FhirStatus; business: string } {
  switch (t.outcome) {
    case "verified":
      return { status: "completed", business: "Completion verified by a clinician with cited evidence" };
    case "evidence_found":
    case "awaiting_review":
      return { status: "in-progress", business: "Completion evidence found; awaiting clinician verification" };
    case "partial":
      return { status: "in-progress", business: "Partly done" };
    case "deferred":
      return { status: "on-hold", business: `Deferred by a clinician${t.reviewAt ? ` until ${t.reviewAt.slice(0, 10)}` : ""}` };
    case "declined":
      return { status: "rejected", business: "Declined (documented decision)" };
    case "replaced":
      return { status: "cancelled", business: "Replaced by a different documented plan" };
    case "undeterminable":
      return { status: "on-hold", business: "Cannot be determined from the records" };
    default:
      return { status: t.owner.state === "acknowledged" ? "accepted" : "requested", business: t.due.state === "overdue" ? "Overdue" : "Open" };
  }
}

export function toFhirTask(t: Task, s: CaseState): Record<string, unknown> {
  const finding = t.recommendationOf ? s.findings.find((f) => f.id === t.recommendationOf) : undefined;
  const order = t.orderId ? s.orders.find((o) => o.id === t.orderId) : undefined;
  const ev = evaluateTiming(t.due.timing, s.asOf);
  const st = fhirStatus(t);
  const cites = [...(finding?.recommendation?.citations ?? finding?.citations ?? []), ...(order?.citations ?? [])].slice(0, 4);
  const sourceDoc = cites[0]?.documentId;
  const authored = s.documents.find((d) => d.id === sourceDoc);
  const task: Record<string, unknown> = {
    resourceType: "Task",
    id: t.id,
    meta: { tag: [{ system: "https://carethread.dev/fhir/tags", code: "fictional", display: "Fictional demo data" }] },
    status: st.status,
    businessStatus: { text: st.business },
    intent: "plan",
    priority: t.due.state === "overdue" ? "urgent" : "routine",
    code: { text: { follow_up_recommendation: "Recommended follow-up", missing_result: "Result not received", result_review: "Result needs review", clarification: "Needs clarification", barrier: "Barrier" }[t.kind] },
    description: t.title,
    for: { reference: `Patient/${s.patient.id}`, display: s.patient.name },
    authoredOn: authored?.occurredAt ?? authored?.receivedAt,
    lastModified: s.asOf,
  };
  if (sourceDoc) task.focus = order ? { reference: `ServiceRequest/${order.id}`, display: order.label } : { reference: `DiagnosticReport/${sourceDoc}`, display: authored?.title };
  if (t.owner.name && (t.owner.state === "assigned" || t.owner.state === "acknowledged")) task.owner = { display: t.owner.name };
  if (ev.windowStart || ev.windowEnd) task.restriction = { period: { ...(ev.windowStart ? { start: ev.windowStart } : {}), ...(ev.windowEnd ? { end: ev.windowEnd } : {}) } };
  if (finding?.recommendation) task.reasonCode = { text: finding.recommendation.text };
  const notes: { text: string }[] = [{ text: t.due.why }];
  if (t.owner.state === "suggested" && t.owner.name) notes.push({ text: `Suggested owner (not confirmed): ${t.owner.name}` });
  for (const e of t.evidence) notes.push({ text: `${e.supports === "completion" ? "Completion evidence" : e.supports === "partial" ? "Partial evidence" : "Checked, does not complete it"}: ${e.explanation}` });
  task.note = notes;
  const ext: Record<string, unknown>[] = cites.map((c) => ({ url: CITATION_EXT, valueString: JSON.stringify({ documentId: c.documentId, start: c.start, end: c.end, quote: c.quote }) }));
  if (finding?.recommendation)
    ext.push({ url: RECOMMENDATION_EXT, valueString: JSON.stringify({ finding: finding.description, incidental: finding.incidental, recommendation: finding.recommendation.text, timing: finding.recommendation.timing }) });
  if (ext.length) task.extension = ext;
  return task;
}

/** All of a patient's follow-ups as a FHIR R4 collection Bundle. */
export function toFhirTaskBundle(s: CaseState): Record<string, unknown> {
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: s.asOf,
    meta: { tag: [{ system: "https://carethread.dev/fhir/tags", code: "fictional", display: "Fictional demo data" }] },
    entry: s.tasks.map((t) => ({ fullUrl: `urn:carethread:task:${t.id}`, resource: toFhirTask(t, s) })),
  };
}
