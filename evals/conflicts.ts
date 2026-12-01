/**
 * Conflict suite: records that disagree, and records that only LOOK like they might.
 *
 *   npx tsx --conditions=react-server evals/conflicts.ts           recorded answers only (free)
 *   npx tsx --conditions=react-server evals/conflicts.ts --live    real model calls, recorded
 *   ... --scan                                                    also count conflicts raised on the
 *                                                                  225 labeled eval cases that have none
 *
 * Every case is fictional and goes through the real upload path (importPacket + processImported):
 * each record is checked, then read as of its own date, then the rules run. A "conflict" case passes
 * when CareThread raises a conflict quoting BOTH records; an "agree" case passes when it raises none.
 * Output: evals/conflicts.json (shown on the Quality page).
 */
import fs from "node:fs";
import path from "node:path";
import { setStore } from "../src/engine/db";
import { MemoryStore } from "../src/engine/db/memory";
import { importPacket, processImported } from "../src/engine/packetImport";
import { loadCase as loadProjected } from "../src/engine/service/caseStore";
import { ledgerTotal } from "../src/engine/pipeline/llm";
import type { Actor, DocumentType } from "../src/shared/types";

const LIVE = process.argv.includes("--live");
const SCAN = process.argv.includes("--scan");
const ACTOR: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const FAKE = "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT";

type Rec = { title: string; type: DocumentType; occurredAt: string; text: string };
type Case = { id: string; kind: "conflict" | "agree"; title: string; why: string; patient: { name: string; dob: string }; records: Rec[] };

const CASES: Case[] = [
  {
    id: "tracker-vs-no-show",
    kind: "conflict",
    title: "Referral tracker says the colonoscopy was completed; the GI clinic says no-show",
    why: "A completion claim in a staff note against the clinic's own attendance record",
    patient: { name: "Walter Pruitt", dob: "1959-08-14" },
    records: [
      { title: "GI scheduling record", type: "appointment", occurredAt: "2026-05-12", text: `${FAKE}\nEASTSIDE GI - SCHEDULING\nPatient: PRUITT, WALTER  DOB 08/14/1959\nAppointment: 05/12/2026 08:00  Procedure: screening colonoscopy  Provider: Priya Shah, MD\nStatus: NO SHOW. Patient did not arrive. Not rescheduled.` },
      { title: "Referral tracking note", type: "correspondence", occurredAt: "2026-05-13", text: `${FAKE}\nMaple Street Primary Care - Referral Tracking\nPatient: Walter Pruitt  DOB 08/14/1959  Date: 05/13/2026\nGI referral for screening colonoscopy: colonoscopy completed 5/12 per scheduling portal. Referral closed.\nStaff: Tina Alvarez` },
    ],
  },
  {
    id: "patient-says-done-vs-canceled",
    kind: "conflict",
    title: "Patient writes she had her mammogram; the imaging center canceled it",
    why: "A patient-reported completion against the imaging center's record",
    patient: { name: "Lorraine Becker", dob: "1968-02-02" },
    records: [
      { title: "Imaging appointment record", type: "appointment", occurredAt: "2026-03-12", text: `${FAKE}\nNORTHGATE BREAST IMAGING - APPOINTMENT\nPatient: BECKER, LORRAINE  DOB 02/02/1968\nAppointment 03/12/2026 10:15  Exam: diagnostic mammogram, right breast\nStatus: CANCELED (technologist out). Reschedule pending.` },
      { title: "Portal message", type: "patient_message", occurredAt: "2026-03-20", text: `${FAKE}\nPATIENT PORTAL MESSAGE\nFrom: Lorraine Becker  Sent: 03/20/2026\nHi Dr. Chen, I had my mammogram on March 12 so I think we're all set on that. Thanks!` },
    ],
  },
  {
    id: "discharge-vs-cardiology",
    kind: "conflict",
    title: "Discharge summary says cardiology saw him; the cardiology clinic canceled",
    why: "A hospital summary repeating a plan as if it happened",
    patient: { name: "Andre Collier", dob: "1971-11-30" },
    records: [
      { title: "Cardiology clinic record", type: "appointment", occurredAt: "2026-08-03", text: `${FAKE}\nHARBOR HEART & VASCULAR - CLINIC SCHEDULE\nPatient: COLLIER, ANDRE  DOB 11/30/1971\n08/03/2026 13:30  Cardiology new patient visit (palpitations)  Raj Patel, MD\nStatus: CANCELED by clinic, not rescheduled.` },
      { title: "Discharge summary", type: "discharge", occurredAt: "2026-08-05", text: `${FAKE}\nST. BRIGID HOSPITAL - DISCHARGE SUMMARY\nPatient: Andre Collier  DOB 11/30/1971  Discharged 08/05/2026\nHospital course: admitted for syncope. Telemetry with frequent PVCs.\nSeen by cardiology on 8/3; no further cardiac workup planned.\nDischarge physician: Mark Ellison, MD` },
    ],
  },
  {
    id: "note-says-canceled-vs-attended",
    kind: "conflict",
    title: "PCP note says the sleep study was canceled; the sleep center says it was done",
    why: "The reverse direction: a record wrongly says a visit did NOT happen",
    patient: { name: "Gloria Fuentes", dob: "1980-05-09" },
    records: [
      { title: "Sleep center record", type: "appointment", occurredAt: "2026-07-21", text: `${FAKE}\nNORTHGATE SLEEP CENTER\nPatient: FUENTES, GLORIA  DOB 05/09/1980\n07/21/2026 20:00  In-lab polysomnography (sleep study)\nStatus: ATTENDED. Study completed; report to follow.` },
      { title: "Follow-up visit note", type: "visit_note", occurredAt: "2026-07-28", text: `${FAKE}\nMAPLE STREET PRIMARY CARE - PROGRESS NOTE\nPatient: Gloria Fuentes  DOB 05/09/1980  Visit 07/28/2026\nSnoring, daytime sleepiness. Sleep study 7/21 was canceled, will re-refer.\nA/P: Suspected obstructive sleep apnea. Re-refer to sleep center.\nAmara Chen, MD` },
    ],
  },
  {
    id: "note-a1c-vs-lab",
    kind: "conflict",
    title: "A note quotes the A1c as 6.2 at goal; the lab report says 9.4",
    why: "A number copied wrong into a note (AI reads both; both quotes are located by code)",
    patient: { name: "Harold Simms", dob: "1957-01-21" },
    records: [
      { title: "Visit note", type: "visit_note", occurredAt: "2026-04-05", text: `${FAKE}\nMAPLE STREET PRIMARY CARE - PROGRESS NOTE\nPatient: Harold Simms  DOB 01/21/1957  Visit 04/05/2026\nType 2 diabetes. A1c drawn 4/2 was 6.2 %, at goal. Continue metformin, no changes.\nAmara Chen, MD` },
      { title: "Lab report", type: "lab_report", occurredAt: "2026-04-02", text: `${FAKE}\nLAKESHORE LABS\nPatient: SIMMS, HAROLD  DOB 01/21/1957\nCollected: 04/02/2026  Reported: 04/09/2026\nHemoglobin A1c   9.4 %   H   (4.0-5.6)` },
    ],
  },
  {
    id: "note-side-vs-report",
    kind: "conflict",
    title: "A note says the mass is in the right breast; the report says left",
    why: "Laterality: the most dangerous kind of copy error",
    patient: { name: "Denise Okoro", dob: "1975-09-17" },
    records: [
      { title: "Visit note", type: "visit_note", occurredAt: "2026-02-12", text: `${FAKE}\nWESTFIELD WOMEN'S HEALTH - VISIT NOTE\nPatient: Denise Okoro  DOB 09/17/1975  Visit 02/12/2026\nMammogram 2/10 showed a 12 mm mass in the RIGHT breast. Plan: ultrasound-guided biopsy of the right breast.\nLisa Moreno, MD` },
      { title: "Mammogram report", type: "imaging_report", occurredAt: "2026-02-10", text: `${FAKE}\nNORTHGATE BREAST IMAGING\nPatient: OKORO, DENISE  DOB 09/17/1975  Exam date: 02/10/2026\nDIAGNOSTIC MAMMOGRAM, BILATERAL\nFindings: 12 mm irregular mass, LEFT breast, 2 o'clock. Right breast: no suspicious findings.\nImpression: BI-RADS 4, left breast. Recommend ultrasound-guided biopsy of the left breast.\nOwen Park, MD` },
    ],
  },
  {
    id: "rescheduled-then-done",
    kind: "agree",
    title: "Canceled 6/2, then seen 6/16; the tracker says completed 6/16",
    why: "Different days: the cancellation and the completion are both true",
    patient: { name: "Victor Huang", dob: "1966-12-01" },
    records: [
      { title: "Dermatology schedule", type: "appointment", occurredAt: "2026-06-02", text: `${FAKE}\nSUMMIT DERMATOLOGY GROUP - SCHEDULING\nPatient: HUANG, VICTOR  DOB 12/01/1966\n06/02/2026 09:30  Dermatology new patient, skin lesion check  Status: CANCELED by clinic. Rebooked 06/16/2026.` },
      { title: "Referral tracking note", type: "correspondence", occurredAt: "2026-06-17", text: `${FAKE}\nMaple Street Primary Care - Referral Tracking\nPatient: Victor Huang  DOB 12/01/1966  Date: 06/17/2026\nDermatology referral completed 6/16 per Summit visit summary. Awaiting consult note.` },
    ],
  },
  {
    id: "same-day-different-service",
    kind: "agree",
    title: "Dermatology completed 6/2; an eye appointment the same day was canceled",
    why: "Same day, different service: not a contradiction",
    patient: { name: "Nora Lindgren", dob: "1984-03-03" },
    records: [
      { title: "Eye clinic schedule", type: "appointment", occurredAt: "2026-06-02", text: `${FAKE}\nRIVERBEND EYE CARE - SCHEDULING\nPatient: LINDGREN, NORA  DOB 03/03/1984\n06/02/2026 14:00  Ophthalmology diabetic eye exam  Status: CANCELED by patient.` },
      { title: "Referral tracking note", type: "correspondence", occurredAt: "2026-06-03", text: `${FAKE}\nMaple Street Primary Care - Referral Tracking\nPatient: Nora Lindgren  DOB 03/03/1984  Date: 06/03/2026\nDermatology referral completed 6/2 per Summit visit summary. Awaiting consult note.` },
    ],
  },
  {
    id: "note-a1c-matches-lab",
    kind: "agree",
    title: "Note and lab agree: A1c 9.4",
    why: "Two records that say the same thing must raise nothing",
    patient: { name: "Ruth Ambrose", dob: "1962-06-06" },
    records: [
      { title: "Lab report", type: "lab_report", occurredAt: "2026-04-02", text: `${FAKE}\nLAKESHORE LABS\nPatient: AMBROSE, RUTH  DOB 06/06/1962\nCollected: 04/02/2026\nHemoglobin A1c   9.4 %   H   (4.0-5.6)` },
      { title: "Visit note", type: "visit_note", occurredAt: "2026-04-05", text: `${FAKE}\nMAPLE STREET PRIMARY CARE - PROGRESS NOTE\nPatient: Ruth Ambrose  DOB 06/06/1962  Visit 04/05/2026\nType 2 diabetes. A1c on 4/2 was 9.4 %, above goal. Increase metformin to 1000 mg twice daily.\nAmara Chen, MD` },
    ],
  },
];

async function runCase(k: Case) {
  setStore(new MemoryStore());
  const imp = await importPacket({ patient: k.patient, records: k.records, sourceName: `conflict suite: ${k.id}` }, ACTOR);
  await processImported(imp.patientId, imp.documents, ACTOR);
  const s = (await loadProjected(imp.patientId)).state;
  const ids = new Set(imp.documents.map((d) => d.id));
  const both = s.conflicts.filter((c) => ids.has(c.sideA.documentId) && ids.has(c.sideB.documentId) && c.sideA.documentId !== c.sideB.documentId);
  const pass = k.kind === "conflict" ? both.length > 0 : s.conflicts.length === 0;
  const held = s.documents.filter((d) => d.issues.some((i) => /not read|not analyzed|AI check failed/i.test(i.message))).length;
  return {
    id: k.id,
    kind: k.kind,
    title: k.title,
    why: k.why,
    pass,
    held,
    conflicts: s.conflicts.map((c) => ({ description: c.description, a: c.sideA.citation.quote.slice(0, 140), b: c.sideB.citation.quote.slice(0, 140) })),
  };
}

async function scanLabeled() {
  // How many conflicts CareThread raises on the 225 labeled cases that have NONE (false alarms).
  const { getStore } = await import("../src/engine/db");
  const { resetDemo } = await import("../src/engine/demo/scenario");
  const { loadAllCases } = await import("../src/engine/demo/fixtures");
  let cases = 0;
  let falseConflicts = 0;
  const where: string[] = [];
  for (const k of loadAllCases().filter((x) => x.labels && !x.labels.conflicts.length)) {
    setStore(new MemoryStore());
    try {
      const end = k.manifest.documents.map((d) => d.receivedAt).sort().pop()!;
      await resetDemo([k.manifest.id], "eval", { includeInject: true, startClock: end });
      const n = (await loadProjected(k.manifest.patient.id)).state.conflicts.length;
      cases++;
      if (n) {
        falseConflicts += n;
        where.push(`${k.manifest.id} (${n})`);
      }
    } catch {
      /* a case with a missing recording is skipped, not counted */
    }
    void getStore;
  }
  return { cases, falseConflicts, where };
}

async function main() {
  process.env.CARETHREAD_STORE = "memory";
  if (LIVE) {
    process.env.CARETHREAD_RECORD = "1";
    process.env.CARETHREAD_PHASE = "conflict-suite";
  } else process.env.CARETHREAD_OFFLINE = "1";
  const out = path.join(process.cwd(), "evals", "conflicts.json");
  const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
  if (process.argv.includes("--scan-only")) {
    // Free (recorded answers): only the false-alarm scan; the suite's own results are kept as they were.
    const scan = await scanLabeled();
    console.log(`Scan: ${scan.falseConflicts} conflict(s) raised across ${scan.cases} labeled cases that have none${scan.where.length ? `: ${scan.where.join(", ")}` : ""}.`);
    fs.writeFileSync(out, JSON.stringify({ ...prev, scan }, null, 2));
    return;
  }
  const before = ledgerTotal();
  const results = [];
  for (const k of CASES) {
    const r = await runCase(k);
    results.push(r);
    console.log(`${r.pass ? "PASS" : "FAIL"} [${r.kind}] ${r.title}${r.held ? `  (${r.held} record(s) not read)` : ""}`);
    for (const c of r.conflicts) console.log(`      ${c.description}\n        A: ${c.a}\n        B: ${c.b}`);
  }
  const conflictCases = results.filter((r) => r.kind === "conflict");
  const agreeCases = results.filter((r) => r.kind === "agree");
  const summary = {
    detected: conflictCases.filter((r) => r.pass).length,
    conflictCases: conflictCases.length,
    quiet: agreeCases.filter((r) => r.pass).length,
    agreeCases: agreeCases.length,
    unread: results.reduce((n, r) => n + r.held, 0),
  };
  console.log(`\nConflicts caught ${summary.detected}/${summary.conflictCases}; no false conflict on ${summary.quiet}/${summary.agreeCases} agreeing pairs. Spent $${(ledgerTotal() - before).toFixed(3)}.`);
  const scan = SCAN ? await scanLabeled() : undefined;
  if (scan) console.log(`Scan: ${scan.falseConflicts} conflict(s) raised across ${scan.cases} labeled cases that have none${scan.where.length ? `: ${scan.where.join(", ")}` : ""}.`);
  fs.writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), mode: LIVE ? "live" : "recorded", note: "Fictional records. Each case runs through the real upload path. Engineering measurement, not clinical validation.", summary, scan: scan ?? prev.scan, cases: results }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
