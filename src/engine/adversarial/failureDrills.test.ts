/**
 * PHASE 5 FAILURE DRILLS: the AI is slow, down, out of credits, or returns garbage.
 *
 * Each drill drives the REAL engine (ingest -> confirm -> pipeline -> rules -> projector) with a
 * model that misbehaves, and checks the same promises every time:
 *   1. Nothing is invented: no task, finding or closure appears from a failed or garbage call.
 *   2. Nothing is lost: the document stays in the case, and the failure is recorded (failed run,
 *      needs human review) so the screen can say "analysis incomplete".
 *   3. Nothing is closed by accident: an open follow-up stays open.
 *   4. It fails fast where retrying can't help, and never hangs on a slow model.
 */
import { beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Actor } from "@/shared/types";
import { setStore, getStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker, isPermanent, ModelUnavailableError, type ModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo } from "../demo/scenario";
import { ingestDocument } from "../pipeline/ingest";
import { confirmDocument } from "../commands";
import { getCaseState } from "../index";
import { CONFIG } from "../config";

const ROSA = "pat_rosa_delgado";
const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const CT = `Patient: Rosa Delgado    DOB: 04/17/1968    MRN: FIC-204417
FOLLOW-UP CT CHEST (LOW DOSE)
Exam date: 09/30/2026
Findings: The previously noted 8 mm right upper lobe nodule is unchanged.
Impression: Stable 8 mm nodule.`;

let behave: (step: string, title: string) => "ok" | "slow" | "down" | "credits" | "garbage" | "invented" = () => "ok";
const attempts: Record<string, number> = {};

const lastTitle = (prompt: string) => {
  const all = [...prompt.matchAll(/<document [^>]*title="([^"]*)"/g)];
  return all.length ? all[all.length - 1][1] : "";
};

const drill: ModelInvoker = async (call) => {
  const title = lastTitle(call.prompt);
  const mode = behave(call.step, title);
  attempts[`${call.step}|${mode}`] = (attempts[`${call.step}|${mode}`] ?? 0) + 1;
  if (mode === "slow") await new Promise((r) => setTimeout(r, 400));
  if (mode === "down") throw Object.assign(new Error("Connection error: ECONNRESET"), { status: undefined });
  if (mode === "credits") throw Object.assign(new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}'), { status: 400 });
  if (mode === "garbage") return { output: { nonsense: true, findings: "lol" } };
  if (mode === "invented")
    return {
      output: {
        findings: [
          {
            description: "Invented 2 cm mass",
            quote: "There is a new 2 cm spiculated mass in the left lung.",
            location: "left lung",
            laterality: "left",
            incidental: true,
            previously_documented: false,
            no_follow_up_needed: false,
            no_follow_up_quote: null,
            recommendation: {
              text: "Recommend PET-CT within 2 weeks.",
              modality: "PET-CT",
              body_site: "chest",
              timing: { kind: "interval", timing_words: "within 2 weeks", date: null, range_from: null, range_to: null, min_value: 2, max_value: null, unit: "weeks", anchor_words: null, condition: null },
              conditions: [],
            },
            confidence: { level: "high", uncertainty: [], would_resolve: null },
          },
        ],
        embedded_instructions: [],
      },
    };
  return scriptedInvoker(call);
};

async function fresh() {
  setStore(new MemoryStore());
  process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-drill-"));
  for (const k of Object.keys(attempts)) delete attempts[k];
  behave = () => "ok";
  setModelInvoker(drill);
  await resetDemo(["rosa-delgado"]);
}

async function addCt(title: string) {
  const d = await ingestDocument({ text: CT, patientId: ROSA, type: "imaging_report", title, occurredAt: "2026-09-30", author: "Samuel Okoro, MD", organization: "Lakeview Imaging Center", actor: chen });
  return confirmDocument(d.id, { patientId: ROSA }, chen, { runPipeline: "inline" });
}

async function snapshot() {
  const s = await getCaseState(ROSA);
  const nodule = s.tasks.find((t) => t.kind === "follow_up_recommendation")!;
  return { s, nodule, taskCount: s.tasks.length, findingCount: s.findings.length };
}

describe("Phase 5 failure drills", () => {
  beforeEach(async () => fresh());

  it("AI SLOW: a stuck call is abandoned at the time limit; nothing invented, nothing closed, the failure is recorded", async () => {
    const before = await snapshot();
    const limit = CONFIG.stepTimeoutMs;
    (CONFIG as { stepTimeoutMs: number }).stepTimeoutMs = 100;
    behave = (step, title) => (title === "Drill: slow" && step === "review_completion" ? "slow" : "ok");
    const t0 = Date.now();
    try {
      await addCt("Drill: slow");
    } finally {
      (CONFIG as { stepTimeoutMs: number }).stepTimeoutMs = limit;
    }
    expect(Date.now() - t0).toBeLessThan(15_000);
    const after = await snapshot();
    expect(after.nodule.outcome).toBe(before.nodule.outcome);
    expect(after.s.documents.some((d) => d.title === "Drill: slow")).toBe(true);
    const runs = await getStore().listRuns(ROSA);
    expect(runs.some((r) => r.step === "review_completion" && r.status === "failed" && /timed out/i.test(r.error ?? "") && r.needsHumanReview)).toBe(true);
  });

  it("AI DOWN: every call fails; the document is kept, the failure is visible, and no follow-up changes", async () => {
    const before = await snapshot();
    behave = (_step, title) => (title === "Drill: down" ? "down" : "ok");
    await addCt("Drill: down");
    const after = await snapshot();
    expect(after.taskCount).toBe(before.taskCount);
    expect(after.findingCount).toBe(before.findingCount);
    expect(after.nodule.outcome).toBe(before.nodule.outcome);
    expect(after.s.documents.some((d) => d.title === "Drill: down")).toBe(true);
    const failed = (await getStore().listRuns(ROSA)).filter((r) => r.status === "failed");
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((r) => r.needsHumanReview)).toBe(true);
    // transient errors ARE retried (network blips recover)
    expect(attempts["find_incidental|down"]).toBe(CONFIG.maxStepRetries + 1);
  });

  it("OUT OF CREDITS: fails fast (no pointless retries), keeps the document, changes nothing", async () => {
    const before = await snapshot();
    behave = (_step, title) => (title === "Drill: credits" ? "credits" : "ok");
    await addCt("Drill: credits");
    const after = await snapshot();
    expect(attempts["find_incidental|credits"]).toBe(1);
    expect(after.taskCount).toBe(before.taskCount);
    expect(after.nodule.outcome).toBe(before.nodule.outcome);
    const failed = (await getStore().listRuns(ROSA)).filter((r) => r.status === "failed" && /credit balance/i.test(r.error ?? ""));
    expect(failed.length).toBeGreaterThan(0);
  });

  it("GARBAGE OUTPUT: schema-invalid answers are rejected, never turned into facts", async () => {
    const before = await snapshot();
    behave = (step, title) => (title === "Drill: garbage" && step === "find_incidental" ? "garbage" : "ok");
    await addCt("Drill: garbage");
    const after = await snapshot();
    expect(after.findingCount).toBe(before.findingCount);
    expect(after.taskCount).toBe(before.taskCount);
    const runs = await getStore().listRuns(ROSA);
    expect(runs.some((r) => r.step === "find_incidental" && r.status === "failed" && /schema/i.test(r.error ?? ""))).toBe(true);
  });

  it("CONFIDENT GARBAGE: a well-formed answer that invents a finding is rejected by the citation check", async () => {
    const before = await snapshot();
    behave = (step, title) => (title === "Drill: invented" && step === "find_incidental" ? "invented" : "ok");
    await addCt("Drill: invented");
    const after = await snapshot();
    expect(after.s.findings.some((f) => /2 cm|spiculated/i.test(f.description))).toBe(false);
    expect(after.s.tasks.some((t) => /PET/i.test(t.title))).toBe(false);
    expect(after.taskCount).toBe(before.taskCount);
  });

  it("isPermanent: credit, budget, auth and bad-request errors are not retried; network errors are", () => {
    expect(isPermanent(Object.assign(new Error("credit balance is too low"), { status: 400 }))).toBe(true);
    expect(isPermanent(new ModelUnavailableError("Budget reached: $17.90 of $17.90"))).toBe(true);
    expect(isPermanent(Object.assign(new Error("invalid x-api-key"), { status: 401 }))).toBe(true);
    expect(isPermanent(new Error("Connection error: ECONNRESET"))).toBe(false);
    expect(isPermanent(Object.assign(new Error("Overloaded"), { status: 529 }))).toBe(false);
    expect(isPermanent(new Error("Model call timed out after 90s"))).toBe(false);
  });
});
