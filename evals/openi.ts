/**
 * Real reports: CareThread's follow-up finder on 100 REAL, de-identified chest X-ray reports from the
 * Indiana University collection (Open-i, Demner-Fushman et al., JAMIA 2016), via the Hugging Face
 * copy ykumards/open-i (Kaggle "Chest X-rays (Indiana University)"; stated license CC BY-ND 4.0;
 * the Kaggle copy states CC BY-NC-ND 4.0). Reports are used unmodified and credited.
 *
 *   npx tsx --conditions=react-server evals/openi.ts            recorded answers only (free)
 *   npx tsx --conditions=react-server evals/openi.ts --live     real calls, recorded (needs a budget)
 *
 * Sample (fixed seed, so anyone can repeat it): 50 reports whose text contains follow-up-type wording
 * ("recommend", "follow-up", "further evaluation", ...) and 50 drawn from the rest. Only ONE pipeline
 * step runs per report (find_incidental: the step that finds recommended follow-up and its timing),
 * not the whole case pipeline. Output: evals/openi-results.json.
 * Accuracy needs answers marked by a person who is not tuning CareThread; until then this reports
 * what CareThread found, not how often it was right.
 */
import fs from "node:fs";
import path from "node:path";
import { setStore, getStore } from "../src/engine/db";
import { MemoryStore } from "../src/engine/db/memory";
import { loadCase } from "../src/engine/service/caseStore";
import { ledgerTotal } from "../src/engine/pipeline/llm";
import { runFindIncidental } from "../src/engine/pipeline/steps/findIncidental";
import type { Document } from "../src/shared/types";

type Report = { uid: string; findings?: string | null; impression?: string | null; indication?: string | null; comparison?: string | null; image?: string | null };
const SRC = path.join(process.cwd(), ".data", "openi", "reports.jsonl");
const OUT = path.join(process.cwd(), "evals", "openi-results.json");
const LIVE = process.argv.includes("--live");
const N = Number(process.argv[process.argv.indexOf("--n") + 1]) || 100;

// Small deterministic generator (mulberry32) so the sample is the same on every run.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FOLLOW = /recommend|follow[- ]?up|further evaluation|could be performed|repeat|correlat|consider/i;
const textOf = (r: Report) =>
  [r.image ? `EXAM: ${r.image}` : "", r.indication ? `INDICATION: ${r.indication}` : "", r.comparison ? `COMPARISON: ${r.comparison}` : "", r.findings ? `FINDINGS: ${r.findings}` : "", r.impression ? `IMPRESSION: ${r.impression}` : ""].filter(Boolean).join("\n");

export function sample(all: Report[], n = 100): Report[] {
  const rand = rng(20261201);
  const shuffle = <T,>(a: T[]) => a.map((x) => [rand(), x] as const).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  // The collection lists some reports twice (one row per image): each report counts once.
  const seen = new Set<string>();
  const usable = all.filter((r) => (r.findings ?? "").length + (r.impression ?? "").length > 20 && !seen.has(String(r.uid)) && (seen.add(String(r.uid)), true));
  const flagged = shuffle(usable.filter((r) => FOLLOW.test(textOf(r))));
  const rest = shuffle(usable.filter((r) => !FOLLOW.test(textOf(r))));
  return [...flagged.slice(0, n / 2), ...rest.slice(0, n / 2)];
}

async function main() {
  process.env.CARETHREAD_STORE = "memory";
  if (LIVE) {
    process.env.CARETHREAD_RECORD = "1";
    process.env.CARETHREAD_PHASE = "openi-real";
  } else process.env.CARETHREAD_OFFLINE = "1";
  const all: Report[] = fs.readFileSync(SRC, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const picked = sample(all, N);
  const before = ledgerTotal();
  setStore(new MemoryStore());
  const pid = "pat_openi_reports";
  await getStore().upsertPatient({ id: pid, name: "Open-i reports (de-identified)", dob: "1900-01-01", careTeam: [], caregivers: [] });
  const results = [];
  for (const [i, r] of picked.entries()) {
    const text = textOf(r);
    const doc = {
      id: `doc_openi_${r.uid}`,
      patientId: pid,
      type: "imaging_report",
      title: `Chest X-ray report (Open-i #${r.uid})`,
      text,
      status: "ready",
      issues: [],
      receivedAt: "2026-01-01T00:00:00.000Z",
      source: { name: "Open-i (Indiana University), de-identified", status: "demo_data", lastRefreshedAt: "2026-01-01T00:00:00.000Z" },
      fictional: true,
    } as unknown as Document;
    const { state, extras } = await loadCase(pid);
    let found: { recommendation?: string; timing?: string; noFollowUpNeeded?: boolean; description: string }[] = [];
    let error: string | undefined;
    try {
      const out = await runFindIncidental({ patientId: pid, trigger: `openi ${r.uid}`, documents: [doc], state, extras });
      const fs2 = (out.facts.findings ?? []) as { description: string; noFollowUpNeeded?: boolean; recommendation?: { text: string; timing: { kind: string } & Record<string, unknown> } }[];
      found = fs2.map((f) => ({ description: f.description, noFollowUpNeeded: f.noFollowUpNeeded || undefined, recommendation: f.recommendation?.text, timing: f.recommendation ? (f.recommendation.timing.kind === "interval" ? `${(f.recommendation.timing as unknown as { min: { value: number; unit: string } }).min.value} ${(f.recommendation.timing as unknown as { min: { value: number; unit: string } }).min.unit}` : f.recommendation.timing.kind) : undefined }));
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 200) : String(e);
    }
    const recs = found.filter((f) => f.recommendation);
    results.push({ uid: r.uid, group: i < N / 2 ? "follow-up wording" : "random rest", recommendations: recs, noFollowUp: found.some((f) => f.noFollowUpNeeded), error });
    console.log(`${String(i + 1).padStart(3)} #${r.uid} ${error ? `ERROR ${error.slice(0, 60)}` : recs.length ? `follow-up: ${recs.map((x) => `${x.recommendation?.slice(0, 70)} [${x.timing}]`).join(" | ")}` : "no follow-up"}`);
  }
  const ran = results.filter((r) => !r.error);
  const summary = {
    reports: results.length,
    read: ran.length,
    withFollowUp: ran.filter((r) => r.recommendations.length).length,
    withFollowUpInFlaggedGroup: ran.filter((r) => r.group === "follow-up wording" && r.recommendations.length).length,
    withFollowUpInRandomGroup: ran.filter((r) => r.group === "random rest" && r.recommendations.length).length,
    withTiming: ran.filter((r) => r.recommendations.some((x) => x.timing && x.timing !== "unspecified")).length,
    errors: results.length - ran.length,
    spentUsd: Number((ledgerTotal() - before).toFixed(3)),
  };
  console.log("\n", JSON.stringify(summary));
  fs.writeFileSync(
    OUT,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        mode: LIVE ? "live" : "recorded",
        source: "Indiana University chest X-ray collection (Open-i; Demner-Fushman et al., JAMIA 2016) via huggingface.co/datasets/ykumards/open-i (stated license CC BY-ND 4.0). Real, de-identified reports; used unmodified, with credit.",
        method: `${results.length} reports, fixed seed: half with follow-up-type wording, half from the rest. One step per report (find_incidental). Accuracy is not claimed until a person who is not tuning CareThread marks the answers.`,
        summary,
        results,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
