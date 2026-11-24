/**
 * Offline integration test of the MAIN DEMO through the real ingest, pipeline
 * post-checks, rules, projector and commands. The model is replaced by a
 * scripted test double (hand-written outputs), so this proves the engine's
 * logic, not the model's accuracy (that is what evals measure).
 */
import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor, CaseState } from "@/shared/types";
import { setStore, getStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, advanceClock, injectFixture } from "./scenario";
import { getCaseState, getWorklist, getChanges, compareVersions, getPatientView } from "../index";
import { decideAction, reviewTask, reviewResult } from "../commands";
import { isExactCitation } from "../pipeline/citations";
import { evaluateTiming } from "../rules/timing";

const ROSA = "pat_rosa_delgado";
const OKAFOR = "pat_daniel_okafor";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };

function allCitations(s: CaseState) {
  return [
    ...s.summary.flatMap((l) => l.citations),
    ...s.concerns.flatMap((c) => c.citations),
    ...s.orders.flatMap((o) => o.citations),
    ...s.results.flatMap((r) => [...r.summaryCitations, ...(r.values ?? []).map((v) => v.citation)]),
    ...s.findings.flatMap((f) => [...f.citations, ...(f.recommendation?.citations ?? [])]),
    ...s.tasks.flatMap((t) => t.evidence.flatMap((e) => e.citations)),
    ...s.barriers.flatMap((b) => b.citations),
    ...s.edges.flatMap((e) => e.citations),
    ...s.actions.flatMap((a) => a.citations),
  ];
}

function expectAllCitationsExact(s: CaseState) {
  const docs = new Map(s.documents.map((d) => [d.id, d.text]));
  for (const c of allCitations(s)) expect(isExactCitation(c, docs), `citation ${JSON.stringify(c).slice(0, 120)}`).toBe(true);
}

describe("main demo (scripted model, real engine)", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-cache-"));
    setModelInvoker(scriptedInvoker);
    const report = await resetDemo(["rosa-delgado", "daniel-okafor"]);
    expect(report.documents.every((d) => d.status === "ready"), JSON.stringify(report.documents)).toBe(true);
  });

  it("reconstructs Rosa's concern without upgrading the wording", async () => {
    const s = await getCaseState(ROSA);
    const concern = s.concerns.find((c) => /pneumonia/i.test(c.label))!;
    expect(concern.status).toBe("investigating");
    expect(concern.citations[0].quote).toBe("Will evaluate for community-acquired pneumonia.");
    expectAllCitationsExact(s);
  });

  it("links each result to its order by rules (order number, modality, body site)", async () => {
    const s = await getCaseState(ROSA);
    const ct = s.orders.find((o) => /CT chest/i.test(o.label))!;
    const cbc = s.orders.find((o) => /CBC/i.test(o.label))!;
    expect(ct.reason).toBe("community-acquired pneumonia");
    const ctResult = s.results.find((r) => r.orderId === ct.id)!;
    expect(ctResult.summary).toMatch(/No consolidation to suggest pneumonia/);
    expect(ctResult.orderMatch?.level).toBe("high");
    const cbcResult = s.results.find((r) => r.orderId === cbc.id)!;
    expect(cbcResult.values?.find((v) => v.name === "WBC")?.unit).toBe("10^3/uL");
    // The CT order and CBC are resulted; no missing-result tasks.
    expect(s.tasks.filter((t) => t.kind === "missing_result")).toHaveLength(0);
  });

  it("finds the buried nodule recommendation and keeps both ends of the range", async () => {
    const s = await getCaseState(ROSA);
    const f = s.findings.find((x) => /nodule/.test(x.description))!;
    expect(f.incidental).toBe(true);
    expect(f.recommendation!.text).toBe("Recommend follow-up chest CT in 6-12 months.");
    const ev = evaluateTiming(f.recommendation!.timing, s.asOf);
    expect([ev.windowStart, ev.windowEnd]).toEqual(["2026-09-09", "2027-03-09"]);
    const task = s.tasks.find((t) => t.recommendationOf === f.id)!;
    expect(task.outcome).toBe("open");
    expect(task.due.state).toBe("due");
    expect(task.due.why).toContain("Sep 9, 2026 to Mar 9, 2027");
  });

  it("catches the false completion: the orthopedics visit argues against", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    const ortho = s.documents.find((d) => /Orthopedics/.test(d.title))!;
    const ev = task.evidence.find((e) => e.documentId === ortho.id)!;
    expect(ev.supports).toBe("against");
    expect(ev.explanation).toMatch(/knee/i);
    expect(task.outcome).toBe("open");
    const appt = s.appointments.find((a) => a.documentId === ortho.id)!;
    expect(appt.status).toBe("attended");
  });

  it("attaches the patient-reported transport barrier and proposes an editable coordination action", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    const b = s.barriers.find((x) => x.kind === "transportation")!;
    expect(b.taskId).toBe(task.id);
    expect(b.provenance).toBe("patient_reported");
    expect(task.barrierIds).toContain(b.id);
    const action = s.actions.find((a) => a.targetId === b.id)!;
    expect(action.state).toBe("proposed");
    expect(action.needsApproval).toBe(true);
    expect(action.what).toMatch(/transportation/i);
    // Owner suggested by AI, never shown as assigned.
    expect(task.owner.state).toBe("suggested");
    expect(task.owner.name).toBe("Dr. Amara Chen");
  });

  it("time travel: an earlier asOf shows only what was known then", async () => {
    const may = await getCaseState(ROSA, "2026-05-21");
    expect(may.documents.some((d) => /Portal message/.test(d.title))).toBe(false);
    expect(may.tasks[0].due.state).toBe("upcoming");
    expect(may.barriers).toHaveLength(0);
    const march5 = await getCaseState(ROSA, "2026-03-05");
    expect(march5.results.some((r) => /consolidation/.test(r.summary))).toBe(false);
    expect(march5.tasks).toHaveLength(0);
    const before = await getCaseState(ROSA, "2026-03-01");
    expect(before.documents).toHaveLength(0);
    const diff = await compareVersions(ROSA, "2026-05-21", "2026-09-16T15:00:00.000Z");
    expect(diff.changes.some((c) => c.collection === "barriers" && c.kind === "added")).toBe(true);
  });

  it("approving the action is simulated, idempotent, and does not complete the follow-up", async () => {
    let s = await getCaseState(ROSA);
    const action = s.actions.find((a) => a.kind === "record_barrier")!;
    const edited = await decideAction(action.id, ROSA, { decision: "edit", draft: "Hi Rosa, Jordan here. We can book a free ride to Lakeview Imaging." }, jordan);
    expect(edited.state).toBe("edited");
    const a1 = await decideAction(action.id, ROSA, { decision: "approve" }, jordan, "idem-approve-1");
    const a2 = await decideAction(action.id, ROSA, { decision: "approve" }, jordan, "idem-approve-1");
    expect(a1.state).toBe("sent");
    expect(a1.delivery?.simulated).toBe(true);
    expect(a2.state).toBe("sent");
    s = await getCaseState(ROSA);
    const events = (await getStore().listEvents(ROSA, { types: ["action.decided"] })).filter((e) => (e.payload as { decision: { decision: string } }).decision.decision === "approve");
    expect(events).toHaveLength(1);
    expect(s.tasks.find((t) => t.kind === "follow_up_recommendation")!.outcome).toBe("open");
  });

  it("a coordinator cannot verify clinical completion", async () => {
    const s = await getCaseState(ROSA);
    const task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    await expect(reviewTask(task.id, ROSA, { outcome: "verified" }, jordan)).rejects.toThrow(/clinician/);
    // ... and a clinician cannot verify without documented evidence.
    await expect(reviewTask(task.id, ROSA, { outcome: "verified" }, chen)).rejects.toThrow(/evidence/);
  });

  it("new follow-up CT arrives: completion evidence found, verified only after clinician review", async () => {
    await advanceClock(35, chen);
    const injected = await injectFixture("rosa-d8");
    expect(injected.document.status).toBe("ready");
    let s = await getCaseState(ROSA);
    let task = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
    expect(task.outcome).toBe("evidence_found");
    const ct2 = s.documents.find((d) => /Follow-up CT/.test(d.title))!;
    expect(task.evidence.find((e) => e.documentId === ct2.id)?.supports).toBe("completion");
    // The follow-up CT is NOT linked to the original March order (different order number).
    const r2 = s.results.find((r) => r.documentId === ct2.id)!;
    expect(r2.orderId).toBeNull();
    // Reviewing the result does not close the task by itself.
    await reviewResult(r2.id, ROSA, chen, "Reviewed");
    s = await getCaseState(ROSA);
    expect(s.tasks.find((t) => t.id === task.id)!.outcome).toBe("evidence_found");
    task = await reviewTask(task.id, ROSA, { outcome: "verified", note: "Stable nodule; reviewed" }, chen);
    expect(task.outcome).toBe("verified");
    expect(task.decision?.citations.length).toBeGreaterThan(0);
    s = await getCaseState(ROSA);
    expectAllCitationsExact(s);
    expect(s.summary.some((l) => /Completed and verified/.test(l.text))).toBe(true);
    const changes = await getChanges(ROSA, "2026-10-20T00:00:00.000Z");
    expect(changes.some((e) => e.type === "clinical.decision_recorded")).toBe(true);
    // No further alerts: the task is resolved.
    const rows = await getWorklist();
    expect(rows.find((r) => r.taskId === task.id)!.categories).toEqual(["resolved"]);
  });

  it("restraint: Okafor's completed follow-up raises no alert at any clock time", async () => {
    for (const at of ["2026-04-07", "2026-07-01", "2026-07-09", "2026-07-16", "2026-09-16", "2027-06-01"]) {
      const s = await getCaseState(OKAFOR, at);
      for (const t of s.tasks) {
        expect(t.due.state, `${at} ${t.title}`).not.toBe("overdue");
      }
      expect(s.actions, at).toHaveLength(0);
      expect(s.conflicts, at).toHaveLength(0);
    }
    const now = await getCaseState(OKAFOR);
    expect(now.tasks).toHaveLength(1);
    expect(now.tasks[0].outcome).toBe("verified");
    expect(now.tasks[0].decision?.by.kind).toBe("external");
    // The MRI finding that states no follow-up is needed creates no task (R8).
    const hemangioma = now.findings.find((f) => f.noFollowUpNeeded)!;
    expect(hemangioma.citations.some((c) => /No further imaging follow-up is recommended/.test(c.quote))).toBe(true);
    expect(now.tasks.some((t) => t.recommendationOf === hemangioma.id)).toBe(false);
    const rows = (await getWorklist()).filter((r) => r.patientId === OKAFOR);
    expect(rows.every((r) => r.categories.length === 1 && r.categories[0] === "resolved")).toBe(true);
    expectAllCitationsExact(now);
  });

  it("patient view leaks nothing unapproved", async () => {
    const v = await getPatientView(ROSA, { kind: "patient", patientId: ROSA });
    const json = JSON.stringify(v);
    expect(json).not.toMatch(/nodule|pneumonia|bronchitis|hemangioma/i);
    expect(v.nextSteps).toHaveLength(0);
    await expect(getPatientView(ROSA, { kind: "patient", patientId: OKAFOR })).rejects.toThrow();
  });
});
