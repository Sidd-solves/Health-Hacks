"use client";
/**
 * Cross-patient reads for the workspace (worklist detail, loop tracker, standard inbox).
 * Everything is computed from the engine's CaseState; nothing here decides clinical outcomes.
 */
import { useEffect, useState } from "react";
import type { Actor, Appointment, CaseState, Order, Patient, Task, WorklistRow } from "@/shared/types";
import { apiGet, useSession } from "./api";
import { plainWhy, relDays } from "./labels";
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
}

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
        reason: barrier ? (barrier.nextAction ?? barrier.kind.replace(/_/g, " ")) : task && !isClosed(task.outcome) ? plainWhy(task.due.why).split(". ")[0] : undefined,
        steps,
        appts,
        actor: act,
        barrier: barrier ? barrier.kind.replace(/_/g, " ") : undefined,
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
