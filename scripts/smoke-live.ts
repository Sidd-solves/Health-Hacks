/**
 * npm run smoke:live
 * One cheap, real model call per step type against a single fictional
 * document (Rosa's CT report), through the REAL post-checks. Proves the API
 * key, structured outputs and citation locating work before a full eval run.
 * Prints each step's model, latency, tokens and what survived the post-check.
 */
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error("No ANTHROPIC_API_KEY found (.env.local). Add it and rerun.");
    process.exit(2);
  }
  process.env.CARETHREAD_STORE = "memory";
  const { setStore, getStore } = await import("../src/engine/db");
  const { MemoryStore } = await import("../src/engine/db/memory");
  setStore(new MemoryStore());
  const { loadCase } = await import("../src/engine/demo/fixtures");
  const { project } = await import("../src/engine/projector/project");
  const { runFindIncidental } = await import("../src/engine/pipeline/steps/findIncidental");
  const { runContextualizeResult } = await import("../src/engine/pipeline/steps/contextualizeResult");
  const kase = loadCase("rosa-delgado");
  const fx = kase.manifest.documents.find((d) => d.fixtureId === "rosa-d4")!;
  const doc = {
    id: "doc_smoke_ct",
    patientId: kase.manifest.patient.id,
    type: fx.type,
    title: fx.title,
    author: fx.author,
    organization: fx.organization,
    source: { name: "smoke test", status: "demo_data" as const },
    text: kase.text(fx),
    occurredAt: fx.occurredAt,
    receivedAt: fx.receivedAt,
    status: "extracting" as const,
    issues: [],
    fictional: true as const,
  };
  const { state, extras } = project({ patient: kase.manifest.patient, events: [], runs: [], asOf: "2026-03-10" });
  const input = { patientId: kase.manifest.patient.id, trigger: "smoke", documents: [doc], state, extras };

  const t0 = Date.now();
  const [inc, ctx] = await Promise.allSettled([runFindIncidental(input), runContextualizeResult(input, { priorDocs: [] })]);
  console.log(`\nLive calls finished in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  for (const r of await getStore().listAllRuns())
    console.log(`  ${r.step.padEnd(22)} ${r.status.padEnd(9)} model=${r.model} latency=${r.latencyMs}ms tokens=${r.inputTokens ?? "?"}/${r.outputTokens ?? "?"}${r.error ? ` error=${r.error}` : ""}`);
  if (inc.status === "fulfilled") {
    for (const f of inc.value.facts.findings ?? [])
      console.log(`\n  finding: ${f.description}\n  recommendation: ${f.recommendation?.text ?? "-"}\n  timing: ${JSON.stringify(f.recommendation?.timing)}`);
    console.log(`  rejected by post-check: ${inc.value.rejected.length}`);
  }
  if (ctx.status === "fulfilled") console.log(`\n  result summary: ${ctx.value.facts.results?.[0]?.summary}`);
  const ok =
    inc.status === "fulfilled" &&
    (inc.value.facts.findings ?? []).some((f) => /Recommend follow-up chest CT in 6-12 months/.test(f.recommendation?.text ?? "")) &&
    ctx.status === "fulfilled";
  console.log(ok ? "\nSMOKE OK: the buried recommendation was found live, with an exact citation." : "\nSMOKE FAILED: see above.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
