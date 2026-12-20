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
import { sha256 } from "./ids";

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
  const toAt = to ?? (await now());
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

/** Items waiting for a human (spec §19): never silently dropped. */
export async function getReviewQueue(patientId: string) {
  const { extras, state } = await loadCase(patientId);
  return {
    patientId,
    asOf: state.asOf,
    items: extras.reviewQueue.map((r) => ({ ...r, documentTitle: r.documentId ? state.documents.find((d) => d.id === r.documentId)?.title : undefined })),
    resolved: extras.reviewResolved.map((r) => ({ ...r, documentTitle: r.documentId ? state.documents.find((d) => d.id === r.documentId)?.title : undefined })),
    suggestedReasons: extras.suggestedReasons.map((s) => ({ ...s, provenance: "ai_interpretation" as const, note: "Suggestion only; the reason is not documented" })),
    patientReports: extras.patientReports,
    failedRuns: state.aiRuns.filter((r) => r.status === "failed").map((r) => ({ id: r.id, step: r.step, error: r.error, startedAt: r.startedAt })),
  };
}

export type { WorklistFilters } from "./rules/worklist";
export type { Change } from "./projector/diff";

/** The demo care team every new patient starts with (fictional staff; editable later). */
const DEFAULT_CARE_TEAM: Patient["careTeam"] = [
  { userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician", team: "Primary Care - Maple Street" },
  { userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator", team: "Care Coordination" },
  { userId: "usr_lena_ortiz", name: "Dr. Lena Ortiz", role: "supervisor", team: "Clinical Quality" },
];

/**
 * Start a new patient record from a person's own upload (fictional or de-identified data only).
 * Staff only. The same name + birth date never creates a second patient: it returns the existing one.
 */
export async function createPatient(input: { name: string; dob: string }, actor: Actor): Promise<Patient> {
  assertAllowed(actor, "confirm_document");
  const name = input.name.replace(/\s+/g, " ").trim();
  const dob = input.dob.slice(0, 10);
  if (name.length < 2 || name.length > 80 || !/^[\p{L}][\p{L} .'-]*$/u.test(name)) throw new EngineError("validation_error", "Enter the patient's name (letters, spaces, . ' - only).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob > (await now()).slice(0, 10) || dob < "1900-01-01") throw new EngineError("validation_error", "Enter a real birth date (YYYY-MM-DD).");
  const store = getStore();
  const existing = (await store.listPatients()).find((p) => p.name.toLowerCase() === name.toLowerCase() && p.dob.slice(0, 10) === dob);
  if (existing) return validated(S.Patient, existing, "Patient");
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "patient";
  const patient: Patient = { id: `pat_${slug}_${sha256(`${name}|${dob}`).slice(0, 6)}`, name, dob, careTeam: DEFAULT_CARE_TEAM, caregivers: [] };
  await store.upsertPatient(patient);
  return validated(S.Patient, patient, "Patient");
}
