/**
 * Evaluation round 2 regressions (review of the round-1 changes).
 */
import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor } from "@/shared/types";
import { setStore, getStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, injectFixture } from "./scenario";
import { getCaseState } from "../index";
import { changeOwner, reviewTask } from "../commands";
import { loadCase } from "../service/caseStore";

const ROSA = "pat_rosa_delgado";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };

describe("evaluation round 2", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-r2-"));
    setModelInvoker(scriptedInvoker);
    await resetDemo();
  });

  it("same-time documents are seeded in manifest order (visit note before order record)", async () => {
    const docs = (await getStore().listDocuments({ patientId: ROSA })).map((r) => r.document.title);
    expect(docs.indexOf("Office visit: cough x3 weeks")).toBeLessThan(docs.indexOf("Orders: CT chest, CBC"));
  });

  it("a pending transfer is not shown as an accepted assignment on the map", async () => {
    const s0 = await getCaseState(ROSA);
    const task = s0.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    await changeOwner(task.id, ROSA, { op: "assign", to: "usr_amara_chen" }, jordan);
    let s = await getCaseState(ROSA);
    expect(s.edges.find((e) => e.kind === "assigned_to" && e.from === task.id)?.status).toBe("accepted");
    await changeOwner(task.id, ROSA, { op: "transfer", to: "Care Coordination" }, chen);
    s = await getCaseState(ROSA);
    expect(s.edges.some((e) => e.kind === "assigned_to" && e.from === task.id && e.status === "accepted")).toBe(false);
  });

  it("reopening a verified task restores its withdrawn proposals, with no escalation cooldown", async () => {
    await injectFixture("rosa-d8");
    let s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    await reviewTask(task.id, ROSA, { outcome: "verified", note: "ok" }, chen);
    s = await getCaseState(ROSA);
    const coord = s.actions.find((a) => a.taskId === task.id && a.kind === "record_barrier")!;
    expect(coord.state).toBe("rejected");
    await reviewTask(task.id, ROSA, { outcome: "open", note: "Wrong exam after all" }, chen);
    const pc = await loadCase(ROSA);
    expect(pc.state.actions.find((a) => a.id === coord.id)!.state).toBe("proposed");
    expect(pc.extras.rejectedActions[coord.id]).toBeUndefined();
    expect(pc.state.barriers.find((b) => b.taskId === task.id)!.status).toBe("open");
  });
});
