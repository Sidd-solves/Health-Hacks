/**
 * Regression: a patient explanation must never be sent, or shown as current, after the case moved on.
 * (Reviewer finding: a draft said "schedule your MRI" when the MRI had already been done.)
 */
import { beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor, CaseState, ProposedAction } from "@/shared/types";
import { setStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, injectFixture } from "../demo/scenario";
import { decideAction } from "../commands";
import { getCaseState, getPatientView, proposeAction } from "../index";

const ROSA = "pat_rosa_delgado";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const nodule = (s: CaseState) => s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
const explain = (taskId: string, draft: string): ProposedAction =>
  ({ id: "", taskId, kind: "patient_explanation", what: "Your follow-up chest CT", why: "Plain-language explanation", citations: [], performer: "Dr. Amara Chen", needsApproval: true, draft, proposedBy: chen, state: "proposed" }) as ProposedAction;

async function fresh() {
  setStore(new MemoryStore());
  process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-draft-"));
  setModelInvoker(scriptedInvoker);
  await resetDemo(["rosa-delgado"]);
}

describe("drafts written before the case changed", () => {
  beforeEach(fresh);

  it("a draft written before the follow-up CT arrived is outdated and cannot be approved", async () => {
    const t = nodule(await getCaseState(ROSA));
    const old = await proposeAction(explain(t.id, "Please schedule your follow-up chest CT between September and March."), chen, ROSA);
    await injectFixture("rosa-d8"); // the follow-up CT arrives: proof, pending clinician verification
    const s = await getCaseState(ROSA);
    expect(nodule(s).outcome).toBe("evidence_found");
    const a = s.actions.find((x) => x.id === old.id)!;
    expect(a.outdated).toMatch(/evidence found/);
    await expect(decideAction(old.id, ROSA, { decision: "approve" }, chen)).rejects.toThrow(/written before .* Write a new draft/);
  });

  it("a new draft written after the proof arrived is current and can be sent", async () => {
    await injectFixture("rosa-d8");
    const t = nodule(await getCaseState(ROSA));
    const fresh2 = await proposeAction(explain(t.id, "Your follow-up chest CT was done. Dr. Chen is reviewing the result."), chen, ROSA);
    expect((await getCaseState(ROSA)).actions.find((x) => x.id === fresh2.id)!.outdated).toBeUndefined();
    await decideAction(fresh2.id, ROSA, { decision: "approve" }, chen);
    const pv = await getPatientView(ROSA, { kind: "patient", patientId: ROSA });
    const step = pv.nextSteps.find((x) => x.taskId === t.id)!;
    expect(step.why).toMatch(/was done/);
    expect(step.timing).toBeUndefined(); // the old window is history, not an upcoming date
  });

  it("wording approved BEFORE the proof arrived is never shown as the current step", async () => {
    const t = nodule(await getCaseState(ROSA));
    const old = await proposeAction(explain(t.id, "Please schedule your follow-up chest CT."), chen, ROSA);
    await decideAction(old.id, ROSA, { decision: "approve" }, chen);
    await injectFixture("rosa-d8");
    const pv = await getPatientView(ROSA, { kind: "patient", patientId: ROSA });
    const step = pv.nextSteps.find((x) => x.taskId === t.id)!;
    expect(step.why).not.toMatch(/schedule/i);
    expect(step.title).toMatch(/update from your care team/i);
    expect(step.timing).toBeUndefined();
  });
});

describe("the draft itself follows where the follow-up stands now", () => {
  beforeEach(fresh);
  it("after proof arrives: says it was done and is being reviewed; no scheduling, no old deadline", async () => {
    const { factsFor, template } = await import("@/ai/patientExplanation");
    await injectFixture("rosa-d8");
    const s = await getCaseState(ROSA);
    const f = factsFor(nodule(s), s);
    expect(f.stage).toBe("done_awaiting_review");
    expect(f.window).toBeUndefined();
    for (const lang of ["en", "es"] as const) {
      const d = template(f, lang);
      expect(`${d.title} ${d.text}`).not.toMatch(/help you schedule|le ayudará a programarlo|between|entre el/i);
      expect(d.text).toMatch(/was done|se realizó/);
      expect(d.text).toMatch(/reviewing|revisando/);
    }
  });
  it("before proof: still explains the next step and its timing", async () => {
    const { factsFor, template } = await import("@/ai/patientExplanation");
    const s = await getCaseState(ROSA);
    const f = factsFor(nodule(s), s);
    expect(f.stage).toBe("to_do");
    expect(template(f, "en").text).toMatch(/schedule/);
  });
});
