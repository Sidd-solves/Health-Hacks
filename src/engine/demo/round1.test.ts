/**
 * Evaluation round 1 regressions: demo-path and spec-coverage fixes.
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
import { resetDemo, injectFixture, listInjectableFixtures } from "./scenario";
import { getAnalytics, getCaseState, getPatientView } from "../index";
import { createFictionalPatient, decideAction, patientUpdate, reviewTask } from "../commands";
import { now } from "../clock";

const ROSA = "pat_rosa_delgado";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const rosaPatient: Actor = { kind: "patient", patientId: ROSA };

describe("evaluation round 1", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-r1-"));
    setModelInvoker(scriptedInvoker);
    await resetDemo();
  });

  it("injecting a record from 'later' moves the simulated clock to its arrival (never from the future)", async () => {
    const before = await now();
    expect(before.slice(0, 10)).toBe("2026-09-16");
    const r = await injectFixture("rosa-d8");
    expect(r.clockAdvanced?.to.slice(0, 10)).toBe("2026-10-21");
    expect(r.document.issues.some((i) => /after it was received/.test(i.message))).toBe(false);
    const s = await getCaseState(ROSA);
    expect(s.tasks.find((t) => t.kind === "follow_up_recommendation")!.outcome).toBe("evidence_found");
  });

  it("verifying a task withdraws its leftover proposals right away; barriers stop counting", async () => {
    let s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    expect(s.actions.some((a) => a.taskId === task.id && a.state === "proposed")).toBe(true);
    await reviewTask(task.id, ROSA, { outcome: "verified", note: "Stable nodule" }, chen);
    // The tidy-up runs immediately (no extra rules pass needed).
    s = await getCaseState(ROSA);
    expect(s.actions.filter((a) => a.taskId === task.id).every((a) => a.state !== "proposed" && a.state !== "edited")).toBe(true);
    // Barriers are not rewritten (the obstacle may still exist) but no longer show as current blockers.
    expect(s.barriers.find((b) => b.taskId === task.id)!.status).toBe("open");
    expect(s.summary.some((l) => /^Barrier/.test(l.text))).toBe(false);
    // ...and a withdrawn action can no longer be sent.
    const withdrawn = s.actions.find((a) => a.taskId === task.id && a.state === "rejected")!;
    await expect(decideAction(withdrawn.id, ROSA, { decision: "approve" }, jordan)).rejects.toThrow(/already rejected/);
  });

  it("the case map gets derived edges: completed_by (accepted after verification), reviewed_in, assigned_to", async () => {
    const s = await getCaseState(ROSA);
    const kinds = new Set(s.edges.map((e) => e.kind));
    for (const k of ["investigates", "result_of", "recommended_by", "blocked_by", "completed_by", "reviewed_in", "assigned_to"]) expect(kinds.has(k as never), k).toBe(true);
    expect(s.edges.find((e) => e.kind === "completed_by")!.status).toBe("accepted");
  });

  it("derived links can't be decided directly (change the fact instead)", async () => {
    const { decideEdge } = await import("../commands");
    const s = await getCaseState(ROSA);
    const derived = s.edges.find((e) => e.kind === "reviewed_in" || e.kind === "assigned_to")!;
    await expect(decideEdge(derived.id, ROSA, "rejected", chen)).rejects.toThrow(/follows a recorded decision/);
  });

  it("a patient can send a question; it reaches the care team, not the case facts", async () => {
    const r = await patientUpdate({ kind: "question", text: "Do I need to fast before the scan?" }, rosaPatient);
    expect(r.document.type).toBe("patient_message");
    expect(r.document.confirmedBy).toBeUndefined();
    const s = await getCaseState(ROSA);
    expect(s.questions.some((q) => q.question.startsWith("Do I need to fast") && q.askedOf === "coordinator")).toBe(true);
    await expect(patientUpdate({ kind: "question", text: "hi" }, jordan)).rejects.toThrow(/patient/);
    await expect(patientUpdate({ kind: "question", text: "x" }, { kind: "patient", patientId: "pat_daniel_okafor" })).resolves.toBeTruthy();
    const pv = await getPatientView(ROSA, rosaPatient);
    expect(JSON.stringify(pv)).not.toMatch(/nodule/i);
  });

  it("staff can add a new fictional patient for an unfamiliar record", async () => {
    const p = await createFictionalPatient({ name: "Marcus Bell", dob: "1971-02-03" }, chen);
    expect(p.id).toBe("pat_marcus_bell");
    expect((await getStore().getPatient("pat_marcus_bell"))?.name).toBe("Marcus Bell");
    await expect(createFictionalPatient({ name: "Marcus Bell", dob: "1980-01-01" }, chen)).rejects.toThrow(/already/);
    await expect(createFictionalPatient({ name: "<script>", dob: "1971-02-03" }, chen)).rejects.toThrow(/name/);
    await expect(createFictionalPatient({ name: "Ann Lee", dob: "1971-02-30" }, chen)).rejects.toThrow(/birth/);
    await expect(createFictionalPatient({ name: "Ann Lee", dob: "1971-02-03" }, rosaPatient)).rejects.toThrow();
  });

  it("analytics count each ending separately (documented review vs in-app verification)", async () => {
    const a = await getAnalytics();
    expect(a.outcomes.verified_by_clinician_in_app).toBeGreaterThanOrEqual(1); // Rosa, verified by Dr. Chen
    expect(a.outcomes.verified_by_documented_review).toBeGreaterThanOrEqual(1); // Okafor, closed by the NP's documented review
    expect(a.note).toMatch(/separately/);
  });

  it("an injected fixture that already arrived is not offered twice", async () => {
    expect((await listInjectableFixtures()).some((f) => f.fixtureId === "rosa-d8")).toBe(false);
    await expect(injectFixture("rosa-d8")).rejects.toThrow(/already/);
  });

  it("the documented-review closure says who closed it and under which policy", async () => {
    const s = await getCaseState("pat_daniel_okafor");
    expect(s.tasks[0].decision?.note).toMatch(/Closed by documented clinician review: Maria Alvarez, NP/);
  });
});
