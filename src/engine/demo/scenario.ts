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
import { confirmDocument } from "../commands";
import { rulesPass, rulesPassAll } from "../pipeline/orchestrator";
import { findFixtureDocument, loadAllCases, loadCase, type LoadedCase } from "./fixtures";
import type { FixtureDocument } from "./fixtureSchema";

const SEED_ACTOR: Actor = { kind: "external", system: "Demo seed (fictional history)" };
/** Fixture documents are confirmed by a labeled demo actor with coordinator rights. */
const SEED_CONFIRMER: Actor = { kind: "user", userId: "usr_demo_seed", name: "Demo seed (fictional history)", role: "coordinator" };

export const DEFAULT_SCENARIO = "main-demo";
export const MAIN_CASES = ["rosa-delgado", "daniel-okafor"];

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
  const report: SeedReport = { cases: caseIds, documents: [], clock: "" };
  for (const { k, d } of docs) {
    try {
      const doc = await ingestFixture(k, d, { useFixtureReceivedAt: true });
      report.documents.push({ fixtureId: d.fixtureId, documentId: doc.id, status: doc.status, issues: doc.issues.map((i) => i.kind) });
    } catch (e) {
      report.documents.push({ fixtureId: d.fixtureId, documentId: "", status: "failed", issues: [e instanceof Error ? e.message : String(e)] });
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
  for (const k of cases) await rulesPass(k.manifest.patient.id, "demo.reset rules pass");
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
  if (!(await store.getPatient(found.kase.manifest.patient.id))) await store.upsertPatient(found.kase.manifest.patient);
  const doc = await ingestFixture(found.kase, found.doc, { useFixtureReceivedAt: false });
  return { document: doc, simulated: true as const };
}

export function listInjectableFixtures() {
  return loadAllCases().flatMap((k) =>
    k.manifest.documents.filter((d) => d.load === "inject").map((d) => ({ fixtureId: d.fixtureId, caseId: k.manifest.id, title: d.title, patient: k.manifest.patient.name })),
  );
}
