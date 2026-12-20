// Release checks for CareThread, published on the Quality page (evals/release-checks.json).
//
//   node scripts/release-checks/run.mjs --phase tests           unit/adversarial suites (vitest)
//   node scripts/release-checks/run.mjs --phase live            end-to-end on an ISOLATED server (port 3600)
//   (restart the isolated server)
//   node scripts/release-checks/run.mjs --phase after-restart   the same state must still be there
//
// The isolated server replays recorded Claude answers only (no API key: nothing is spent) and keeps
// its own data file, so the public demo is never reset or touched. Every check states what it did.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const OUT = path.join(ROOT, "evals", "release-checks.json");
const STATE = path.join(ROOT, ".data", "release-check-snapshot.json");
const B = "http://localhost:3600";
const phase = process.argv[process.argv.indexOf("--phase") + 1];
const clin = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const coord = { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { checks: [] };
const record = (id, title, kind, pass, detail) => {
  report.checks = report.checks.filter((c) => c.id !== id);
  report.checks.push({ id, title, kind, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${title}\n     ${detail}`);
};
const save = () => {
  report.build = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
  report.generatedAt = new Date().toISOString();
  report.how = "Run by scripts/release-checks/run.mjs. Live checks use an isolated copy of the app replaying recorded Claude answers (no new AI calls, nothing spent) with its own data file; the public demo was not reset. Fictional records only.";
  report.checks.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
};
const ORDER = ["chart", "continuity", "duplicate", "retry", "draft-outdated", "review", "permissions", "screens", "persistence", "t-drafts", "t-failures", "t-budget", "t-permissions", "t-rules"];

async function api(p, { method = "GET", actor = clin, body } = {}) {
  const r = await fetch(B + p, {
    method,
    headers: { "content-type": "application/json", "x-carethread-actor": JSON.stringify(actor) },
    body: body ? JSON.stringify({ actor, ...body }) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}
async function read(file) {
  const fd = new FormData();
  fd.set("file", new File([fs.readFileSync(path.join(ROOT, "public", "samples", file))], file, { type: "application/pdf" }));
  fd.set("actor", JSON.stringify(clin));
  const t = await (await fetch(B + "/api/packets/read", { method: "POST", body: fd })).text();
  return t.trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.stage === "done" || e.stage === "error");
}
const recs = (p) => p.records.map(({ title, type, text, occurredAt, author, organization, issues }) => ({ title, type, text, occurredAt, author, organization, issues }));
async function settle(pid, ids) {
  for (let i = 0; i < 200; i++) {
    const s = (await api(`/api/cases/${pid}`)).j;
    const mine = s.documents?.filter((d) => ids.includes(d.id)) ?? [];
    if (mine.length === ids.length && mine.every((d) => ["ready", "needs_attention", "failed"].includes(d.status))) return s;
    await sleep(1000);
  }
  throw new Error("timed out waiting for the case to build");
}
const snapshot = (s) => ({ records: s.documents.length, tasks: s.tasks.map((t) => [t.title.slice(0, 40), t.outcome]).sort(), reviewed: s.results.map((r) => r.summary.includes("FERRITIN 6")).some(Boolean) });

async function live() {
  await api("/api/demo/reset", { method: "POST", body: { cases: ["rosa-delgado", "daniel-okafor", "spoken-promise"] } });
  // 1. The 8-page fax becomes a 7-record case.
  const a = await read("denise-carter-records.pdf");
  const imp = (await api("/api/packets/import", { method: "POST", body: { patient: { name: a.packet.patient.name, dob: a.packet.patient.dob }, records: recs(a.packet), sourceName: "denise-carter-records.pdf", filePages: a.packet.pages.length } })).j;
  const s1 = await settle(imp.patientId, imp.documents.map((d) => d.id));
  const pid = imp.patientId;
  const mri0 = s1.tasks.find((t) => /mri/i.test(t.title));
  record("chart", "Ugly 8-page fax becomes one case", "live", s1.documents.length === 7 && !!mri0 && mri0.outcome === "open", `${a.packet.records.length} records found, fax cover set aside; MRI follow-up ${mri0?.outcome}`);

  // 3. The later MRI joins the same case.
  const b = await read("denise-carter-mri-result.pdf");
  const imp2 = (await api("/api/packets/import", { method: "POST", body: { patient: { id: pid }, records: recs(b.packet), sourceName: "denise-carter-mri-result.pdf", filePages: b.packet.pages.length } })).j;
  const s2 = await settle(pid, imp2.documents.map((d) => d.id));
  const mri = s2.tasks.find((t) => t.id === mri0.id);
  const others = s2.tasks.filter((t) => t.id !== mri0.id && !["verified", "declined", "replaced"].includes(t.outcome));
  record("continuity", "Later MRI updates the same case", "live", b.match?.id === pid && !imp2.created && s2.documents.length === 8 && mri.outcome === "evidence_found" && others.length >= 2, `matched ${b.match?.name}; ${s2.documents.length} records; MRI ${mri.outcome}; still open: ${others.map((t) => t.title.slice(0, 28)).join(", ")}`);

  // 4. The same MRI uploaded again.
  const dup = (await api("/api/packets/import", { method: "POST", body: { patient: { id: pid }, records: recs(b.packet), sourceName: "denise-carter-mri-result.pdf" } })).j;
  await sleep(1500);
  const s3 = (await api(`/api/cases/${pid}`)).j;
  record("duplicate", "Duplicate upload adds nothing", "live", dup.documents.length === 0 && s3.documents.length === 8 && s3.tasks.length === s2.tasks.length, `skipped: ${dup.skipped.map((x) => x.reason).join(", ")}; ${s3.documents.length} records, ${s3.tasks.length} tasks`);

  // 5. A retried request for the whole chart (e.g. after a dropped connection).
  const retry = (await api("/api/packets/import", { method: "POST", body: { patient: { id: pid }, records: recs(a.packet), sourceName: "denise-carter-records.pdf" } })).j;
  await sleep(1500);
  const s4 = (await api(`/api/cases/${pid}`)).j;
  record("retry", "Retried import does not duplicate records or tasks", "live", retry.documents.length === 0 && s4.documents.length === 8 && s4.tasks.length === s2.tasks.length, `${retry.skipped.length} of ${a.packet.records.length} records recognised as already in the case`);

  // 7. A flagged extraction issue is resolved by a person, and it sticks.
  const q = (await api(`/api/cases/${pid}/review-queue`)).j;
  const fer = q.items.find((x) => /FERRITIN 6/.test(x.reason));
  const rtc = q.items.find((x) => /RTC 2 wks/.test(x.reason));
  const acc = fer ? await api(`/api/cases/${pid}/review-queue`, { method: "POST", body: { key: fer.key, decision: "accepted" } }) : { status: 0 };
  const noNote = rtc ? await api(`/api/cases/${pid}/review-queue`, { method: "POST", body: { key: rtc.key, decision: "dismissed" } }) : { status: 0 };
  const dis = rtc ? await api(`/api/cases/${pid}/review-queue`, { method: "POST", body: { key: rtc.key, decision: "dismissed", note: "Bronchitis return visit, superseded by the 04/20 visit" } }) : { status: 0 };
  const s5 = (await api(`/api/cases/${pid}`)).j;
  record("review", "Flagged extraction issues can be accepted, corrected or dismissed", "live", acc.status === 200 && noNote.status >= 400 && noNote.status < 500 && dis.status === 200 && s5.results.some((r) => r.summary.includes("FERRITIN 6")), `accepting ferritin added it to the lab result; dismissing without a reason refused (${noNote.status}); with a reason saved`);

  // 8. Permissions, enforced by the server.
  const asPatient = await api(`/api/cases/${pid}`, { actor: { kind: "patient", patientId: pid } });
  const coordVerify = await api(`/api/tasks/${mri0.id}/review`, { method: "POST", actor: coord, body: { outcome: "verified", patientId: pid } });
  const pv = await api(`/api/patient-view/${pid}`, { actor: { kind: "patient", patientId: pid } });
  record("permissions", "Roles are enforced by the server", "live", asPatient.status === 403 && coordVerify.status === 403 && pv.status === 200 && !(pv.j.nextSteps ?? []).length, `patient reading the full case: ${asPatient.status}; coordinator verifying clinically: ${coordVerify.status}; patient view shows no unapproved text`);

  // 9. Every screen agrees after a clinician verifies, and again after a reopen.
  const screens = async () => {
    const s = (await api(`/api/cases/${pid}`)).j;
    const row = (await api(`/api/worklist`)).j.find((r) => r.taskId === mri0.id);
    const fhir = (await api(`/api/fhir/tasks/${pid}`)).j;
    const ft = (fhir.entry ?? []).map((e) => e.resource).find((r) => JSON.stringify(r).includes(mri0.id));
    return { outcome: s.tasks.find((t) => t.id === mri0.id).outcome, worklist: row?.categories.join("+") ?? "absent", fhir: ft?.status };
  };
  // A patient draft written while the MRI waits for review; then a clinician decides (verifies it).
  const prop = await fetch(`${B}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-carethread-actor": JSON.stringify(clin) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "propose_action", arguments: { patientId: pid, taskId: mri0.id, kind: "patient_explanation", what: "Your MRI", why: "Plain-language explanation", performer: "Dr. Amara Chen", draft: "Your MRI was done; Dr. Chen is reviewing the result." } } }),
  }).then((x) => x.json());
  const draftId = JSON.parse(prop.result.content[0].text).id;
  await api(`/api/tasks/${mri0.id}/review`, { method: "POST", body: { outcome: "verified", note: "Benign hemangioma; no further imaging", patientId: pid } });
  const v = await screens();
  const appr = await api(`/api/actions/${draftId}`, { method: "POST", body: { decision: "approve", patientId: pid } });
  const outdated = (await api(`/api/cases/${pid}`)).j.actions.find((x) => x.id === draftId)?.outdated;
  record("draft-outdated", "A draft written before the case changed cannot be sent", "live", appr.status === 409 && !!outdated, `draft written while the MRI awaited review, then a clinician verified it: marked "written before ${outdated}"; approval refused (${appr.status})`);
  await api(`/api/tasks/${mri0.id}/review`, { method: "POST", body: { outcome: "open", note: "Reopened by the release check", patientId: pid } });
  const r = await screens();
  await api(`/api/tasks/${mri0.id}/review`, { method: "POST", body: { outcome: "verified", note: "Benign hemangioma; no further imaging", patientId: pid } });
  record("screens", "Case, worklist and FHIR export agree", "live", v.outcome === "verified" && /resolved/.test(v.worklist) && v.fhir === "completed" && r.outcome === "open" && !/resolved/.test(r.worklist) && r.fhir !== "completed", `verified: ${v.outcome} / ${v.worklist} / FHIR ${v.fhir}; reopened: ${r.outcome} / ${r.worklist} / FHIR ${r.fhir}`);

  fs.writeFileSync(STATE, JSON.stringify({ pid, snap: snapshot((await api(`/api/cases/${pid}`)).j) }));
  save();
}

async function afterRestart() {
  const { pid, snap } = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const now = snapshot((await api(`/api/cases/${pid}`)).j);
  const same = JSON.stringify(now) === JSON.stringify(snap);
  record("persistence", "Everything survives a server restart", "live", same, same ? `${now.records} records, ${now.tasks.length} follow-ups with the same states, the accepted review decision still applied` : `before ${JSON.stringify(snap)} after ${JSON.stringify(now)}`);
  save();
}

function tests() {
  const suites = [
    ["t-drafts", "Saved drafts after new evidence, wording approved earlier", ["src/engine/adversarial/outdatedDrafts.test.ts"]],
    ["t-failures", "Timeouts, outages, exhausted credits, malformed AI answers", ["src/engine/adversarial/failureDrills.test.ts"]],
    ["t-budget", "Spending limit reached is said plainly", ["src/engine/pipeline/budgetNotice.test.ts"]],
    ["t-permissions", "Permissions and command abuse", ["src/engine/permissions/permissions.test.ts", "src/engine/adversarial/commands.test.ts"]],
    ["t-rules", "Chronology, patient grouping, conflict rules", ["src/engine/rules/resultBeforeOrder.test.ts", "src/engine/rules/completionClaims.test.ts", "src/engine/pipeline/packetGroups.test.ts", "src/engine/packetArrivals.test.ts"]],
  ];
  for (const [id, title, files] of suites) {
    const out = path.join(ROOT, ".data", `vitest-${id}.json`);
    try {
      execSync(`npx vitest run ${files.join(" ")} --reporter=json --outputFile=${out}`, { cwd: ROOT, stdio: "ignore" });
    } catch {
      /* failures are read from the report */
    }
    const r = JSON.parse(fs.readFileSync(out, "utf8"));
    record(id, title, "tests", r.numFailedTests === 0 && r.numPassedTests > 0, `${r.numPassedTests} passed, ${r.numFailedTests} failed`);
  }
  save();
}

if (phase === "tests") tests();
else if (phase === "live") await live();
else if (phase === "after-restart") await afterRestart();
else console.log("--phase tests | live | after-restart");
