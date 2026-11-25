/**
 * Evaluation round 3 regressions (review of the round-2 changes).
 */
import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor, ProposedAction } from "@/shared/types";
import { setStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, injectFixture } from "./scenario";
import { getCaseState } from "../index";
import { decideAction, decideEdge, proposeAction, reviewTask } from "../commands";
import { appendEvent } from "../events/append";
import { stableId } from "../ids";
import { WITHDRAW_RULE } from "../projector/project";
import { now } from "../clock";

const ROSA = "pat_rosa_delgado";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const withdraw = { kind: "system", rule: WITHDRAW_RULE } as const;

const draftFor = (taskId: string, kind: ProposedAction["kind"] = "message_clinic"): ProposedAction => ({
  id: "",
  taskId,
  kind,
  what: "Ask the clinic to schedule the follow-up CT",
  why: "Follow-up not yet scheduled",
  citations: [],
  performer: "Care Coordination",
  needsApproval: true,
  draft: "Hello, please schedule the follow-up CT.",
  proposedBy: jordan,
  state: "proposed",
});

describe("evaluation round 3", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-r3-"));
    setModelInvoker(scriptedInvoker);
    await resetDemo();
  });

  it("a suggested owner's link is accepted by assigning that owner (not a 422)", async () => {
    const s = await getCaseState(ROSA);
    const edge = s.edges.find((e) => e.kind === "assigned_to" && e.status === "proposed");
    expect(edge, "Rosa starts with a suggested owner").toBeTruthy();
    const out = await decideEdge(edge!.id, ROSA, "accepted", chen);
    expect(out.status).toBe("accepted");
    const task = (await getCaseState(ROSA)).tasks.find((t) => t.id === edge!.from)!;
    expect(task.owner.state).not.toBe("suggested");
  });

  it("stored link proposals (e.g. dedupe 'same recommendation') stay decidable", async () => {
    const s = await getCaseState(ROSA);
    const finding = s.findings[0];
    const task = s.tasks[0];
    const id = stableId("edge", finding.id, task.id, "replaced_by");
    await appendEvent({
      patientId: ROSA,
      type: "edge.proposed",
      actor: { kind: "system", rule: "dedupe.sameRecommendation" },
      payload: {
        edge: { id, from: finding.id, to: task.id, kind: "replaced_by", citations: [], confidence: { level: "medium", sources: ["uncertain_match"], wouldResolve: "A clinician confirming these describe the same recommendation" }, status: "proposed" },
      },
    });
    const out = await decideEdge(id, ROSA, "rejected", chen, "Different recommendations");
    expect(out.status).toBe("rejected");
  });

  it("a withdrawal never overrides an approval recorded first (multi-server race)", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    const a = await proposeAction(draftFor(task.id), jordan, ROSA);
    await decideAction(a.id, ROSA, { decision: "approve" }, jordan);
    const at = await now();
    await appendEvent({
      patientId: ROSA,
      type: "action.decided",
      actor: withdraw,
      payload: { actionId: a.id, decision: { decision: "reject", note: "Withdrawn" }, by: { by: withdraw, at, note: "Withdrawn", citations: [] } },
    });
    const after = (await getCaseState(ROSA)).actions.find((x) => x.id === a.id)!;
    expect(after.state).toBe("sent");
  });

  it("reopen restores an edited proposal as edited, with who edited it", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    const a = await proposeAction(draftFor(task.id), jordan, ROSA);
    await decideAction(a.id, ROSA, { decision: "edit", draft: "Edited text" }, jordan);
    await injectFixture("rosa-d8");
    await reviewTask(task.id, ROSA, { outcome: "verified", note: "ok" }, chen);
    expect((await getCaseState(ROSA)).actions.find((x) => x.id === a.id)!.state).toBe("rejected");
    await reviewTask(task.id, ROSA, { outcome: "open", note: "Wrong exam after all" }, chen);
    const back = (await getCaseState(ROSA)).actions.find((x) => x.id === a.id)!;
    expect(back.state).toBe("edited");
    expect(back.draft).toBe("Edited text");
    expect(back.decidedBy?.by).toMatchObject({ kind: "user", userId: "usr_jordan_pike" });
  });

  it("a closed follow-up takes no new outbound work, but explanations are still allowed", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    const pending = await proposeAction(draftFor(task.id), jordan, ROSA);
    // (The reopen above excluded the earlier evidence, so close it by a documented decision instead.)
    await reviewTask(task.id, ROSA, { outcome: "declined", note: "Patient declined further imaging after discussion" }, chen);
    await expect(proposeAction(draftFor(task.id), jordan, ROSA)).rejects.toThrow(/already declined/);
    await expect(decideAction(pending.id, ROSA, { decision: "approve" }, jordan)).rejects.toThrow(/already/);
    const expl = await proposeAction(draftFor(task.id, "patient_explanation"), chen, ROSA);
    expect(expl.state).toBe("proposed");
  });
});
