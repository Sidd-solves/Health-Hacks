"use client";
/**
 * Cross-patient reads for the workspace (worklist detail, loop tracker, standard inbox).
 * Everything is computed from the engine's CaseState; nothing here decides clinical outcomes.
 */
import { useEffect, useState } from "react";
import type { Actor, Appointment, CaseState, Order, Patient, Task, WorklistRow } from "@/shared/types";
import { apiGet, useSession } from "./api";
import { currentStep, plainWhy, relDays } from "./labels";
import { dueWindow } from "./timing";

export function useAllCases() {
  const { actor, version } = useSession();
  const [cases, setCases] = useState<Map<string, CaseState> | null>(null);
  const key = JSON.stringify(actor);
  useEffect(() => {
    let live = true;
    const a = JSON.parse(key) as Actor;
    (async () => {
      try {
        const patients = await apiGet<Patient[]>("/api/patients", a);
        const states = await Promise.all(patients.map((p) => apiGet<CaseState>(`/api/cases/${p.id}`, a).catch(() => null)));
        if (live) setCases(new Map(states.filter(Boolean).map((s) => [s!.patient.id, s!])));
      } catch {
        if (live) setCases(new Map());
      }
    })();
    return () => {
      live = false;
    };
  }, [key, version]);
  return cases;
}

export function ageOf(dob: string, now: string): number {
  return Math.floor(relDays(dob, now) / 365.25);
}

export const CLOSED: Task["outcome"][] = ["verified", "declined", "replaced", "deferred"];
export const isClosed = (o: Task["outcome"]) => CLOSED.includes(o);

/** Days late (positive) or days left (negative) against the documented window. */
export function lateness(t: Pick<Task, "due">, now: string): number | null {
  const w = dueWindow(t.due.timing);
  return w ? relDays(w.end, now) : null;
}

export interface OrderLoop {
  patient: Patient;
  order: Order;
  status: "waiting" | "not_ordered" | "resulted" | "reviewed" | "canceled";
  daysOpen: number | null;
  resultTitle?: string;
  task?: Task;
  reason?: string;
  /** How far the loop got: ordered -> scheduled -> performed -> resulted -> reviewed. */
  steps: { ordered?: string; scheduled?: string; performed?: string; resulted?: string; reviewed?: string };
  /** A visit that looked like this order but was for something else, or a missed one. */
  appts: Appointment[];
  /** Who has to act now, and whether a person confirmed it or CareThread only suggests it. */
  actor: { name: string; confirmed: boolean } | null;
  barrier?: string;
  /** Where the loop came from: a signed order, a report's recommendation, or something said in a visit. */
  source: "order" | "report" | "visit";
  /** Past its documented window (follow-ups) or a long wait with nothing back (orders). */
  late: boolean;
}

const ORDER_STEPS = ["ordered", "scheduled", "performed", "resulted", "reviewed"] as const;
/** A later step proves the earlier ones: a result can't exist without the test being done. */
function cumulative(steps: OrderLoop["steps"]): OrderLoop["steps"] {
  const out = { ...steps };
  let seen = false;
  for (let i = ORDER_STEPS.length - 1; i >= 0; i--) {
    const k = ORDER_STEPS[i];
    if (out[k]) seen = true;
    else if (seen) out[k] = "yes";
  }
  return out;
}

const STOP = new Set(["up", "in", "of", "to", "or", "at", "on", "by", "w", "follow", "followup", "with", "and", "the", "for", "repeat", "months", "month", "weeks", "week", "days", "year", "years", "within", "after", "from", "this", "date", "further", "evaluation", "outpatient", "referral", "full", "test", "tests"]);
const things = (t: string) =>
  new Set(
    t.toLowerCase().replace(/\bhrct\b/g, "ct").replace(/\bpfts\b/g, "pft").replace(/pulmonary function/g, "pft").split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w)),
  );
/** Do an order and a recommendation name the same thing (CT, PFT, GI, ...)? */
function sharesThing(a: string, b: string) {
  const A = things(a.split("(")[0]);
  const B = things(b.split("(")[0]);
  return [...A].some((w) => B.has(w));
}

const kindFromText = (t: string): Order["kind"] =>
  /referr|consult|\bsee (?:a|an|the)\b|ologist|surgeon|specialist|clinic\b/i.test(t)
    ? "referral"
    : /\b(?:ct|mri|pet|x-?ray|ultrasound|imaging|scan|mammogra|echocardio|doppler|dexa|colonoscopy|endoscopy)\b/i.test(t)
      ? "imaging"
      : "test";

/**
 * Late means past the documented window AND not done yet. A follow-up whose proof arrived (waiting
 * for a clinician's check) is never counted as overdue or blocked anywhere: it is "proof to check".
 */
export const PROVEN = new Set(["evidence_found", "awaiting_review"]);
export const isLate = (t: { due: { state: string }; outcome: string }) => t.due.state === "overdue" && !PROVEN.has(t.outcome) && !isClosed(t.outcome as Task["outcome"]);
export const isLateRow = (r: { due: { state: string }; categories: string[] }) => r.due.state === "overdue" && !r.categories.includes("evidence_to_verify") && !r.categories.includes("resolved");

/** Every order across patients with whether its loop closed (Loop Tracker). */
export function orderLoops(cases: Map<string, CaseState>, now: string): OrderLoop[] {
  const out: OrderLoop[] = [];
  for (const s of cases.values()) {
    for (const o of s.orders) {
      const predates = (r: CaseState["results"][number]) => {
        const at = s.documents.find((d) => d.id === r.documentId)?.occurredAt;
        return !!(at && o.orderedAt && Date.parse(at.slice(0, 10)) + 86_400_000 < Date.parse(o.orderedAt.slice(0, 10)));
      };
      // A result dated before the order can never close it: that loop is still waiting.
      const linked = s.results.find((r) => (r.orderId === o.id || s.edges.some((e) => e.kind === "result_of" && e.from === r.id && e.to === o.id && e.status === "accepted")) && !predates(r));
      const task = s.tasks.find((t) => t.orderId === o.id);
      const barrier = task ? s.barriers.find((b) => b.taskId === task.id && b.status !== "addressed") : undefined;
      const spoken = s.tasks.find((t) => t.orderId === o.id && t.kind === "clarification" && /^said in the visit/i.test(t.title) && !isClosed(t.outcome) && t.outcome !== "evidence_found");
      const status: OrderLoop["status"] = o.state === "canceled" || o.state === "replaced" ? "canceled" : linked ? (linked.reviewedBy ? "reviewed" : "resulted") : spoken ? "not_ordered" : "waiting";
      const end = linked ? s.documents.find((d) => d.id === linked.documentId)?.occurredAt : undefined;
      const appts = s.appointments.filter((a) => a.relatedOrderIds.includes(o.id));
      const sched = appts.find((a) => a.status === "scheduled" || a.status === "attended" || a.status === "rescheduled");
      const went = appts.find((a) => a.status === "attended");
      const resultDoc = linked ? s.documents.find((d) => d.id === linked.documentId) : undefined;
      const past = ["attended", "performed", "resulted", "reviewed"];
      const steps: OrderLoop["steps"] = {
        ordered: status === "not_ordered" ? undefined : (o.orderedAt ?? "yes"),
        scheduled: sched?.scheduledFor ?? (o.state === "scheduled" || past.includes(o.state) || linked ? "yes" : undefined),
        performed: went?.scheduledFor ?? (o.state === "performed" || o.state === "resulted" || o.state === "reviewed" || linked ? (resultDoc?.occurredAt ?? "yes") : undefined),
        resulted: linked ? (resultDoc?.occurredAt ?? "yes") : undefined,
        reviewed: linked?.reviewedBy ? (linked.reviewedBy.at ?? "yes") : undefined,
      };
      const team = s.patient.careTeam;
      const clin = team.find((m) => m.role === "clinician")?.name;
      const coord = team.find((m) => m.role === "coordinator")?.name;
      const owner = task && task.owner.state !== "none" ? { name: task.owner.name ?? "", confirmed: task.owner.state === "acknowledged" || task.owner.state === "assigned" } : null;
      const act =
        status === "canceled" || status === "reviewed"
          ? null
          : owner?.name
            ? owner
            : status === "resulted"
              ? clin ? { name: clin, confirmed: false } : null
              : coord ? { name: coord, confirmed: false } : clin ? { name: clin, confirmed: false } : null;
      out.push({
        patient: s.patient,
        order: o,
        status,
        // Never a negative interval: a result dated before its order is not shown as fulfilment.
        daysOpen: o.orderedAt ? Math.max(0, relDays(o.orderedAt, end ?? now)) : null,
        resultTitle: resultDoc?.title,
        task,
        reason: barrier ? (barrier.nextAction ? currentStep(barrier.nextAction, now) : barrier.kind.replace(/_/g, " ")) : task && !isClosed(task.outcome) ? plainWhy(task.due.why).split(". ")[0] : undefined,
        steps,
        appts,
        actor: act,
        barrier: barrier ? barrier.kind.replace(/_/g, " ") : undefined,
        source: spoken ? "visit" : "order",
        late: (status === "waiting" || status === "not_ordered") && (task ? (lateness(task, now) ?? 0) > 0 || (o.orderedAt ? relDays(o.orderedAt, now) > 21 : false) : o.orderedAt ? relDays(o.orderedAt, now) > 21 : false),
      });
      out[out.length - 1].steps = cumulative(steps);
    }
    // Follow-ups with no order behind them: a report recommended it, or a doctor said it in a visit.
    // These are the loops that slip most, so they belong here too.
    for (const t of s.tasks) {
      if (t.orderId || t.kind === "barrier" || t.kind === "result_review") continue;
      const finding = t.recommendationOf ? s.findings.find((f) => f.id === t.recommendationOf) : undefined;
      const tm = t.due.timing;
      // Already ordered: a later order on the same concern for the same thing is this loop, shown once.
      const recAt = s.documents.find((d) => d.id === finding?.citations[0]?.documentId)?.occurredAt;
      const covered = s.orders.some(
        (o) => (!o.concernIds.length || !t.concernIds.length || o.concernIds.some((c) => t.concernIds.includes(c))) && (!recAt || !o.orderedAt || o.orderedAt.slice(0, 10) >= recAt.slice(0, 10)) && sharesThing(o.label, t.title),
      );
      if (covered) continue;
      const srcDoc = s.documents.find((d) => d.id === (finding?.citations[0]?.documentId ?? s.concerns.find((c) => t.concernIds.includes(c.id))?.citations?.[0]?.documentId));
      const said = t.kind === "clarification" && /^said in the visit/i.test(t.title);
      const proof = t.evidence.find((e) => e.supports === "completion");
      const proofDoc = proof ? s.documents.find((d) => d.id === proof.documentId) : undefined;
      const status: OrderLoop["status"] =
        t.outcome === "verified" ? "reviewed"
          : t.outcome === "declined" || t.outcome === "replaced" || t.outcome === "deferred" ? "canceled"
            : PROVEN.has(t.outcome) ? "resulted"
              : said ? "not_ordered" : "waiting";
      const barrier = s.barriers.find((b) => b.taskId === t.id && b.status !== "addressed");
      const startAt = srcDoc?.occurredAt ?? (tm.kind === "interval" ? (tm.anchor ?? undefined) : undefined);
      const steps: OrderLoop["steps"] = cumulative({
        performed: proof ? (proofDoc?.occurredAt ?? "yes") : undefined,
        resulted: proof ? (proofDoc?.occurredAt ?? "yes") : undefined,
        reviewed: t.outcome === "verified" ? "yes" : undefined,
      });
      const team = s.patient.careTeam;
      const owner = t.owner.state !== "none" && t.owner.name ? { name: t.owner.name, confirmed: t.owner.state === "acknowledged" || t.owner.state === "assigned" } : null;
      const clin = team.find((m) => m.role === "clinician")?.name;
      const coord = team.find((m) => m.role === "coordinator")?.name;
      const act = status === "canceled" || status === "reviewed" ? null : owner ?? (status === "resulted" ? (clin ? { name: clin, confirmed: false } : null) : coord ? { name: coord, confirmed: false } : clin ? { name: clin, confirmed: false } : null);
      const label = t.title.replace(/^said in the visit,? never ordered:?\s*/i, "").replace(/\s*\((?:[^()]|\([^()]*\))*\)?\s*$/, "").replace(/…\)?$/, "").trim() || t.title;
      out.push({
        patient: s.patient,
        order: { id: `task:${t.id}`, kind: kindFromText(t.title), label, reason: finding?.description, concernIds: t.concernIds, orderedAt: startAt, state: "requested", citations: finding?.citations ?? [] },
        status,
        daysOpen: startAt ? Math.max(0, relDays(startAt, proofDoc?.occurredAt ?? now)) : null,
        resultTitle: proofDoc?.title,
        task: t,
        reason: barrier ? (barrier.nextAction ? currentStep(barrier.nextAction, now) : barrier.kind.replace(/_/g, " ")) : !isClosed(t.outcome) ? plainWhy(t.due.why).split(". ")[0] : undefined,
        steps,
        appts: s.appointments.filter((a) => t.evidence.some((e) => e.documentId === a.documentId)),
        actor: act,
        barrier: barrier ? barrier.kind.replace(/_/g, " ") : undefined,
        source: said ? "visit" : "report",
        late: (status === "waiting" || status === "not_ordered") && (lateness(t, now) ?? 0) > 0,
      });
    }
  }
  return out;
}

export type RoleKey = "clinician" | "coordinator" | "supervisor";

/** What each role's queue contains: a role switch changes the work, not just the name. */
export const QUEUES: Record<RoleKey, { title: string; rule: string; match: (r: WorklistRow, now: string) => boolean }> = {
  clinician: {
    title: "Needs a clinical decision",
    rule: "Evidence to verify, results to review, timing only a clinician can set, records that disagree.",
    match: (r) =>
      !r.categories.includes("resolved") &&
      (r.categories.includes("evidence_to_verify") || r.categories.includes("needs_review") || r.categories.includes("conflict") || r.due.state === "needs_clarification" || r.title.startsWith("Review result")),
  },
  coordinator: {
    title: "Scheduling and follow-through",
    rule: "Barriers to remove, results, consults and outside records to chase, follow-ups with nobody named.",
    match: (r) => !r.categories.includes("resolved") && (r.categories.includes("blocked") || /not received|outside record/i.test(r.title) || r.owner.state === "none" || r.categories.includes("transfer_pending")),
  },
  supervisor: {
    title: "At risk across the team",
    rule: "More than 90 days past the window, conflicts between records, and transfers nobody accepted.",
    match: (r, now) => !r.categories.includes("resolved") && ((lateness(r, now) ?? 0) > 90 || r.categories.includes("conflict") || r.categories.includes("transfer_pending")),
  },
};

/**
 * What the AI can do in this deployment, straight from the server:
 * "live" reads new documents; "recorded" replays saved real-model answers (new documents wait);
 * "demo" is the scripted test double.
 */
export function useModelMode(): "live" | "recorded" | "demo" | null {
  const [mode, setMode] = useState<"live" | "recorded" | "demo" | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/demo/clock")
      .then((r) => r.json())
      .then((c: { ai?: string }) => live && setMode(c.ai === "live" ? "live" : c.ai === "scripted" ? "demo" : "recorded"))
      .catch(() => live && setMode(null));
    return () => {
      live = false;
    };
  }, []);
  return mode;
}

/** One sentence used everywhere the app explains what its AI can do right now. */
export const AI_MODE_TEXT: Record<"live" | "recorded" | "demo", string> = {
  live: "Live: Claude Sonnet 5.5 reads new documents as they arrive.",
  recorded: "Preview: existing cases use recorded Claude Sonnet 5.5 answers. Live analysis of new documents is off here, and patient explanations use reviewed templates.",
  demo: "Demo: the sample records are read with scripted test answers, not a live model.",
};
