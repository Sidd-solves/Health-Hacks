/**
 * Writes data/fictional/snapshots/<case>.json: full CaseState objects at key
 * clock times, so the UI can render real shapes before the live pipeline runs.
 *
 * PROVENANCE (honest label): unless --live is passed, these are produced by the
 * REAL engine (ingest, post-checks, rules, projector) driven by a HAND-WRITTEN
 * test double instead of a model. Every AIRun in them says
 * "scripted-test-double (not a model)". They are fixtures, not live analysis.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setStore } from "../src/engine/db";
import { MemoryStore } from "../src/engine/db/memory";
import { setModelInvoker } from "../src/engine/pipeline/llm";
import { scriptedInvoker } from "../src/engine/testing/scriptedModel";
import { resetDemo, advanceClock, injectFixture } from "../src/engine/demo/scenario";
import { loadCase } from "../src/engine/service/caseStore";
import { decideAction, reviewTask } from "../src/engine/commands";
import type { Actor } from "../src/shared/types";
import { CaseState } from "../src/engine/schemas/contract";

const live = process.argv.includes("--live");
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };

async function snap(patientId: string, label: string, asOf?: string) {
  const s = (await loadCase(patientId, asOf)).state;
  CaseState.parse(s);
  return { label, asOf: s.asOf, state: s };
}

async function main() {
  process.env.CARETHREAD_STORE = "memory";
  setStore(new MemoryStore());
  if (!live) {
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-snap-"));
    setModelInvoker(scriptedInvoker);
  }
  await resetDemo(["rosa-delgado", "daniel-okafor"]);
  const R = "pat_rosa_delgado";
  const rosa = [
    await snap(R, "1. Before the CT report arrived (only the visit note, orders and CBC)", "2026-03-05"),
    await snap(R, "2. After the ortho visit: nodule follow-up open and upcoming; knee visit flagged as unrelated", "2026-05-21"),
    await snap(R, "3. Demo start: follow-up due, transport barrier reported, coordination action proposed"),
  ];
  const s3 = rosa[2].state;
  const action = s3.actions.find((a) => a.kind === "record_barrier");
  if (action) {
    await decideAction(action.id, R, { decision: "edit", draft: "Hi Rosa, this is Jordan from Dr. Chen's team. We can book a free ride to Lakeview Imaging for your follow-up scan. What days work for you?" }, jordan);
    await decideAction(action.id, R, { decision: "approve" }, jordan);
  }
  rosa.push(await snap(R, "4. Coordination action edited and approved (simulated send)"));
  await advanceClock(35, chen);
  await injectFixture("rosa-d8");
  rosa.push(await snap(R, "5. Follow-up CT arrived: completion evidence found, awaiting clinician review"));
  const task = rosa[4].state.tasks.find((t) => t.kind === "follow_up_recommendation");
  if (task) await reviewTask(task.id, R, { outcome: "verified", note: "Stable 8 mm nodule; reviewed with patient" }, chen);
  rosa.push(await snap(R, "6. Verified by Dr. Chen with cited evidence; no further alerts"));

  const O = "pat_daniel_okafor";
  const okafor = [
    await snap(O, "1. Ultrasound recommends MRI in 3 months (task upcoming)", "2026-04-07"),
    await snap(O, "2. MRI done: completion evidence found", "2026-07-09"),
    await snap(O, "3. Clinician documented review: verified, no alert", "2026-07-16"),
    await snap(O, "4. Demo start: nothing to do (restraint)"),
  ];

  const meta = {
    provenance: live
      ? "Produced by the real engine with live model calls."
      : "Produced by the REAL engine (ingest, post-checks, rules, projector) driven by a HAND-WRITTEN test double instead of a model. AIRuns are labeled 'scripted-test-double (not a model)'. Fixture data, not live analysis.",
    fictional: true,
    generatedAt: new Date().toISOString(),
  };
  const dir = path.join(process.cwd(), "data", "fictional", "snapshots");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "rosa.json"), JSON.stringify({ ...meta, patientId: R, snapshots: rosa }, null, 1));
  fs.writeFileSync(path.join(dir, "okafor.json"), JSON.stringify({ ...meta, patientId: O, snapshots: okafor }, null, 1));
  console.log(`wrote ${rosa.length} Rosa and ${okafor.length} Okafor snapshots to data/fictional/snapshots`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
