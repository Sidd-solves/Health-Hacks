/**
 * Demo controls. Everything here is a labeled SIMULATION that drives the REAL
 * workflow: advancing the clock runs the real rules; injecting a fixture runs
 * the real ingest + pipeline on a fictional document; reset re-seeds the
 * fictional history by running each document through the real pipeline at its
 * historical receive time (so time travel shows what was known then).
 */
import type { Actor, Document } from "@/shared/types";
import { getStore } from "../db";
import { now, addDays } from "../clock";
import { EngineError } from "../errors";
import { stableId } from "../ids";
import { appendEvent } from "../events/append";
import { ingestDocument } from "../pipeline/ingest";
import { changeOwner, confirmDocument } from "../commands";
import { loadCase as loadProjected } from "../service/caseStore";
import { rulesPass, rulesPassAll } from "../pipeline/orchestrator";
import { findFixtureDocument, loadAllCases, loadCase, type LoadedCase } from "./fixtures";
import type { CaseManifest, FixtureDocument } from "./fixtureSchema";

const SEED_ACTOR: Actor = { kind: "external", system: "Demo seed (fictional history)" };
/** Fixture documents are confirmed by a labeled demo actor with coordinator rights. */
const SEED_CONFIRMER: Actor = { kind: "user", userId: "usr_demo_seed", name: "Demo seed (fictional history)", role: "coordinator" };

export const DEFAULT_SCENARIO = "main-demo";
export const MAIN_CASES = ["rosa-delgado", "daniel-okafor"];

/** Replays one fictional staff action through the real ownership command (labeled seed history). */
async function applySeedAction(k: LoadedCase, a: CaseManifest["seedActions"][number]): Promise<string | null> {
  const member = k.manifest.patient.careTeam.find((m) => m.userId === a.by);
  if (!member) throw new Error(`seed action by unknown care-team member ${a.by} in ${k.manifest.id}`);
  await setClock(a.at);
  const pid = k.manifest.patient.id;
  await rulesPass(pid, "seed: catch up before a staff action");
  const { state } = await loadProjected(pid);
  const task = state.tasks.find((t) => t.title.toLowerCase().includes(a.taskTitleIncludes.toLowerCase()) && (!a.taskKind || t.kind === a.taskKind));
  // The task may not exist (e.g. the model found nothing): skip and report, never fail the reset.
  if (!task) return `${k.manifest.id}: no task matching "${a.taskTitleIncludes}" at ${a.at}; ${a.op} skipped`;
  const actor: Actor = { kind: "user", userId: member.userId, name: member.name, role: member.role };
  try {
    await changeOwner(task.id, pid, { op: a.op, to: a.to }, actor);
  } catch (e) {
    return `${k.manifest.id}: ${a.op} skipped (${e instanceof Error ? e.message : String(e)})`;
  }
  return null;
}

export async function setClock(iso: string | null, scenario?: string) {
  const store = getStore();
  const cur = await store.getDemoState();
  await store.setDemoState({ clock: iso, scenario: scenario ?? cur.scenario });
}

/** fixtureId -> engine document id, for amendments and eval scoring. */
export const fixtureDocIds = new Map<string, string>();

async function ingestFixture(kase: LoadedCase, doc: FixtureDocument, opts: { useFixtureReceivedAt: boolean }): Promise<Document> {
  if (opts.useFixtureReceivedAt) await setClock(doc.receivedAt);
  const text = kase.text(doc);
  const amends = doc.amendsFixtureId ? stableId("document", kase.manifest.id, doc.amendsFixtureId) : undefined;
  const ingested = await ingestDocument({
    // Deterministic ids: re-seeding yields identical prompts, so recorded responses replay.
    id: stableId("document", kase.manifest.id, doc.fixtureId),
    text,
    patientId: kase.manifest.patient.id,
    type: doc.type,
    title: doc.title,
    author: doc.author,
    organization: doc.organization,
    occurredAt: doc.occurredAt,
    documentedAt: doc.documentedAt,
    availableAt: doc.availableAt,
    sourceName: doc.sourceName,
    sourceStatus: "demo_data",
    ...(amends ? { amends } : {}),
    actor: SEED_ACTOR,
  });
  fixtureDocIds.set(doc.fixtureId, ingested.id);
  // A document the checks flagged (wrong patient, unreadable) is NOT auto-confirmed: it waits for a human.
  if (ingested.status === "needs_attention" || !ingested.patientId) return ingested;
  const r = await confirmDocument(ingested.id, { patientId: kase.manifest.patient.id }, SEED_CONFIRMER);
  return r.document;
}

export interface SeedReport {
  cases: string[];
  documents: { fixtureId: string; documentId: string; status: string; issues: string[] }[];
  clock: string;
  /** Fictional staff actions that could not be replayed (e.g. no matching task). */
  skippedActions: string[];
}

/** Wipe case data and seed the given cases (preload documents only) through the real pipeline. */
export async function resetDemo(
  caseIds: string[] = MAIN_CASES,
  scenario = DEFAULT_SCENARIO,
  opts: { includeInject?: boolean; startClock?: string } = {},
): Promise<SeedReport> {
  const store = getStore();
  await store.resetCaseData();
  fixtureDocIds.clear();
  const cases = caseIds.map(loadCase);
  for (const k of cases) await store.upsertPatient(k.manifest.patient);
  const docs = cases
    .flatMap((k) => k.manifest.documents.filter((d) => opts.includeInject || d.load === "preload").map((d) => ({ k, d })))
    .sort((a, b) => a.d.receivedAt.localeCompare(b.d.receivedAt));
  const report: SeedReport = { cases: caseIds, documents: [], clock: "", skippedActions: [] };
  // One timeline: documents and fictional staff actions, each at its own time.
  type Step = { at: string; doc?: { k: LoadedCase; d: FixtureDocument }; action?: { k: LoadedCase; a: CaseManifest["seedActions"][number] } };
  const steps: Step[] = [
    ...docs.map((x): Step => ({ at: x.d.receivedAt, doc: x })),
    ...cases.flatMap((k) => k.manifest.seedActions.map((a): Step => ({ at: a.at, action: { k, a } }))),
  ]
    .map((s, i) => ({ s, i }))
    // Stable: same-time documents keep their manifest order (e.g. Rosa's visit note before her order record).
    .sort((a, b) => a.s.at.localeCompare(b.s.at) || (a.s.doc && !b.s.doc ? -1 : !a.s.doc && b.s.doc ? 1 : a.i - b.i))
    .map((x) => x.s);
  for (const step of steps) {
    if (step.doc) {
      const { k, d } = step.doc;
      try {
        const doc = await ingestFixture(k, d, { useFixtureReceivedAt: true });
        report.documents.push({ fixtureId: d.fixtureId, documentId: doc.id, status: doc.status, issues: doc.issues.map((i) => i.kind) });
      } catch (e) {
        report.documents.push({ fixtureId: d.fixtureId, documentId: "", status: "failed", issues: [e instanceof Error ? e.message : String(e)] });
      }
    } else if (step.action) {
      const note = await applySeedAction(step.action.k, step.action.a);
      if (note) report.skippedActions.push(note);
    }
  }
  const latestPreload = docs.map((x) => x.d.receivedAt).sort().pop();
  const manifestStart =
    cases.find((k) => k.manifest.id === "rosa-delgado")?.manifest.demoStartClock ?? cases[0]?.manifest.demoStartClock;
  // Never start the clock before the last seeded record (that would hide it as "in the future").
  const start =
    opts.startClock ??
    (manifestStart && latestPreload && latestPreload > manifestStart ? new Date(Date.parse(latestPreload) + 86_400_000).toISOString() : undefined) ??
    cases.find((k) => k.manifest.id === "rosa-delgado")?.manifest.demoStartClock ??
    cases[0]?.manifest.demoStartClock ??
    (await now());
  await setClock(start, scenario);
  // Rules (and escalation proposals for anything already overdue) as of the demo start.
  for (const k of cases) await rulesPass(k.manifest.patient.id, "demo.reset rules pass", { escalate: true });
  for (const k of cases)
    await appendEvent({ patientId: k.manifest.patient.id, type: "demo.reset", actor: SEED_ACTOR, payload: { scenario } });
  report.clock = start;
  return report;
}

/** Advance the simulated clock and run the real rules (and escalation proposals). */
export async function advanceClock(days: number, actor: Actor) {
  if (!Number.isFinite(days) || days <= 0 || days > 3650) throw new EngineError("validation_error", "days must be between 1 and 3650");
  const from = await now();
  const to = addDays(from, days);
  await setClock(to);
  const patients = await getStore().listPatients();
  for (const p of patients) await appendEvent({ patientId: p.id, type: "demo.clock_advanced", actor, payload: { from, to, days } });
  const events = await rulesPassAll(`demo.clock_advanced +${days}d`, true);
  return { from, to, simulated: true as const, eventsWritten: events };
}

/** Drop a fictional fixture document in "now" and run the real pipeline on it. */
export async function injectFixture(fixtureId: string) {
  const found = findFixtureDocument(fixtureId);
  if (!found) throw new EngineError("not_found", `No fictional fixture named ${fixtureId}`);
  const store = getStore();
  // Only into a case that is loaded: injecting into an unloaded case would create a patient with no history.
  if (!(await store.getPatient(found.kase.manifest.patient.id)))
    throw new EngineError("conflict", `${found.kase.manifest.patient.name}'s case is not loaded. Reset with that case first.`);
  // A record that arrives "later" than the simulated now moves the clock to its arrival (labeled), so it is
  // never shown as coming from the future and the real time-driven rules run in between.
  const current = await now();
  let clockAdvanced: { from: string; to: string } | null = null;
  if (found.doc.receivedAt > current) {
    const days = Math.ceil((Date.parse(found.doc.receivedAt) - Date.parse(current)) / 86_400_000);
    const r = await advanceClock(days, SEED_CONFIRMER);
    clockAdvanced = { from: r.from, to: r.to };
  }
  const doc = await ingestFixture(found.kase, found.doc, { useFixtureReceivedAt: false });
  return { document: doc, simulated: true as const, clockAdvanced };
}

/** Fixtures that can still be injected: only for loaded cases; ones that already arrived are not offered again. */
export async function listInjectableFixtures() {
  const store = getStore();
  const all = loadAllCases().flatMap((k) =>
    k.manifest.documents.filter((d) => d.load === "inject").map((d) => ({ fixtureId: d.fixtureId, caseId: k.manifest.id, title: d.title, patient: k.manifest.patient.name, id: stableId("document", k.manifest.id, d.fixtureId) })),
  );
  const out = [];
  const loaded = new Set((await store.listPatients()).map((p) => p.id));
  const patientOf = new Map(loadAllCases().map((k) => [k.manifest.id, k.manifest.patient.id]));
  for (const f of all)
    if (loaded.has(patientOf.get(f.caseId)!) && !(await store.getDocument(f.id))) out.push({ fixtureId: f.fixtureId, caseId: f.caseId, title: f.title, patient: f.patient });
  return out;
}
