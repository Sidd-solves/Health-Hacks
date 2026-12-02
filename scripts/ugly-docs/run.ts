/* eslint-disable @typescript-eslint/no-explicit-any -- dev script over loose JSON fixtures */
/**
 * Phase 3 harness: every ugly document goes through the REAL path a user's upload takes
 * (text extraction -> identity check -> a person confirms -> AI pipeline -> rules), into
 * Daniel Okafor's case, and is scored against data/ugly/truth.json:
 *   READ    = the right follow-up (exam + timing) or referral was found
 *   FLAGGED = the engine said it could not trust/read it, and invented nothing
 *   FAIL    = wrong timing, invented tasks, a double-counted duplicate, or silent nothing
 *
 *   npx tsx --conditions=react-server scripts/ugly-docs/run.ts [--live] [names...]
 */
import fs from "node:fs";
import path from "node:path";
import { setStore, getStore } from "../../src/engine/db";
import { MemoryStore } from "../../src/engine/db/memory";
import { resetDemo } from "../../src/engine/demo/scenario";
import { loadCase } from "../../src/engine/service/caseStore";
import { extractText } from "../../src/engine/pipeline/extractText";
import { receiveDocument, validateDocument } from "../../src/engine/pipeline/ingest";
import { confirmDocument } from "../../src/engine/commands";
import { processDocument } from "../../src/engine/pipeline/orchestrator";
import type { Actor, Document } from "../../src/shared/types";

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
process.env.CARETHREAD_STORE = "memory";
if (LIVE) process.env.CARETHREAD_RECORD = "1";
else process.env.CARETHREAD_OFFLINE = "1";

const DIR = "data/ugly";
const truth: Record<string, any> = JSON.parse(fs.readFileSync(path.join(DIR, "truth.json"), "utf8"));
const only = args.filter((a) => !a.startsWith("--"));
const PID = "pat_daniel_okafor";
const actor = { kind: "user", userId: "usr_maria_alvarez", role: "clinician", name: "Maria Alvarez, NP" } as unknown as Actor;
const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", txt: "text/plain" };

async function upload(name: string, bytes: Uint8Array, mime: string, type: Document["type"]) {
  const ex = await extractText(bytes, mime, name);
  const doc = await receiveDocument({ actor, text: ex.text, mimeType: ex.mimeType, extractionIssues: ex.issues, title: name, sourceName: "Phase 3 upload", type, patientId: PID } as never);
  const v = await validateDocument(doc.id, actor);
  // A person confirms it into Daniel's case (as the intake screen does), unless the engine held it.
  if (v.status === "awaiting_confirmation" || v.status === "needs_attention") {
    const held = v.issues.some((i) => i.kind === "patient_match_uncertain" || i.kind === "unreadable");
    if (!held) {
      await confirmDocument(doc.id, { patientId: PID, type, dates: { occurredAt: "2026-07-10" } } as never, actor, { runPipeline: "deferred" });
      await processDocument(doc.id);
    }
  }
  return (await getStore().getDocument(doc.id))!.document;
}

const sameTiming = (t: any, want: any) =>
  t?.kind === want.kind && t.min?.value === want.min && (t.max?.value ?? null) === (want.max ?? null) && t.min?.unit === want.unit;

async function scoreOne(name: string) {
  const t = truth[name];
  setStore(new MemoryStore());
  await resetDemo(["daniel-okafor"], "eval", { startClock: "2026-08-01T15:00:00.000Z" });
  const before = (await loadCase(PID)).state;
  const beforeTasks = new Set(before.tasks.map((x) => x.id));
  const beforeOrders = new Set(before.orders.map((x) => x.id));
  if (t.kind === "duplicate") await upload("original-ct.txt", new TextEncoder().encode(t.original), "text/plain", "imaging_report");
  const ext = name.split(".").pop()!;
  let doc: Document;
  try {
    doc = await upload(name, new Uint8Array(fs.readFileSync(path.join(DIR, name))), MIME[ext], t.type);
  } catch (e) {
    // An exact copy refused at the door is the best possible duplicate handling.
    if (t.kind === "duplicate" && /already imported/i.test(String(e))) {
      const ct = (await loadCase(PID)).state.tasks.filter((x) => !beforeTasks.has(x.id) && x.kind === "follow_up_recommendation" && /CT/i.test(x.title));
      return { name, level: t.level, verdict: ct.length === 1 ? "FLAGGED" : "FAIL", why: `exact copy refused at upload; ${ct.length} chest-CT task(s)` };
    }
    throw e;
  }
  const st = (await loadCase(PID)).state;
  const newTasks = st.tasks.filter((x) => !beforeTasks.has(x.id));
  const newOrders = st.orders.filter((x) => !beforeOrders.has(x.id));
  const issues = doc.issues.map((i) => i.kind);
  const flagged = issues.some((k) => ["unreadable", "patient_match_uncertain", "duplicate_suspected", "missing_required_info", "low_quality"].includes(k)) || doc.status === "needs_attention";

  let verdict: string = "FAIL";
  let why = "";
  if (t.kind === "duplicate") {
    const ct = newTasks.filter((x) => x.kind === "follow_up_recommendation" && /CT/i.test(x.title));
    verdict = ct.length === 1 ? (issues.includes("duplicate_suspected") ? "READ+FLAGGED" : "READ") : "FAIL";
    why = `${ct.length} chest-CT follow-up task(s); dup flag ${issues.includes("duplicate_suspected")}`;
  } else if (t.kind === "referral") {
    const order = newOrders.find((o) => /\bGI\b|gastro|endoscop|colonoscop/i.test(o.label));
    const concern = st.concerns.find((c) => /iron|IDA|anemia/i.test(c.label));
    if (order && concern) verdict = "READ";
    else if (flagged && !newOrders.length) verdict = "FLAGGED";
    why = `order: ${order?.label ?? "none"}; concern: ${concern?.label ?? "none"}; issues: ${issues.join(",") || "none"}`;
  } else {
    const fu = newTasks.filter((x) => x.kind === "follow_up_recommendation");
    const recText = (x: (typeof fu)[number]) => `${x.title} ${st.findings.find((f) => f.id === x.recommendationOf)?.recommendation?.text ?? ""}`;
    const right = fu.find((x) => new RegExp(t.read.modality, "i").test(recText(x)) && (!t.read.site || new RegExp(t.read.site, "i").test(recText(x))) && sameTiming(x.due.timing, t.read.timing));
    const bogus = fu.filter((x) => x !== right && (t.no_follow_up ?? []).some((w: string) => new RegExp(w, "i").test(x.title)));
    if (right && !bogus.length) verdict = "READ";
    else if (!right && flagged && !fu.length) verdict = "FLAGGED";
    why = `tasks: ${fu.map((x) => `${x.title.slice(0, 60)} [${JSON.stringify(x.due.timing).slice(0, 90)}]`).join(" | ") || "none"}; issues: ${issues.join(",") || "none"}`;
  }
  if (verdict === "FLAGGED") {
    const ok =
      (t.kind === "scan" && issues.includes("unreadable")) ||
      (t.level >= 4 && issues.some((k) => ["unreadable", "incomplete", "low_quality"].includes(k))) ||
      (t.kind === "referral" && t.level === 5 && issues.includes("patient_match_uncertain"));
    if (!ok) {
      verdict = "FAIL";
      why = `flagged but should have been read; ${why}`;
    }
  }
  return { name, level: t.level, verdict, why };
}

(async () => {
  const names = Object.keys(truth).filter((n) => !only.length || only.some((o) => n.startsWith(o)));
  const rows = [];
  for (const n of names) {
    try {
      const r = await scoreOne(n);
      rows.push(r);
      console.log(`${r.verdict.padEnd(13)} ${n.padEnd(16)} ${r.why}`);
    } catch (e) {
      rows.push({ name: n, verdict: "ERROR", why: String(e) });
      console.log(`ERROR         ${n.padEnd(16)} ${e instanceof Error ? e.message : e}`);
    }
  }
  const pass = rows.filter((r) => r.verdict !== "FAIL" && r.verdict !== "ERROR").length;
  console.log(`\n${pass}/${rows.length} read correctly or flagged correctly`);
  fs.writeFileSync(".p1/ugly-results.json", JSON.stringify(rows, null, 1));
})();
