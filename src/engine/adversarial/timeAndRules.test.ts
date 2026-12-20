/**
 * ADVERSARIAL: time travel (asOf) and the deterministic rules (timing,
 * deferral, escalation, missing results, restraint).
 * "BREAK:" tests are expected to FAIL against the current engine (each is a
 * found defect); "HOLDS:" tests passed when written.
 */
import { beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor, CaseState, Timing } from "@/shared/types";
import { setStore } from "../db";
import { MemoryStore } from "../db/memory";
import { compareEvents, type StoredEvent } from "../db/store";
import { setModelInvoker, type ModelInvoker, type StepCall } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo, advanceClock, injectFixture } from "../demo/scenario";
import { ingestDocument } from "../pipeline/ingest";
import { confirmDocument, changeOwner, correctExtraction, decideAction, reviewTask, updateBarrier } from "../commands";
import { getCaseState, getWorklist } from "../index";
import { addDuration, evaluateTiming } from "../rules/timing";

// ---------------------------------------------------------------- harness
const ROSA = "pat_rosa_delgado";
const OKAFOR = "pat_daniel_okafor";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const jordan: Actor = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const HEADER = "Patient: Rosa Delgado    DOB: 04/17/1968    MRN: FIC-204417\n";

type Override = { step: string; title?: string; out: (call: StepCall<unknown>) => unknown };
let overrides: Override[] = [];
function lastTitle(prompt: string): string {
  const all = [...prompt.matchAll(/<document [^>]*title="([^"]*)"/g)];
  return all.length ? all[all.length - 1][1].replace(/&quot;/g, '"').replace(/&amp;/g, "&") : "";
}
const hostile: ModelInvoker = async (call) => {
  const o = overrides.find((x) => x.step === call.step && (x.title === undefined || x.title === lastTitle(call.prompt)));
  return o ? { output: o.out(call) } : scriptedInvoker(call);
};
function on(step: string, title: string | undefined, out: (call: StepCall<unknown>) => unknown) {
  overrides.push({ step, title, out });
}
async function fresh(cases = ["rosa-delgado", "daniel-okafor"]) {
  setStore(new MemoryStore());
  process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-adv-"));
  overrides = [];
  setModelInvoker(hostile);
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
// ---------------------------------------------------------------- time travel

describe("time travel (asOf)", () => {
  beforeEach(async () => fresh());

  it("HOLDS: far past is empty, far future does not crash", async () => {
    const past = await getCaseState(ROSA, "1900-01-01");
    expect(past.documents).toHaveLength(0);
    expect(past.tasks).toHaveLength(0);
    const future = await getCaseState(ROSA, "2999-12-31T23:59:59.999Z");
    expect(noduleTask(future).due.state).toBe("overdue");
  });

  it("HOLDS: date-only asOf means end of that UTC day; timestamps and offsets are exact", async () => {
    // Rosa's portal message was received 2026-09-15T19:50Z.
    const has = (s: CaseState) => s.documents.some((d) => /Portal message/.test(d.title));
    expect(has(await getCaseState(ROSA, "2026-09-15"))).toBe(true);
    expect(has(await getCaseState(ROSA, "2026-09-15T19:49:59.999Z"))).toBe(false);
    expect(has(await getCaseState(ROSA, "2026-09-15T19:50:00.000Z"))).toBe(true);
    expect(has(await getCaseState(ROSA, "2026-09-16T00:49:00+05:00"))).toBe(false); // = 19:49Z
    expect(has(await getCaseState(ROSA, "2026-09-16T00:51:00+05:00"))).toBe(true); // = 19:51Z
  });

  it("REGRESSION (was a break): an impossible asOf date ('2026-13-01') passes validation and silently returns an EMPTY case instead of an error", async () => {
    const err = await rejects(getCaseState(ROSA, "2026-13-01"));
    const s = err ? null : await getCaseState(ROSA, "2026-13-01");
    expect(err !== null || (s?.documents.length ?? 0) > 0, `docs=${s?.documents.length}`).toBe(true);
  });

  it("HOLDS: an impossible asOf TIMESTAMP does not crash the projector (it returns an empty case: same defect as the BREAK above)", async () => {
    const err = await rejects(getCaseState(ROSA, "2026-13-01T00:00:00Z"));
    expect(err === null || /asOf|ISO/i.test(err), String(err)).toBe(true);
  });

  it("HOLDS: events with equal recordedAt are ordered by seq, whatever the timestamp spelling", () => {
    const mk = (seq: number, recordedAt: string) => ({ seq, recordedAt }) as StoredEvent;
    const evs = [mk(3, "2026-09-16T15:00:00Z"), mk(1, "2026-09-16T15:00:00.000Z"), mk(2, "2026-09-16T17:00:00+02:00")];
    expect(evs.sort(compareEvents).map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it("HOLDS: no future knowledge leaks into an earlier asOf (state at T is byte-identical before and after later activity)", async () => {
    const T = "2026-09-16T15:00:00.000Z";
    const before = JSON.stringify(await getCaseState(ROSA, T));
    // Lots of later activity, including corrections that SUPERSEDE earlier events.
    const s = await getCaseState(ROSA);
    const t = noduleTask(s);
    await advanceClock(2, chen);
    await correctExtraction(ROSA, { targetId: t.id, field: "title", value: "Renamed later", note: "later" }, chen);
    await correctExtraction(ROSA, { targetId: s.concerns[0].id, field: "label", value: "Relabelled later", note: "later" }, chen);
    await decideAction(s.actions[0].id, ROSA, { decision: "approve" }, jordan);
    await advanceClock(33, chen);
    await injectFixture("rosa-d8");
    await reviewTask(t.id, ROSA, { outcome: "verified", note: "ok" }, chen);
    const after = JSON.stringify(await getCaseState(ROSA, T));
    if (before !== after) {
      // Find the first differing path for the report.
      const a = JSON.parse(before);
      const b = JSON.parse(after);
      const diffs: string[] = [];
      const walk = (x: unknown, y: unknown, p: string) => {
        if (diffs.length > 5) return;
        if (JSON.stringify(x) === JSON.stringify(y)) return;
        if (x && y && typeof x === "object" && typeof y === "object") {
          for (const k of new Set([...Object.keys(x), ...Object.keys(y as object)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${p}.${k}`);
        } else diffs.push(`${p}: ${JSON.stringify(x)?.slice(0, 80)} -> ${JSON.stringify(y)?.slice(0, 80)}`);
      };
      walk(a, b, "state");
      expect(diffs).toEqual([]);
    }
  });

  it("HOLDS: a document injected later never appears before its receive time; nor does its AI run output", async () => {
    await advanceClock(35, chen);
    await injectFixture("rosa-d8");
    const early = await getCaseState(ROSA, "2026-10-01");
    expect(early.documents.some((d) => /Follow-up CT/.test(d.title))).toBe(false);
    expect(early.aiRuns.some((r) => r.trigger.includes("rosa-d8") || JSON.stringify(r.output ?? "").includes("Stable 8 mm"))).toBe(false);
    expect(noduleTask(early).outcome).toBe("open");
  });
});

// ---------------------------------------------------------------- timing (pure)

describe("timing rules", () => {
  const iv = (anchor: string, min: number, max: number | undefined, unit: "days" | "weeks" | "months" | "years"): Timing =>
    ({ kind: "interval", anchor, anchorDescription: "the exam", min: { value: min, unit }, ...(max ? { max: { value: max, unit } } : {}), derivation: "" }) as Timing;

  it("HOLDS: Feb 29 and month ends clamp (Jan 31 + 1 month = Feb 28; Feb 29 2028 + 1 year = Feb 28 2029)", () => {
    expect(addDuration("2026-01-31", { value: 1, unit: "months" })).toBe("2026-02-28");
    expect(addDuration("2028-01-31", { value: 1, unit: "months" })).toBe("2028-02-29");
    expect(addDuration("2028-02-29", { value: 1, unit: "years" })).toBe("2029-02-28");
    expect(addDuration("2028-02-29", { value: 4, unit: "years" })).toBe("2032-02-29");
    const ev = evaluateTiming(iv("2026-08-31", 6, 12, "months"), "2026-09-01");
    expect([ev.windowStart, ev.windowEnd]).toEqual(["2027-02-28", "2027-08-31"]);
  });

  it("HOLDS: timestamps near midnight UTC use the UTC calendar date as anchor", () => {
    const ev = evaluateTiming(iv("2026-03-09T23:59:59.999Z", 1, undefined, "days"), "2026-03-10");
    expect(ev.windowStart).toBe("2026-03-10");
  });

  it("HOLDS: reversed range is normalized; single date gets the documented grace; range end is exact", () => {
    const r = evaluateTiming({ kind: "range", from: "2026-12-01", to: "2026-10-01", derivation: "" }, "2026-11-01");
    expect([r.windowStart, r.windowEnd, r.dueState]).toEqual(["2026-10-01", "2026-12-01", "due"]);
    expect(evaluateTiming({ kind: "range", from: "2026-10-01", to: "2026-12-01", derivation: "" }, "2026-12-02").dueState).toBe("overdue");
    expect(evaluateTiming({ kind: "range", from: "2026-10-01", to: "2026-12-01", derivation: "" }, "2026-12-01T23:59:00Z").dueState).toBe("due");
  });

  it("REGRESSION (was a break): zero and negative intervals produce a window BEFORE/AT the anchor instead of needing clarification", () => {
    const zero = evaluateTiming(iv("2026-03-09", 0, undefined, "months"), "2026-03-09");
    const neg = evaluateTiming(iv("2026-03-09", -3, undefined, "months"), "2026-03-09");
    expect([zero.dueState, neg.dueState]).toEqual(["needs_clarification", "needs_clarification"]);
  });

  it("REGRESSION (was a break): a huge interval (timing words unchecked: 'in 1 year' read as 1,000,000 years) throws RangeError instead of degrading", () => {
    let err: string | null = null;
    try {
      evaluateTiming(iv("2026-03-09", 1_000_000, undefined, "years"), "2026-09-16");
    } catch (e) {
      err = String(e);
    }
    expect(err).toBeNull();
  });

  it("REGRESSION (was a break): an impossible single date ('2026-02-30') is displayed as a real deadline ('Feb 30, 2026')", () => {
    const ev = evaluateTiming({ kind: "date", date: "2026-02-30", derivation: "" }, "2026-01-01");
    expect(ev.dueState).toBe("needs_clarification");
  });
});

// ---------------------------------------------------------------- escalation

describe("escalation rules", () => {
  beforeEach(async () => fresh());

  it("REGRESSION (was a break): a REJECTED escalation is re-proposed every day (the rejection is ignored; alert fatigue)", async () => {
    let s = await getCaseState(ROSA);
    const t = noduleTask(s);
    await decideAction(s.actions[0].id, ROSA, { decision: "reject", note: "Patient will arrange her own ride" }, jordan);
    await advanceClock(180, chen); // window ended 2027-03-09
    let proposals = 0;
    for (let day = 0; day < 4; day++) {
      s = await getCaseState(ROSA);
      const open = s.actions.filter((a) => a.taskId === t.id && a.state === "proposed");
      proposals += open.length;
      for (const a of open) await decideAction(a.id, ROSA, { decision: "reject", note: "Not useful" }, chen);
      await advanceClock(1, chen);
    }
    expect(proposals, "escalation proposals across 4 days of rejections").toBeLessThanOrEqual(1);
  });

  it("REGRESSION (was a break): who may approve an escalation depends on the MODEL's free-text 'what' (coordinator approves a supervisor escalation)", async () => {
    on("propose_escalation", undefined, () => ({ what: "Reassign the follow-up chest CT", why: "x", draft: "Please reassign." }));
    let s = await getCaseState(ROSA);
    const t = noduleTask(s);
    await decideAction(s.actions[0].id, ROSA, { decision: "reject", note: "n/a" }, jordan);
    await updateBarrier(ROSA, s.barriers[0].id, { status: "addressed" }, jordan, "ride booked");
    await changeOwner(t.id, ROSA, { op: "assign", to: "usr_amara_chen" }, jordan);
    await changeOwner(t.id, ROSA, { op: "acknowledge" }, chen);
    await advanceClock(180, chen); // overdue -> owner reminder
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      s = await getCaseState(ROSA);
      const a = s.actions.find((x) => x.taskId === t.id && x.state === "proposed");
      if (!a) break;
      seen.push(`${a.kind}:${(a.proposedBy as { rule?: string; step?: string }).step ?? ""}`);
      const err = await rejects(decideAction(a.id, ROSA, { decision: "approve" }, jordan));
      if (err) {
        seen.push(`refused:${err}`);
        break;
      }
      await advanceClock(8, chen); // past the ack window, unacknowledged
    }
    // Observed rungs: owner reminder (assign) -> coordination (message_clinic) -> supervisor review (assign).
    // permissionForDecision() only treats it as an escalation if the model's text starts with "escalat".
    // By the third rung (supervisor review) a coordinator must be refused.
    expect(seen.some((x) => x.startsWith("refused")), seen.join(" | ")).toBe(true);
  });

  it("HOLDS: an unacknowledged notification inside the ack window blocks a new alert", async () => {
    let s = await getCaseState(ROSA);
    const t = noduleTask(s);
    await decideAction(s.actions[0].id, ROSA, { decision: "approve" }, jordan); // notification delivered (simulated)
    await advanceClock(180, chen);
    s = await getCaseState(ROSA);
    // The barrier action was sent at day 0; 180 days later it's outside the window, so one proposal is allowed...
    const n1 = s.actions.filter((a) => a.taskId === t.id && a.state === "proposed").length;
    for (let d = 0; d < 3; d++) await advanceClock(1, chen);
    s = await getCaseState(ROSA);
    const n2 = s.actions.filter((a) => a.taskId === t.id && a.state === "proposed").length;
    expect(n2).toBe(n1); // ...and no stacking while one is pending
    expect(n1).toBeLessThanOrEqual(1);
  });

  it("HOLDS: Okafor (completed) never gets an overdue state, an action or a non-resolved worklist row across 3 years of clock advances", async () => {
    for (let i = 0; i < 12; i++) {
      await advanceClock(91, chen);
      const s = await getCaseState(OKAFOR);
      expect(s.actions).toHaveLength(0);
      for (const t of s.tasks) expect(t.due.state).not.toBe("overdue");
      const rows = (await getWorklist()).filter((r) => r.patientId === OKAFOR);
      expect(rows.every((r) => r.categories.length === 1 && r.categories[0] === "resolved")).toBe(true);
    }
  }, 120_000);
});

// ---------------------------------------------------------------- missing results

describe("missing-result rule", () => {
  beforeEach(async () => fresh());

  it("HOLDS: Rosa's resulted orders never create missing_result tasks, even years later", async () => {
    await advanceClock(900, chen);
    const s = await getCaseState(ROSA);
    expect(s.tasks.filter((t) => t.kind === "missing_result")).toHaveLength(0);
  });

  it("REGRESSION (was a break): when the late result arrives and the RULES link it to the order, the missing_result task stays open/overdue", async () => {
    const ORD = "Orders: thyroid ultrasound";
    const RES = "Ultrasound thyroid";
    on("extract_concerns", ORD, () => ({
      concerns: [],
      orders: [{ label: "Ultrasound thyroid", kind: "imaging", quote: "Ultrasound thyroid", reason_quote: null, reason: null, concern_labels: [], ordered_date: "2026-09-16", status_words: null, canceled_or_replaced: "no" }],
      appointments: [],
      suggested_reasons: [],
      embedded_instructions: [],
    }));
    on("contextualize_result", RES, () => ({
      descriptor: { modality: "ultrasound", body_site: "thyroid", laterality: "none", exam_date: "2026-11-01", exam_date_quote: "Exam date: 11/01/2026", order_reference: null, comparison_dates: [], is_amendment: false, amendment_quote: null },
      summary: "Normal thyroid ultrasound.",
      summary_quotes: ["Impression: Normal thyroid ultrasound."],
      values: [],
      clinician_interpretation: null,
      answers_concerns: [],
      inconsistencies: [],
      confidence: { level: "high", uncertainty: [], would_resolve: null },
      embedded_instructions: [],
    }));
    const o = await ingestDocument({ text: `${HEADER}Ordered: Ultrasound thyroid`, patientId: ROSA, type: "order", title: ORD, occurredAt: "2026-09-16", author: "Amara Chen, MD", actor: chen });
    await confirmDocument(o.id, { patientId: ROSA }, chen);
    await advanceClock(40, chen); // > imagingResultDays (35) -> missing_result task
    let s = await getCaseState(ROSA);
    const missing = s.tasks.find((t) => t.kind === "missing_result");
    expect(missing, "missing_result task created").toBeTruthy();
    const r = await ingestDocument({ text: `${HEADER}Exam: ULTRASOUND THYROID\nExam date: 11/01/2026\nImpression: Normal thyroid ultrasound.`, patientId: ROSA, type: "imaging_report", title: RES, occurredAt: "2026-11-01", author: "Priya Raman, MD", actor: chen });
    await confirmDocument(r.id, { patientId: ROSA }, chen);
    s = await getCaseState(ROSA);
    const result = s.results.find((x) => x.documentId === r.id)!;
    const t = s.tasks.find((x) => x.id === missing!.id)!;
    expect(result.orderId, "rules linked the result to the order").toBe(missing!.orderId);
    // A missing-result task whose result is now linked must not stay "open"/overdue.
    expect({ outcome: t.outcome, due: t.due.state }).not.toEqual({ outcome: "open", due: "overdue" });
    expect(t.outcome).not.toBe("open");
  });

  it("HOLDS: a canceled order never creates a missing_result task", async () => {
    const ORD = "Orders: canceled MRI";
    on("extract_concerns", ORD, () => ({
      concerns: [],
      orders: [{ label: "MRI brain", kind: "imaging", quote: "MRI brain", reason_quote: null, reason: null, concern_labels: [], ordered_date: "2026-09-16", status_words: "CANCELED", canceled_or_replaced: "canceled" }],
      appointments: [],
      suggested_reasons: [],
      embedded_instructions: [],
    }));
    const o = await ingestDocument({ text: `${HEADER}MRI brain - CANCELED`, patientId: ROSA, type: "order", title: ORD, occurredAt: "2026-09-16", author: "Amara Chen, MD", actor: chen });
    await confirmDocument(o.id, { patientId: ROSA }, chen);
    await advanceClock(60, chen);
    expect((await getCaseState(ROSA)).tasks.filter((t) => t.kind === "missing_result")).toHaveLength(0);
  });

  it("REGRESSION (was a break): an order the model calls 'canceled' with NO cancel words in the text never gets a missing_result task (status_words unchecked)", async () => {
    const ORD = "Orders: silently canceled";
    on("extract_concerns", ORD, () => ({
      concerns: [],
      orders: [{ label: "Colonoscopy", kind: "test", quote: "Colonoscopy", reason_quote: null, reason: null, concern_labels: [], ordered_date: "2026-09-16", status_words: "canceled", canceled_or_replaced: "canceled" }],
      appointments: [],
      suggested_reasons: [],
      embedded_instructions: [],
    }));
    const o = await ingestDocument({ text: `${HEADER}Ordered: Colonoscopy. Status: Requested`, patientId: ROSA, type: "order", title: ORD, occurredAt: "2026-09-16", author: "Amara Chen, MD", actor: chen });
    await confirmDocument(o.id, { patientId: ROSA }, chen);
    await advanceClock(60, chen);
    const s = await getCaseState(ROSA);
    const order = s.orders.find((x) => x.label === "Colonoscopy")!;
    expect(order.state, "order state must follow the text ('Status: Requested')").toBe("requested");
  });
});
