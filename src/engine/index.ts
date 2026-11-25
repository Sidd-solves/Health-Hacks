/**
 * CareThread engine: the ONLY module Sidd's UI routes and AI (src/ai) import.
 *
 * Read path:   getCaseState, getEvents, getChanges, compareVersions,
 *              listPatients, getWorklist, getPatientView
 * Write path:  proposeAction (Sidd's AI proposes through this; it never writes
 *              events directly). Other writes go through the API routes.
 *
 * Every value returned is validated against the shared contract (zod) before it
 * leaves the engine. A validation failure is a bug and throws loudly.
 */
import "server-only";
import type { Actor, CaseEvent, CaseState, Patient, PatientView, ProposedAction, WorklistRow } from "@/shared/types";
import { z } from "zod";
import { getStore } from "./db";
import { now } from "./clock";
import { EngineError } from "./errors";
import { toContractEvent } from "./events/append";
import { loadCase } from "./service/caseStore";
import { assertAllowed } from "./permissions";
import * as S from "./schemas/contract";
import { applyFilters, sortRows, toWorklistRow, type WorklistFilters } from "./rules/worklist";
import { buildPatientView } from "./rules/patientView";
import { diffStates, type Change } from "./projector/diff";
import { proposeAction as proposeActionCommand } from "./commands";
import { recordedAfter } from "./db/store";

function validated<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    console.error(`[engine] ${what} failed contract validation`, JSON.stringify(r.error.issues.slice(0, 5)));
    throw new EngineError("internal", `${what} failed contract validation`, r.error.issues.slice(0, 5));
  }
  return r.data;
}

/**
 * The whole workspace for one patient, as CareThread knew it at `asOf`
 * (default: now, which is the simulated demo clock when one is set).
 */
export async function getCaseState(patientId: string, asOf?: string): Promise<CaseState> {
  if (asOf !== undefined) validated(S.ISODate, asOf, "asOf");
  const { state } = await loadCase(patientId, asOf);
  return validated(S.CaseState, state, "CaseState");
}

/**
 * Time travel shows what CareThread knew; the API never presents a future state as known.
 * (Engine code and tests may still project a later date internally.)
 */
export async function notFuture(at: string, what: string) {
  if (Date.parse(at) > Date.parse(await now()))
    throw new EngineError("validation_error", `${what} is in the future. CareThread can only show what it knew up to now (use the demo clock to simulate time passing).`);
}

/** Raw events for a patient (optionally only those recorded after `since`). */
export async function getEvents(patientId: string, since?: string): Promise<CaseEvent[]> {
  if (since !== undefined) validated(S.ISODate, since, "since");
  const at = await now();
  const events = await getStore().listEvents(patientId, { until: at, ...(since ? { since } : {}) });
  return validated(z.array(S.CaseEvent), events.map(toContractEvent), "CaseEvent[]");
}

/** Meaningful events since a time ("What changed?"). */
export async function getChanges(patientId: string, since: string): Promise<CaseEvent[]> {
  return (await getEvents(patientId, since)).filter((e) => e.meaningful);
}

/** Compare two versions of a case and say which events explain the difference. */
export async function compareVersions(patientId: string, from: string, to?: string): Promise<{ from: string; to: string; changes: Change[] }> {
  validated(S.ISODate, from, "from");
  if (to !== undefined) {
    validated(S.ISODate, to, "to");
    await notFuture(to, "to");
  }
  const toAt = to ?? (await now());
  if (Date.parse(from) > Date.parse(toAt)) throw new EngineError("validation_error", "\"from\" must be before \"to\".");
  const [a, b] = await Promise.all([loadCase(patientId, from), loadCase(patientId, toAt)]);
  const between = (await getStore().listEvents(patientId, { until: toAt })).filter((e) => recordedAfter(e.recordedAt, from)).map(toContractEvent);
  return { from, to: toAt, changes: diffStates(a.state, b.state, between) };
}

export async function listPatients(): Promise<Patient[]> {
  return validated(z.array(S.Patient), await getStore().listPatients(), "Patient[]");
}

/** Cross-patient worklist (every open item gets every applicable category). */
export async function getWorklist(filters: WorklistFilters = {}): Promise<WorklistRow[]> {
  const patients = await getStore().listPatients();
  const at = await now();
  const rows: Parameters<typeof applyFilters>[0] = [];
  for (const p of patients) {
    const pc = await loadCase(p.id, at);
    for (const t of pc.state.tasks) rows.push({ row: toWorklistRow(t, pc.state, pc.extras), task: t, state: pc.state });
  }
  return validated(z.array(S.WorklistRow), sortRows(applyFilters(rows, filters)), "WorklistRow[]");
}

/** Patient/caregiver view: approved content only, filtered on the server (R17). */
export async function getPatientView(patientId: string, actor: Actor): Promise<PatientView> {
  assertAllowed(actor, "read_patient_view", { patientId });
  const { state } = await loadCase(patientId);
  let scope: string[] | undefined;
  if (actor.kind === "caregiver") {
    const cg = state.patient.caregivers.find((c) => c.name === actor.name);
    if (!cg) throw new EngineError("forbidden", "This caregiver is not authorized for this patient.");
    scope = cg.scope;
  }
  return validated(S.PatientView, buildPatientView(state, { caregiverScope: scope }), "PatientView");
}

/**
 * Record a proposed action (from Sidd's AI or a person). The engine validates
 * it, checks citations against document text and records it as an event. It is
 * never sent: approval goes through POST /api/actions/:id.
 */
export async function proposeAction(action: ProposedAction, actor: Actor, patientId?: string): Promise<ProposedAction> {
  let pid = patientId;
  if (!pid) {
    for (const p of await getStore().listPatients()) {
      const { state } = await loadCase(p.id);
      const ids = new Set<string>([...state.tasks, ...state.conflicts, ...state.questions, ...state.barriers].map((x) => x.id));
      if ((action.taskId && ids.has(action.taskId)) || (action.targetId && ids.has(action.targetId))) {
        pid = p.id;
        break;
      }
    }
  }
  if (!pid) throw new EngineError("validation_error", "Could not determine the patient for this action (pass patientId or a valid taskId).");
  return validated(S.ProposedAction, await proposeActionCommand(action, actor, pid), "ProposedAction");
}

/**
 * Outcome analytics (spec §30). Each kind of ending is counted separately; a
 * merged "success" number would be misleading. Also: how often humans
 * corrected the AI, and how long closed loops stayed open.
 */
export async function getAnalytics() {
  const patients = await getStore().listPatients();
  const at = await now();
  const outcomes: Record<string, number> = {
    verified_by_clinician_in_app: 0,
    verified_by_documented_review: 0,
    evidence_found_awaiting_verification: 0,
    partial: 0,
    deferred: 0,
    declined: 0,
    replaced: 0,
    undeterminable: 0,
    open: 0,
  };
  const daysToClose: number[] = [];
  let corrections = 0;
  let aiFacts = 0;
  for (const p of patients) {
    const pc = await loadCase(p.id, at);
    for (const t of pc.state.tasks) {
      if (t.outcome === "verified") {
        const byRecord = t.decision?.by.kind === "external";
        outcomes[byRecord ? "verified_by_documented_review" : "verified_by_clinician_in_app"]++;
        const created = pc.extras.taskTimeline[t.id]?.createdAt;
        if (created && t.decision) daysToClose.push((Date.parse(t.decision.at.length === 10 ? `${t.decision.at}T12:00:00Z` : t.decision.at) - Date.parse(created)) / 86_400_000);
      } else if (t.outcome === "evidence_found" || t.outcome === "awaiting_review") outcomes.evidence_found_awaiting_verification++;
      else outcomes[t.outcome] = (outcomes[t.outcome] ?? 0) + 1;
    }
    const events = await getStore().listEvents(p.id, { until: at });
    corrections += events.filter((e) => e.type === "extraction.corrected").length;
    aiFacts += events
      .filter((e) => e.type === "extraction.completed")
      .reduce((n, e) => n + Object.values((e.payload as { facts?: Record<string, unknown[]> }).facts ?? {}).reduce((m, arr) => m + (Array.isArray(arr) ? arr.length : 0), 0), 0);
  }
  const sorted = [...daysToClose].sort((a, b) => a - b);
  return {
    asOf: at,
    fictional: true,
    note: "Synthetic, fictional cases. Operational counts, not clinical outcomes. Each ending is counted separately on purpose.",
    outcomes,
    humanCorrections: { corrections, aiExtractedFacts: aiFacts, rate: aiFacts ? corrections / aiFacts : null },
    daysToClose: { n: sorted.length, median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null },
  };
}

/** Items waiting for a human (spec §19): never silently dropped. */
export async function getReviewQueue(patientId: string) {
  const { extras, state } = await loadCase(patientId);
  return {
    patientId,
    asOf: state.asOf,
    items: extras.reviewQueue.map((r) => ({ ...r, documentTitle: r.documentId ? state.documents.find((d) => d.id === r.documentId)?.title : undefined })),
    suggestedReasons: extras.suggestedReasons.map((s) => ({ ...s, provenance: "ai_interpretation" as const, note: "Suggestion only; the reason is not documented" })),
    patientReports: extras.patientReports,
    failedRuns: state.aiRuns.filter((r) => r.status === "failed").map((r) => ({ id: r.id, step: r.step, error: r.error, startedAt: r.startedAt })),
  };
}

export type { WorklistFilters } from "./rules/worklist";
export type { Change } from "./projector/diff";
