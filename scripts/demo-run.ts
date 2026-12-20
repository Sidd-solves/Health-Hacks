/**
 * npm run demo:run
 * Runs the main demo story end to end against the configured store and model
 * (live when ANTHROPIC_API_KEY is set; otherwise recorded responses), printing
 * each step. Use it to rehearse: it must succeed from reset every time.
 *   --scripted   use the labeled test double (no model) for a dry run
 */
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
import type { Actor } from "../src/shared/types";

const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const R = "pat_rosa_delgado";

async function main() {
  if (process.argv.includes("--scripted")) {
    const { setModelInvoker } = await import("../src/engine/pipeline/llm");
    const { scriptedInvoker } = await import("../src/engine/testing/scriptedModel");
    setModelInvoker(scriptedInvoker);
  }
  {
    // Fail fast with a clear reason instead of a wall of "needs_attention" documents.
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { liveCallsAllowed } = await import("../src/engine/pipeline/llm");
    const cacheDir = process.env.CARETHREAD_MODEL_CACHE_DIR || path.join(process.cwd(), "data", "model-cache");
    const recorded = fs.existsSync(cacheDir) && fs.readdirSync(cacheDir).some((f) => f.endsWith(".json"));
    const scripted = process.argv.includes("--scripted") || process.env.CARETHREAD_SCRIPTED_MODEL === "1";
    if (!scripted && !liveCallsAllowed() && !recorded) {
      console.error(
        "DEMO FAILED: no model is configured. Set ANTHROPIC_API_KEY in .env.local (live calls), commit recorded responses to data/model-cache " +
          "(run once with CARETHREAD_RECORD=1 and a key), or rehearse with the labeled test double: npm run demo:run -- --scripted",
      );
      process.exit(1);
    }
  }
  const { resetDemo, advanceClock, injectFixture } = await import("../src/engine/demo/scenario");
  const { loadCase } = await import("../src/engine/service/caseStore");
  const { decideAction, reviewTask } = await import("../src/engine/commands");
  const t0 = Date.now();
  const step = (n: string) => console.log(`\n[${((Date.now() - t0) / 1000).toFixed(1)}s] ${n}`);
  const fail = (m: string) => {
    console.error(`DEMO FAILED: ${m}`);
    process.exit(1);
  };

  step("Reset fictional demo (real pipeline)");
  const r = await resetDemo();
  if (!r.documents.every((d) => d.status === "ready")) fail(`documents not ready: ${JSON.stringify(r.documents)}`);
  let s = (await loadCase(R)).state;
  const task = s.tasks.find((t) => t.kind === "follow_up_recommendation");
  if (!task) fail("no follow-up task created from the CT report");
  console.log(`  concern: ${s.concerns.map((c) => `${c.label} [${c.status}]`).join("; ")}`);
  console.log(`  task: ${task!.title} | ${task!.outcome} | ${task!.due.why}`);
  for (const e of task!.evidence) console.log(`  evidence ${e.supports}: ${e.explanation}`);
  const action = s.actions.find((a) => a.kind === "record_barrier");
  if (!action) fail("no coordination action for the transport barrier");
  if (!task!.evidence.some((e) => e.supports === "against")) fail("false-completion catch missing");

  step("Coordinator edits and approves the coordination action (simulated send)");
  await decideAction(action!.id, R, { decision: "edit", draft: "Hi Rosa, Jordan here from Dr. Chen's team. We can book a free ride to Lakeview Imaging." }, jordan);
  const a = await decideAction(action!.id, R, { decision: "approve" }, jordan);
  console.log(`  action: ${a.state} via ${a.delivery?.system}`);

  step("Advance the simulated clock 35 days and inject the follow-up CT");
  await advanceClock(35, chen);
  const inj = await injectFixture("rosa-d8");
  console.log(`  document: ${inj.document.title} -> ${inj.document.status}`);
  s = (await loadCase(R)).state;
  const t2 = s.tasks.find((t) => t.id === task!.id)!;
  if (t2.outcome !== "evidence_found") fail(`expected evidence_found, got ${t2.outcome}`);

  step("Dr. Chen verifies with cited evidence");
  const v = await reviewTask(task!.id, R, { outcome: "verified", note: "Stable nodule; reviewed" }, chen);
  console.log(`  task: ${v.outcome}, ${v.decision?.citations.length} citations`);

  const ok = (await loadCase("pat_daniel_okafor")).state;
  if (ok.tasks.some((t) => t.outcome !== "verified") || ok.actions.length) fail("Okafor raised something");
  console.log(`\nDEMO OK in ${((Date.now() - t0) / 1000).toFixed(1)}s. Okafor: no alerts.`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
