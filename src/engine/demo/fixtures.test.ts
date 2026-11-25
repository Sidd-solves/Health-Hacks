/**
 * Every fictional case must stay valid and demo-safe:
 *  - manifest + hand-written labels parse; every document starts with the FICTIONAL banner;
 *  - every labeled quote is an exact substring of its document;
 *  - no case's seeded history runs past the main demo's start (Rosa, Sep 16), so
 *    "reset all 24" lands on Rosa's demo date instead of skipping her story.
 */
import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { loadAllCases } from "./fixtures";
import { setStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo } from "./scenario";
import { listCaseIds } from "./fixtures";

const BANNER = "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT";
const cases = loadAllCases();
const rosa = cases.find((k) => k.manifest.id === "rosa-delgado")!;
const demoStart = rosa.manifest.demoStartClock!;

describe("fictional fixtures", () => {
  it("has the main demo pair and the 18 spec scenarios", () => {
    expect(cases.length).toBeGreaterThanOrEqual(24);
    const scen = new Set(cases.flatMap((k) => k.manifest.scenarios.filter((s): s is number => typeof s === "number")));
    for (let n = 1; n <= 18; n++) expect(scen.has(n), `scenario ${n}`).toBe(true);
  });

  for (const k of cases) {
    it(`${k.manifest.id}: banner, exact quotes, history before the demo start`, () => {
      const text = new Map(k.manifest.documents.map((d) => [d.fixtureId, k.text(d)]));
      for (const [id, t] of text) expect(t.startsWith(BANNER), `${id} banner`).toBe(true);
      const l = k.labels!;
      const quotes: [string, string][] = [
        ...l.concerns.map((c) => [c.documentFixtureId, c.quote] as [string, string]),
        ...l.orders.map((o) => [o.documentFixtureId, o.quote] as [string, string]),
        ...l.barriers.map((b) => [b.documentFixtureId, b.quote] as [string, string]),
        ...l.findings.filter((f) => f.recommendation).map((f) => [f.documentFixtureId, f.recommendation!.quote] as [string, string]),
      ];
      for (const [doc, q] of quotes) expect(text.get(doc)?.includes(q), `${doc}: "${q}"`).toBe(true);
      for (const d of k.manifest.documents)
        if (d.load === "preload") expect(d.receivedAt <= demoStart, `${d.fixtureId} received ${d.receivedAt} after the demo start ${demoStart}`).toBe(true);
      const ownStart = k.manifest.demoStartClock ?? demoStart;
      for (const a of k.manifest.seedActions) {
        expect(a.at <= demoStart, `seed action at ${a.at} after the main demo start`).toBe(true);
        expect(a.at <= ownStart, `seed action at ${a.at} after the case's own demo start ${ownStart}`).toBe(true);
        expect(k.manifest.patient.careTeam.some((m) => m.userId === a.by), `seed action by ${a.by} not on the care team`).toBe(true);
      }
    });
  }
});

describe("reset all 24", () => {
  beforeAll(() => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-fx-"));
    setModelInvoker(scriptedInvoker);
  });
  it("starts the clock at Rosa's demo date", async () => {
    const r = await resetDemo(listCaseIds());
    expect(r.clock).toBe(demoStart);
  }, 120_000);
});
