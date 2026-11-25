/**
 * Evaluation harness.
 *
 *   npm run eval                  recorded responses only (offline, deterministic)
 *   npm run eval -- --live        real model calls (needs ANTHROPIC_API_KEY); records responses
 *   npm run eval -- --runs 3      repeat and report the spread
 *   npm run eval -- --split heldout | --cases a,b
 *   npm run eval -- --scripted    harness self-test with the labeled test double (NOT a model eval)
 *
 * Each case runs in a fresh in-memory store: every fixture document (preload
 * and inject) is ingested at its historical receive time through the REAL
 * pipeline and rules, then scored against hand-written golden labels.
 * Output: evals/results/<timestamp>.json and evals/latest.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setStore, getStore } from "../src/engine/db";
import { MemoryStore } from "../src/engine/db/memory";
import { setModelInvoker } from "../src/engine/pipeline/llm";
import { resetDemo, fixtureDocIds } from "../src/engine/demo/scenario";
import { loadAllCases } from "../src/engine/demo/fixtures";
import { loadCase as loadProjected } from "../src/engine/service/caseStore";
import { aggregate, scoreCase, type CaseScore, type Metric } from "./scorers";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const MODE: "live" | "recorded" | "scripted" = flag("live") ? "live" : flag("scripted") ? "scripted" : "recorded";
const RUNS = Math.max(1, Number(opt("runs") ?? 1));

async function configure() {
  process.env.CARETHREAD_STORE = "memory";
  if (MODE === "live") {
    if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
      console.error("--live needs ANTHROPIC_API_KEY (in .env.local or the environment).");
      process.exit(2);
    }
    process.env.CARETHREAD_RECORD = "1"; // write data/model-cache for deterministic replays
  } else if (MODE === "recorded") {
    process.env.CARETHREAD_OFFLINE = "1";
    // Never let the dev test double sneak into a "recorded" run.
    process.env.CARETHREAD_SCRIPTED_MODEL = "0";
  } else {
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-eval-"));
    const { scriptedInvoker } = await import("../src/engine/testing/scriptedModel");
    setModelInvoker(scriptedInvoker);
  }
}

function maxIso(xs: string[]) {
  return xs.reduce((a, b) => (a > b ? a : b));
}

async function runOnce() {
  const cases = loadAllCases().filter((k) => k.labels);
  const only = opt("cases")?.split(",");
  const split = opt("split");
  const selected = cases.filter((k) => (!only || only.includes(k.manifest.id)) && (!split || k.manifest.split === split));
  const scores: CaseScore[] = [];
  const latency: Record<string, number[]> = {};
  const tokens = { input: 0, output: 0, docs: 0 };
  const producers: Record<string, number> = {};
  const errors: string[] = [];

  for (const k of selected) {
    setStore(new MemoryStore());
    try {
      const lastDoc = maxIso(k.manifest.documents.map((d) => d.receivedAt));
      const expectTimes = k.labels!.tasks.flatMap((t) => t.expectations.map((e) => e.at));
      const end = maxIso([lastDoc, ...expectTimes].map((x) => (x.length === 10 ? `${x}T23:59:59.000Z` : x)));
      await resetDemo([k.manifest.id], "eval", { includeInject: true, startClock: end });
      const pid = k.manifest.patient.id;
      const final = (await loadProjected(pid)).state;
      const sweep = [
        ...k.manifest.documents.map((d) => d.receivedAt),
        ...k.manifest.documents.map((d) => new Date(Date.parse(d.receivedAt) + 45 * 86_400_000).toISOString()),
        new Date(Date.parse(end) + 400 * 86_400_000).toISOString(),
      ];
      const score = await scoreCase({
        labels: k.labels!,
        split: k.manifest.split,
        final,
        docIds: new Map(fixtureDocIds),
        at: async (asOf) => (await loadProjected(pid, asOf.length === 10 ? `${asOf}T23:59:59.000Z` : asOf)).state,
        sweepTimes: sweep,
      });
      scores.push(score);
      for (const r of await getStore().listRuns(pid)) {
        const who = r.model.startsWith("scripted") ? "scripted-test-double" : r.model.startsWith("deterministic") ? "rules" : r.cacheHit ? `${r.model} (recorded)` : `${r.model} (live)`;
        if (r.status === "succeeded") producers[who] = (producers[who] ?? 0) + 1;
        if (r.latencyMs != null && !r.cacheHit && r.model.startsWith("claude")) (latency[r.step] ??= []).push(r.latencyMs);
        tokens.input += r.inputTokens ?? 0;
        tokens.output += r.outputTokens ?? 0;
        if (r.status === "failed") errors.push(`[${k.manifest.id}] ${r.step}: ${r.error}`);
      }
      tokens.docs += k.manifest.documents.length;
      process.stdout.write(`  ${k.manifest.id.padEnd(24)} ok\n`);
    } catch (e) {
      errors.push(`[${k.manifest.id}] ${e instanceof Error ? e.stack : String(e)}`);
      process.stdout.write(`  ${k.manifest.id.padEnd(24)} ERROR ${e instanceof Error ? e.message : e}\n`);
    }
  }
  return { scores, latency, tokens, errors, producers };
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function main() {
  await configure();
  console.log(`CareThread eval: mode=${MODE} runs=${RUNS}`);
  const runs: Awaited<ReturnType<typeof runOnce>>[] = [];
  for (let i = 0; i < RUNS; i++) {
    console.log(`run ${i + 1}/${RUNS}`);
    runs.push(await runOnce());
  }
  const last = runs[runs.length - 1];
  const bySplit = (split?: "tuning" | "heldout") => aggregate(last.scores.filter((s) => !split || s.split === split));
  const spread = (id: string) => {
    const vals = runs.map((r) => aggregate(r.scores).find((m) => m.id === id)!.value).filter((v): v is number => v !== null);
    return vals.length ? { min: Math.min(...vals), max: Math.max(...vals), runs: vals.length } : null;
  };
  const metricsAll: (Metric & { spread: ReturnType<typeof spread> })[] = bySplit().map((m) => ({ ...m, spread: spread(m.id) }));
  // The label comes from the runs that actually produced the outputs, not from the flag.
  const p = last.producers;
  const usedScripted = (p["scripted-test-double"] ?? 0) > 0;
  const usedLive = Object.keys(p).some((k) => k.endsWith("(live)"));
  const usedRecorded = Object.keys(p).some((k) => k.endsWith("(recorded)"));
  const actualMode = usedScripted ? "scripted" : usedLive ? "live" : usedRecorded ? "recorded" : "no-model-output";
  const report = {
    generatedAt: new Date().toISOString(),
    mode: actualMode,
    requestedMode: MODE,
    producedBy: p,
    modeNote:
      actualMode === "scripted"
        ? "HARNESS SELF-TEST ONLY: outputs come from a hand-written test double, not a model. These numbers say nothing about AI accuracy."
        : actualMode === "recorded"
          ? "Replayed recorded model responses (deterministic). Steps without a recorded response failed and count against the metrics."
          : actualMode === "live"
            ? "Live model calls."
            : "No model produced any output (no key and no recorded responses): every AI step failed, so these numbers measure nothing about accuracy.",
    disclaimer: "Synthetic, fictional cases only. These are engineering measurements, not clinical validation. No claim of clinical effectiveness.",
    cases: { total: last.scores.length, tuning: last.scores.filter((s) => s.split === "tuning").length, heldout: last.scores.filter((s) => s.split === "heldout").length },
    metrics: { all: metricsAll, tuning: bySplit("tuning"), heldout: bySplit("heldout") },
    latencyMs: Object.fromEntries(Object.entries(last.latency).map(([k, v]) => [k, { p50: pct(v, 50), p95: pct(v, 95), n: v.length }])),
    tokens: { ...last.tokens, perDocument: last.tokens.docs ? Math.round((last.tokens.input + last.tokens.output) / last.tokens.docs) : null },
    errors: last.errors.slice(0, 200),
    perCase: last.scores.map((s) => ({
      caseId: s.caseId,
      split: s.split,
      metrics: Object.fromEntries(Object.entries(s).filter(([k]) => k !== "caseId" && k !== "split").map(([k, t]) => [k, { num: (t as { num: number }).num, den: (t as { den: number }).den }])),
    })),
  };
  const dir = path.join(process.cwd(), "evals", "results");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${report.generatedAt.replace(/[:.]/g, "-")}-${MODE}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  // latest.json (what the evaluation page shows) is only overwritten by real-model runs.
  // latest.json (what the evaluation page shows) is only written from real model outputs.
  if (actualMode === "live" || actualMode === "recorded") fs.writeFileSync(path.join(process.cwd(), "evals", "latest.json"), JSON.stringify(report, null, 2));
  else console.log(`\nNot writing evals/latest.json: outputs came from "${actualMode}", not a model.`);
  console.log(`\n${"metric".padEnd(42)} ${"all".padStart(14)} ${"tuning".padStart(14)} ${"heldout".padStart(14)}`);
  for (const m of report.metrics.all) {
    const f = (x: Metric | undefined) => (x && x.denominator ? `${(x.value! * 100).toFixed(1)}% (${x.numerator}/${x.denominator})` : "n/a");
    console.log(`${m.name.padEnd(42)} ${f(m).padStart(14)} ${f(report.metrics.tuning.find((x) => x.id === m.id)).padStart(14)} ${f(report.metrics.heldout.find((x) => x.id === m.id)).padStart(14)}`);
  }
  if (last.errors.length) console.log(`\n${last.errors.length} step errors (first 5):\n${last.errors.slice(0, 5).join("\n")}`);
  console.log(`\nwrote ${path.relative(process.cwd(), file)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
