/**
 * ADVERSARIAL: write commands (permissions, idempotency, concurrency,
 * cross-patient ids, corrections, ownership).
 * "BREAK:" tests are expected to FAIL against the current engine (each is a
 * found defect); "HOLDS:" tests passed when written.
 */
import { beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor, CaseState, ProposedAction } from "@/shared/types";
import { setStore, getStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, advanceClock, injectFixture } from "../demo/scenario";
import {
  answerQuestion,
  changeOwner,
  correctExtraction,
  decideAction,
  recordBarrier,
  reviewResult,
  reviewTask,
  proposeAction as proposeActionCmd,
} from "../commands";
import { getCaseState, getPatientView, proposeAction } from "../index";

// ---------------------------------------------------------------- harness
const ROSA = "pat_rosa_delgado";
const OKAFOR = "pat_daniel_okafor";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const patel: Actor = { kind: "user", userId: "usr_raj_patel", name: "Dr. Raj Patel", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const ortiz: Actor = { kind: "user", userId: "usr_lena_ortiz", name: "Dr. Lena Ortiz", role: "supervisor" };
const rosaPatient: Actor = { kind: "patient", patientId: ROSA };
const stranger: Actor = { kind: "caregiver", patientId: ROSA, name: "Totally Real Caregiver" } as Actor;

async function fresh(cases = ["rosa-delgado", "daniel-okafor"]) {
  setStore(new MemoryStore());
  process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-adv-"));
  setModelInvoker(scriptedInvoker);
  await resetDemo(cases);
}
const noduleTask = (s: CaseState) => s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
async function rejects(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
async function count(patientId: string, type: string, pred: (p: Record<string, unknown>) => boolean = () => true) {
  return (await getStore().listEvents(patientId, { types: [type] })).filter((e) => pred(e.payload as Record<string, unknown>)).length;
}
/** Rosa with the follow-up CT injected: the nodule task has documented completion evidence. */
async function rosaWithEvidence() {
  await advanceClock(35, chen);
  await injectFixture("rosa-d8");
  const t = noduleTask(await getCaseState(ROSA));
  expect(t.outcome).toBe("evidence_found");
  return t;
}
// ---------------------------------------------------------------- tests

describe("commands: approvals and idempotency", () => {
  beforeEach(async () => fresh());

  it("HOLDS: sequential double-approve (no key) is a no-op; the same key twice writes one approval", async () => {
    const a = (await getCaseState(ROSA)).actions[0];
    await decideAction(a.id, ROSA, { decision: "approve" }, jordan, "k1");
    await decideAction(a.id, ROSA, { decision: "approve" }, jordan, "k1");
    // Design: a repeated approve of an already-sent action returns it unchanged (double-click safe) and sends nothing.
    expect((await decideAction(a.id, ROSA, { decision: "approve" }, jordan)).state).toBe("sent");
    expect(await count(ROSA, "action.delivered")).toBe(1);
  });

  it("REGRESSION (was a break): concurrent approvals (Promise.all, no key / different keys) send the simulated message twice", async () => {
    const a = (await getCaseState(ROSA)).actions[0];
    await Promise.allSettled([
      decideAction(a.id, ROSA, { decision: "approve" }, jordan),
      decideAction(a.id, ROSA, { decision: "approve" }, chen),
      decideAction(a.id, ROSA, { decision: "approve" }, jordan, "tab-2"),
    ]);
    expect(await count(ROSA, "action.delivered", (p) => p.actionId === a.id)).toBe(1);
  });

  it("REGRESSION (was a break): concurrent approve + reject both land (approve then reject applies to an already-sent action)", async () => {
    const a = (await getCaseState(ROSA)).actions[0];
    await Promise.allSettled([decideAction(a.id, ROSA, { decision: "approve" }, jordan), decideAction(a.id, ROSA, { decision: "reject", note: "no" }, chen)]);
    const decisions = await count(ROSA, "action.decided", (p) => p.actionId === a.id);
    expect(decisions).toBe(1);
  });

  it("REGRESSION (was a break): a SENT message can be edited afterwards, rewriting what the record says was sent, and then sent again", async () => {
    const a = (await getCaseState(ROSA)).actions[0];
    await decideAction(a.id, ROSA, { decision: "edit", draft: "Original text that was sent." }, jordan);
    await decideAction(a.id, ROSA, { decision: "approve" }, jordan);
    const err = await rejects(decideAction(a.id, ROSA, { decision: "edit", draft: "Different text, after the fact." }, jordan));
    const after = (await getCaseState(ROSA)).actions.find((x) => x.id === a.id)!;
    // Rule 6/7: what was sent stays what was sent. Editing a sent action must be refused (or create a new draft).
    expect({ err: err !== null, draft: after.draft, state: after.state }).toEqual({ err: true, draft: "Original text that was sent.", state: "sent" });
  });
});

describe("commands: clinical verification", () => {
  beforeEach(async () => fresh());

  it("HOLDS: coordinator and supervisor cannot verify; patient cannot verify", async () => {
    const t = await rosaWithEvidence();
    for (const who of [jordan, ortiz, rosaPatient]) expect(await rejects(reviewTask(t.id, ROSA, { outcome: "verified" }, who))).toMatch(/clinician|not allowed|own record/i);
  });

  it("REGRESSION (was a break): double-verify writes two clinical decisions (no idempotency without a key, even sequentially)", async () => {
    const t = await rosaWithEvidence();
    await reviewTask(t.id, ROSA, { outcome: "verified", note: "ok" }, chen);
    await reviewTask(t.id, ROSA, { outcome: "verified", note: "ok again" }, patel);
    expect(await count(ROSA, "clinical.decision_recorded", (p) => p.taskId === t.id)).toBe(1);
  });

  it("REGRESSION (was a break): concurrent verify + decline (two clinicians) both apply; the later one silently overwrites the verification", async () => {
    const t = await rosaWithEvidence();
    await Promise.allSettled([reviewTask(t.id, ROSA, { outcome: "verified", note: "done" }, chen), reviewTask(t.id, ROSA, { outcome: "declined", note: "patient declined" }, patel)]);
    expect(await count(ROSA, "clinical.decision_recorded", (p) => p.taskId === t.id)).toBe(1);
  });

  it("HOLDS: verify without documented evidence is refused; deferral without reviewAt is refused", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    expect(await rejects(reviewTask(t.id, ROSA, { outcome: "verified" }, chen))).toMatch(/evidence/);
    expect(await rejects(reviewTask(t.id, ROSA, { outcome: "deferred", note: "later" }, chen))).toMatch(/review date/);
    expect(await rejects(reviewTask(t.id, ROSA, { outcome: "evidence_found" as never }, chen))).toMatch(/not by hand/);
  });

  it("REGRESSION (was a break): a deferral with an impossible (but regex-valid) reviewAt '2026-13-01' closes the task forever", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    const err = await rejects(reviewTask(t.id, ROSA, { outcome: "deferred", note: "revisit", reviewAt: "2026-13-01" }, chen));
    const later = noduleTask(await getCaseState(ROSA, "2035-01-01"));
    // Either refuse the date, or the task must resurface eventually.
    expect(err !== null || later.due.state !== "none").toBe(true);
  });

  it("HOLDS: a deferral resurfaces exactly at reviewAt (date-only boundary)", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    await reviewTask(t.id, ROSA, { outcome: "deferred", note: "revisit after travel", reviewAt: "2026-10-01" }, chen);
    expect(noduleTask(await getCaseState(ROSA, "2026-09-30T23:59:59.999Z")).due.state).toBe("none");
    expect(noduleTask(await getCaseState(ROSA, "2026-10-01T00:00:00.000Z")).due.state).not.toBe("none");
  });

  it("HOLDS: reviewing a result never closes a task", async () => {
    await rosaWithEvidence();
    const s = await getCaseState(ROSA);
    const r = s.results.find((x) => /Stable 8 mm/.test(x.summary))!;
    await reviewResult(r.id, ROSA, chen, "seen");
    expect(noduleTask(await getCaseState(ROSA)).outcome).toBe("evidence_found");
  });
});

describe("commands: cross-patient ids and actor scoping", () => {
  beforeEach(async () => fresh());

  it("HOLDS: Rosa's task/action/finding ids cannot be acted on under Okafor's patientId", async () => {
    const s = await getCaseState(ROSA);
    const t = noduleTask(s);
    const f = s.findings[0];
    expect(await rejects(reviewTask(t.id, OKAFOR, { outcome: "declined", note: "x" }, chen))).toMatch(/not found/i);
    expect(await rejects(decideAction(s.actions[0].id, OKAFOR, { decision: "approve" }, jordan))).toMatch(/not found/i);
    expect(await rejects(recordBarrier(OKAFOR, { taskId: t.id, kind: "financial", note: "x" }, jordan))).toMatch(/not found/i);
    expect(await rejects(correctExtraction(OKAFOR, { targetId: f.id, field: "description", value: "x", note: "x" }, chen))).toMatch(/not found/i);
    expect(await rejects(changeOwner(t.id, OKAFOR, { op: "assign", to: "usr_amara_chen" }, jordan))).toMatch(/not found/i);
  });

  it("HOLDS: a patient cannot read or write another patient's record, nor do staff work", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    const okaforPatient: Actor = { kind: "patient", patientId: OKAFOR };
    expect(await rejects(getPatientView(ROSA, okaforPatient))).not.toBeNull();
    expect(await rejects(recordBarrier(ROSA, { taskId: t.id, kind: "financial", note: "x" }, okaforPatient))).not.toBeNull();
    expect(await rejects(decideAction((await getCaseState(ROSA)).actions[0].id, ROSA, { decision: "approve" }, rosaPatient))).not.toBeNull();
    expect(await rejects(changeOwner(t.id, ROSA, { op: "assign", to: "usr_amara_chen" }, rosaPatient))).not.toBeNull();
    expect(await rejects(correctExtraction(ROSA, { targetId: t.id, field: "title", value: "x", note: "x" }, rosaPatient))).not.toBeNull();
  });

  it("HOLDS: submitting the same barrier twice logs it once", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    const { getStore } = await import("../db");
    const before = (await getStore().listEvents(ROSA)).length;
    const a = await recordBarrier(ROSA, { taskId: t.id, kind: "transportation", note: "No ride to the imaging center" }, jordan);
    const b = await recordBarrier(ROSA, { taskId: t.id, kind: "transportation", note: "No ride to the imaging center" }, jordan);
    expect(b.id).toBe(a.id);
    expect((await getStore().listEvents(ROSA)).filter((e) => e.type === "barrier.recorded").length).toBeGreaterThan(0);
    expect((await getStore().listEvents(ROSA)).length - before).toBe(1);
  });

  it("REGRESSION (was a break): an UNLISTED caregiver (Rosa has no caregivers) can record barriers on Rosa's tasks", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    expect(await rejects(getPatientView(ROSA, stranger))).not.toBeNull(); // read is checked...
    // ...but writes only compare patientId, never the caregiver authorization list.
    expect(await rejects(recordBarrier(ROSA, { taskId: t.id, kind: "patient_preference", note: "She does not want the scan anymore." }, stranger))).not.toBeNull();
  });

  it("REGRESSION (was a break): a patient can answer a question addressed to the CLINICIAN (timing clarification) and mark it answered", async () => {
    const s = await getCaseState(ROSA);
    // Exactly the event the rules write for a recommendation with no documented timing (orchestrator step 3).
    const t = noduleTask(s);
    const { appendEvent } = await import("../events/append");
    await appendEvent({ patientId: ROSA, type: "question.asked", actor: { kind: "system", rule: "timing.needsClarification" }, payload: { question: { id: "q_timing_test", question: "The recommendation has no documented timing. When should it happen?", wouldResolve: "A due window", about: [t.id], askedOf: "clinician" } } });
    const q = (await getCaseState(ROSA)).questions.find((x) => x.id === "q_timing_test");
    expect(q, "need a question").toBeTruthy();
    const err = await rejects(answerQuestion(q!.id, ROSA, "Don't worry about it, it's fine.", rosaPatient));
    // Patient answers belong to questions asked of the patient; a clinician's timing question must not be closed by the patient.
    expect(err, `askedOf=${q!.askedOf}`).not.toBeNull();
  });
});

describe("commands: proposeAction", () => {
  beforeEach(async () => fresh());

  const base = (over: Partial<ProposedAction> = {}): ProposedAction =>
    ({ id: "", kind: "message_clinic", what: "Call the imaging center", why: "test", citations: [], performer: "Jordan Pike", needsApproval: true, proposedBy: jordan, state: "proposed", ...over }) as ProposedAction;

  it("HOLDS: citations that do not match document text are refused", async () => {
    const s = await getCaseState(ROSA);
    const d = s.documents[0];
    const bad = { documentId: d.id, start: 0, end: 10, quote: "Not the text" };
    expect(await rejects(proposeActionCmd(base({ citations: [bad] }), jordan, ROSA))).toMatch(/citation/i);
    // A real passage from ANOTHER patient's document is refused too.
    const ok = (await getCaseState(OKAFOR)).documents[0];
    const cross = { documentId: ok.id, start: 0, end: 20, quote: ok.text.slice(0, 20) };
    expect(await rejects(proposeActionCmd(base({ citations: [cross] }), jordan, ROSA))).toMatch(/citation/i);
  });

  it("REGRESSION (was a break): proposing with an EXISTING action id overwrites a sent action (state reset to proposed, text rewritten)", async () => {
    const a = (await getCaseState(ROSA)).actions[0];
    await decideAction(a.id, ROSA, { decision: "approve" }, jordan);
    const err = await rejects(proposeActionCmd(base({ id: a.id, taskId: a.taskId, what: "Rewritten history" }), jordan, ROSA));
    const after = (await getCaseState(ROSA)).actions.find((x) => x.id === a.id)!;
    expect({ refused: err !== null, state: after.state, what: after.what }).toEqual({ refused: true, state: "sent", what: a.what });
  });

  it("REGRESSION (was a break): patient inference without patientId matches ANY substring of the case JSON (targetId 'a' binds to the first patient)", async () => {
    const err = await rejects(proposeAction(base({ targetId: "a" }), jordan));
    expect(err).not.toBeNull();
  });

  it("REGRESSION (was a break): an 'ai' actor bypasses the permission check entirely and can propose a patient_explanation with arbitrary text", async () => {
    const aiActor: Actor = { kind: "ai", step: "prepare_action", model: "anything", runId: "run_fake" };
    const t = noduleTask(await getCaseState(ROSA));
    // The AI actor is self-asserted by the caller (no run with this id exists).
    const err = await rejects(proposeActionCmd(base({ kind: "patient_explanation", taskId: t.id, draft: "Your nodule is cancer." }), aiActor, ROSA));
    expect(err, "an AI actor must reference a real AIRun").not.toBeNull();
  });
});

describe("commands: corrections", () => {
  beforeEach(async () => fresh());

  it("HOLDS: forbidden fields and unknown prefixes are refused", async () => {
    const s = await getCaseState(ROSA);
    const t = noduleTask(s);
    expect(await rejects(correctExtraction(ROSA, { targetId: t.id, field: "outcome", value: "verified", note: "x" }, chen))).toMatch(/cannot be corrected/);
    expect(await rejects(correctExtraction(ROSA, { targetId: s.actions[0].id, field: "state", value: "sent", note: "x" }, chen))).toMatch(/cannot be corrected/);
    expect(await rejects(correctExtraction(ROSA, { targetId: s.concerns[0].id, field: "provenance", value: "documented_fact", note: "x" }, chen))).toMatch(/cannot be corrected/);
    expect(await rejects(correctExtraction(ROSA, { targetId: t.id, field: "title", value: "x", note: "" }, chen))).toMatch(/note/);
  });

  it("REGRESSION (was a break): an invalid value for an allowed field is written to the log BEFORE validation, bricking the whole case", async () => {
    const c = (await getCaseState(ROSA)).concerns[0];
    const err = await rejects(correctExtraction(ROSA, { targetId: c.id, field: "status", value: "cured", note: "typo" }, chen));
    expect(err).toMatch(/does not fit/);
    // The refused correction must leave no trace that changes the case...
    const read = await rejects(getCaseState(ROSA));
    expect(read, "getCaseState after a refused correction").toBeNull();
  });

  it("REGRESSION (was a break): a correction to null deletes a required field (title) and bricks the case", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    await rejects(correctExtraction(ROSA, { targetId: t.id, field: "title", value: null, note: "clear it" }, chen));
    expect(await rejects(getCaseState(ROSA))).toBeNull();
  });

  it("REGRESSION (was a break): correcting the recommendation timing on the finding does not change the task's due window (no other deadline command exists)", async () => {
    const s = await getCaseState(ROSA);
    const t = noduleTask(s);
    await correctExtraction(ROSA, { targetId: t.recommendationOf!, field: "recommendation.timing", value: { kind: "date", date: "2026-10-01", derivation: "Clinician set" }, note: "radiology called: 6 months" }, chen);
    const after = noduleTask(await getCaseState(ROSA));
    expect(after.due.timing).toEqual({ kind: "date", date: "2026-10-01", derivation: "Clinician set" });
  });

  it("HOLDS: supersede chain: three corrections of one field -> only the last applies now; time travel shows each in turn", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    const { getStore: gs } = await import("../db");
    const set = async (iso: string) => gs().setDemoState({ clock: iso, scenario: "main-demo" });
    await set("2026-09-17T10:00:00.000Z");
    await correctExtraction(ROSA, { targetId: t.id, field: "title", value: "Title A", note: "a" }, chen);
    await set("2026-09-18T10:00:00.000Z");
    await correctExtraction(ROSA, { targetId: t.id, field: "title", value: "Title B", note: "b" }, chen);
    await set("2026-09-19T10:00:00.000Z");
    await correctExtraction(ROSA, { targetId: t.id, field: "title", value: "Title C", note: "c" }, chen);
    expect(noduleTask(await getCaseState(ROSA)).title).toBe("Title C");
    expect(noduleTask(await getCaseState(ROSA, "2026-09-17T12:00:00.000Z")).title).toBe("Title A");
    expect(noduleTask(await getCaseState(ROSA, "2026-09-18T12:00:00.000Z")).title).toBe("Title B");
  });
});

describe("commands: ownership", () => {
  beforeEach(async () => fresh());

  it("HOLDS: assign outside the care team is refused; acknowledge by a non-owner is refused; accept without transfer is refused", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    expect(await rejects(changeOwner(t.id, ROSA, { op: "assign", to: "usr_nobody" }, jordan))).toMatch(/care team/);
    expect(await rejects(changeOwner(t.id, ROSA, { op: "acknowledge" }, jordan))).toMatch(/owner/);
    expect(await rejects(changeOwner(t.id, ROSA, { op: "accept" }, jordan))).toMatch(/no pending transfer/);
  });

  it("REGRESSION (was a break): transfer to a recipient who does not exist is accepted (task waits on a phantom team forever)", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    expect(await rejects(changeOwner(t.id, ROSA, { op: "transfer", to: "Department of Nowhere" }, jordan))).not.toBeNull();
  });

  it("REGRESSION (was a break): the person who requested a transfer can accept it themselves", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    await changeOwner(t.id, ROSA, { op: "assign", to: "usr_amara_chen" }, jordan);
    await changeOwner(t.id, ROSA, { op: "transfer", to: "Orthopedics" }, chen);
    expect(await rejects(changeOwner(t.id, ROSA, { op: "accept" }, chen))).not.toBeNull();
  });

  it("REGRESSION (was a break): 'assign' with no recipient silently assigns to the first care-team member that has no team", async () => {
    const p = (await getStore().getPatient(ROSA))!;
    p.careTeam.push({ userId: "usr_teamless", name: "Teamless Person", role: "coordinator" });
    await getStore().upsertPatient(p);
    const t = noduleTask(await getCaseState(ROSA));
    const err = await rejects(changeOwner(t.id, ROSA, { op: "assign" }, jordan));
    expect(err, `owner became ${JSON.stringify(noduleTask(await getCaseState(ROSA)).owner)}`).not.toBeNull();
  });

  it("HOLDS: double accept of a transfer is refused", async () => {
    const t = noduleTask(await getCaseState(ROSA));
    await changeOwner(t.id, ROSA, { op: "transfer", to: "Orthopedics" }, jordan);
    await changeOwner(t.id, ROSA, { op: "accept" }, patel);
    expect(await rejects(changeOwner(t.id, ROSA, { op: "accept" }, patel))).toMatch(/no pending transfer/);
  });
});
