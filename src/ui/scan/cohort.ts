/**
 * Fictional population for the Lost Patients scan. Deterministic (seeded), so the same size and
 * seed always produce the same records. The generator only writes realistic report TEXT; it never
 * tells the scanner the answer. The scanner has to read the words, like it would on real records.
 * Every patient and record here is synthetic and labeled as such.
 */

export interface ScanDoc {
  id: string;
  type: "imaging_report" | "lab_report" | "procedure_report" | "visit_note" | "appointment" | "patient_message" | "outside_record";
  title: string;
  date: string; // YYYY-MM-DD
  text: string;
}
export interface ScanPatient {
  id: string;
  name: string;
  age: number;
  source: "generated" | "demo";
  docs: ScanDoc[];
  /** Only for generated patients: what the generator intended (used to measure the scanner, never by it). */
  truth?: { scenario: Scenario; testKey: string };
}

export type Scenario = "done" | "open" | "false_completion" | "barrier" | "no_followup" | "done_elsewhere" | "not_due" | "no_timing";

// ---- seeded random ----
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

const FEMALE = ["Maria", "Linh", "Grace", "Aisha", "Mei", "Fatima", "Olga", "Sofia", "Beatriz", "Priya", "Elena", "Hannah", "Nadia", "Amara", "Lucia", "Zainab", "Wen", "Ruth", "Noor", "Esther", "Ingrid"];
const MALE = ["James", "Ahmed", "Tomasz", "Robert", "Carlos", "Daniel", "Kwame", "Hiroshi", "Samuel", "Marcus", "Yusuf", "Diego", "Patrick", "Ivan", "Theo", "Andre", "Gabriel", "Malik", "Raúl"];
const LAST = ["Alvarez", "Nguyen", "Okonkwo", "Kowalczyk", "Haddad", "Thompson", "Rossi", "Chen", "Mensah", "Ivanova", "Patel", "Garcia", "Sato", "Mbeki", "Larsen", "O'Brien", "Hassan", "Silva", "Novak", "Reyes", "Abara", "Friedman", "Kaur", "Moreau", "Yilmaz", "Andersen", "Diallo", "Park", "Costa", "Whitfield"];

interface Template {
  key: string;
  label: string;
  reportTitle: string;
  reportType: ScanDoc["type"];
  exam: string;
  finding: string;
  /** Recommendation sentences, several phrasings. {i} = interval words. */
  recs: string[];
  interval: [number, number, "weeks" | "months" | "years"];
  noFollow: string;
  doneTitle: string;
  doneType: ScanDoc["type"];
  doneText: string;
  wrongVisit: string; // an unrelated later visit (false completion bait)
}

const T: Template[] = [
  { key: "lung", label: "Chest CT for lung nodule", reportTitle: "CT chest without contrast", reportType: "imaging_report", exam: "CT CHEST WITHOUT CONTRAST", finding: "7 mm solid nodule in the right upper lobe.", recs: ["Recommend follow-up chest CT in {i}.", "Follow-up chest CT is recommended in {i}.", "Suggest repeat CT of the chest in {i} to assess stability."], interval: [6, 12, "months"], noFollow: "4 mm nodule; per guidelines no follow-up CT is needed.", doneTitle: "CT chest follow-up", doneType: "imaging_report", doneText: "EXAM: CT CHEST. COMPARISON: prior chest CT. Right upper lobe nodule is stable.", wrongVisit: "Orthopedics visit for knee pain. X-ray of the right knee obtained." },
  { key: "thyroid", label: "Thyroid ultrasound for nodule", reportTitle: "Ultrasound neck", reportType: "imaging_report", exam: "ULTRASOUND THYROID", finding: "1.4 cm TI-RADS 3 nodule in the left lobe.", recs: ["Recommend follow-up thyroid ultrasound in {i}.", "Repeat ultrasound of the thyroid is recommended in {i}."], interval: [12, 24, "months"], noFollow: "Simple cyst. No follow-up imaging is recommended.", doneTitle: "Thyroid ultrasound follow-up", doneType: "imaging_report", doneText: "EXAM: ULTRASOUND THYROID. Left lobe nodule unchanged in size.", wrongVisit: "Primary care visit for seasonal allergies. Started on nasal spray." },
  { key: "colon", label: "Colonoscopy after polyps", reportTitle: "Colonoscopy report", reportType: "procedure_report", exam: "COLONOSCOPY", finding: "Three tubular adenomas removed from the sigmoid colon.", recs: ["Recommend repeat colonoscopy in {i}.", "Surveillance colonoscopy is advised in {i}."], interval: [3, 3, "years"], noFollow: "No polyps. Next routine screening per standard schedule; no early follow-up is needed.", doneTitle: "Surveillance colonoscopy", doneType: "procedure_report", doneText: "PROCEDURE: COLONOSCOPY. Surveillance exam. No polyps found.", wrongVisit: "Gastroenterology phone call about reflux medication refill." },
  { key: "breast", label: "Short-interval mammogram", reportTitle: "Diagnostic mammogram", reportType: "imaging_report", exam: "MAMMOGRAM, DIAGNOSTIC", finding: "BI-RADS 3: probably benign focal asymmetry, left breast.", recs: ["Short-interval follow-up mammogram is recommended in {i}.", "Recommend follow-up diagnostic mammogram in {i}."], interval: [6, 6, "months"], noFollow: "BI-RADS 1: negative. Return to routine annual screening; no short-interval follow-up is needed.", doneTitle: "Follow-up diagnostic mammogram", doneType: "imaging_report", doneText: "EXAM: MAMMOGRAM, DIAGNOSTIC. Left breast asymmetry is stable. BI-RADS 2.", wrongVisit: "Dermatology visit for a rash on the forearm." },
  { key: "liver", label: "Liver MRI for lesion", reportTitle: "CT abdomen and pelvis", reportType: "imaging_report", exam: "CT ABDOMEN AND PELVIS WITH CONTRAST", finding: "Indeterminate 1.8 cm hypodense liver lesion.", recs: ["Recommend MRI of the abdomen (liver) in {i} for characterization.", "Further evaluation with liver MRI is recommended in {i}."], interval: [1, 3, "months"], noFollow: "Simple hepatic cyst; no further imaging is needed.", doneTitle: "MRI abdomen (liver)", doneType: "imaging_report", doneText: "EXAM: MRI ABDOMEN. The liver lesion is a hemangioma.", wrongVisit: "Urgent care visit for a sprained ankle." },
  { key: "adrenal", label: "Adrenal CT for incidental mass", reportTitle: "CT abdomen", reportType: "imaging_report", exam: "CT ABDOMEN", finding: "Incidental 2.2 cm left adrenal nodule.", recs: ["Recommend adrenal protocol CT in {i}.", "Follow-up adrenal CT is recommended in {i}."], interval: [12, 12, "months"], noFollow: "Adrenal adenoma with fat; no follow-up imaging is needed.", doneTitle: "Adrenal protocol CT", doneType: "imaging_report", doneText: "EXAM: CT ADRENAL PROTOCOL. Left adrenal nodule is stable, consistent with adenoma.", wrongVisit: "Cardiology visit for blood pressure check." },
  { key: "kidney", label: "Renal ultrasound for cyst", reportTitle: "Ultrasound kidneys", reportType: "imaging_report", exam: "ULTRASOUND RENAL", finding: "Bosniak IIF cyst in the right kidney.", recs: ["Recommend follow-up renal ultrasound in {i}.", "Repeat renal ultrasound is advised in {i}."], interval: [6, 12, "months"], noFollow: "Simple renal cyst (Bosniak I); no follow-up is needed.", doneTitle: "Renal ultrasound follow-up", doneType: "imaging_report", doneText: "EXAM: ULTRASOUND RENAL. Right renal cyst unchanged.", wrongVisit: "Eye clinic visit for new glasses." },
  { key: "pancreas", label: "Pancreas MRI for cyst", reportTitle: "MRI abdomen", reportType: "imaging_report", exam: "MRI ABDOMEN", finding: "1.2 cm cystic lesion in the pancreatic tail.", recs: ["Recommend MRI of the pancreas in {i}.", "Follow-up pancreas MRI is recommended in {i}."], interval: [12, 12, "months"], noFollow: "No pancreatic abnormality; no follow-up is needed.", doneTitle: "MRI pancreas follow-up", doneType: "imaging_report", doneText: "EXAM: MRI PANCREAS. Pancreatic tail cyst is stable.", wrongVisit: "Physical therapy session for lower back pain." },
  { key: "aaa", label: "Aortic ultrasound for aneurysm", reportTitle: "Ultrasound abdominal aorta", reportType: "imaging_report", exam: "ULTRASOUND AORTA", finding: "Infrarenal abdominal aortic aneurysm measuring 3.6 cm.", recs: ["Recommend follow-up aortic ultrasound in {i}.", "Surveillance ultrasound of the aorta is recommended in {i}."], interval: [2, 3, "years"], noFollow: "Normal caliber aorta; no follow-up is needed.", doneTitle: "Aortic ultrasound surveillance", doneType: "imaging_report", doneText: "EXAM: ULTRASOUND AORTA. Aneurysm measures 3.7 cm.", wrongVisit: "Podiatry visit for an ingrown toenail." },
  { key: "psa", label: "Repeat PSA", reportTitle: "Lab results: PSA", reportType: "lab_report", exam: "PROSTATE-SPECIFIC ANTIGEN (PSA)", finding: "PSA 5.8 ng/mL (reference below 4.0).", recs: ["Recommend repeat PSA in {i}.", "Repeat PSA testing is advised in {i}."], interval: [6, 12, "weeks"], noFollow: "PSA 1.1 ng/mL, normal. No repeat testing is needed.", doneTitle: "Lab results: PSA repeat", doneType: "lab_report", doneText: "TEST: PROSTATE-SPECIFIC ANTIGEN (PSA). Result 5.2 ng/mL.", wrongVisit: "Lab draw for a cholesterol panel only." },
  { key: "biopsy", label: "Biopsy for suspicious finding", reportTitle: "Ultrasound breast", reportType: "imaging_report", exam: "ULTRASOUND BREAST", finding: "BI-RADS 4: suspicious 9 mm solid mass, right breast.", recs: ["Recommend ultrasound-guided biopsy within {i}.", "Tissue sampling (biopsy) is recommended within {i}."], interval: [2, 4, "weeks"], noFollow: "BI-RADS 2: benign. No biopsy is needed.", doneTitle: "Pathology: breast biopsy", doneType: "procedure_report", doneText: "PROCEDURE: ULTRASOUND-GUIDED BIOPSY, right breast. Pathology attached.", wrongVisit: "Primary care visit for a flu shot." },
  { key: "urology", label: "Urology referral for hematuria", reportTitle: "Primary care visit", reportType: "visit_note", exam: "VISIT NOTE", finding: "Microscopic hematuria on two urinalyses.", recs: ["Recommend referral to urology for cystoscopy.", "Referral to urology is recommended."], interval: [0, 0, "months"], noFollow: "Urinalysis normal; no referral is needed.", doneTitle: "Urology consult", doneType: "visit_note", doneText: "UROLOGY CONSULT. Cystoscopy performed today for hematuria.", wrongVisit: "Dental cleaning." },
];


const BARRIERS = [
  "I could not get a ride to the imaging center, my son works during the day.",
  "My insurance denied the scan and I didn't know what to do next.",
  "Nobody ever called me to schedule it.",
  "I couldn't take time off work for the appointment.",
  "The letter was in English and I wasn't sure what it meant.",
];

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return d.toISOString().slice(0, 10);
}
function intervalWords(t: Template) {
  const [a, b, u] = t.interval;
  return a === b ? `${a} ${a === 1 ? u.replace(/s$/, "") : u}` : `${a}-${b} ${u}`;
}
function intervalDays(t: Template) {
  const [, b, u] = t.interval;
  return u === "weeks" ? b * 7 : u === "years" ? b * 365 : b * 30.4;
}

const SCENARIOS: [Scenario, number][] = [
  ["done", 0.43],
  ["open", 0.15],
  ["false_completion", 0.08],
  ["barrier", 0.06],
  ["no_followup", 0.14],
  ["done_elsewhere", 0.05],
  ["not_due", 0.06],
  ["no_timing", 0.03],
];

/** Build `n` fictional patients, each with 1–4 records, as of `today`. */
export function generateCohort(n: number, today: string, seed = 7): ScanPatient[] {
  const r = rng(seed * 9973 + n);
  const out: ScanPatient[] = [];
  for (let i = 0; i < n; i++) {
    let x = r();
    let scenario: Scenario = "open";
    for (const [s, w] of SCENARIOS) {
      if ((x -= w) <= 0) {
        scenario = s;
        break;
      }
    }
    const t = scenario === "no_timing" ? T.find((k) => k.key === "urology")! : pick(r, T.filter((k) => k.key !== "urology"));
    const sex = t.key === "breast" || t.key === "biopsy" ? "f" : t.key === "psa" ? "m" : r() < 0.5 ? "f" : "m";
    const name = `${pick(r, sex === "f" ? FEMALE : MALE)} ${pick(r, LAST)}`;
    const id = `gen_${String(i + 1).padStart(4, "0")}`;
    const span = intervalDays(t);
    // How long ago the report was written, chosen so the scenario makes sense.
    const ago = scenario === "not_due" ? r() * span * 0.5 : span + 15 + Math.pow(r(), 2.2) * (span + 900);
    const reportDate = addDays(today, -ago);
    const rec = pick(r, t.recs).replace("{i}", intervalWords(t));
    const body =
      scenario === "no_followup"
        ? `${t.exam}. FICTIONAL RECORD.\nCLINICAL HISTORY: routine evaluation.\nFINDINGS: ${t.noFollow}\nIMPRESSION: ${t.noFollow}`
        : `${t.exam}. FICTIONAL RECORD.\nCLINICAL HISTORY: ${pick(r, ["cough", "abdominal pain", "routine screening", "fatigue", "follow-up of prior imaging"])}.\nFINDINGS: ${t.finding}\nIMPRESSION: ${t.finding} ${rec}`;
    const docs: ScanDoc[] = [{ id: `${id}_d1`, type: t.reportType, title: t.reportTitle, date: reportDate, text: body }];
    const later = (frac: number) => addDays(reportDate, Math.min(ago - 3, span * frac + r() * 60));
    if (scenario === "done") docs.push({ id: `${id}_d2`, type: t.doneType, title: t.doneTitle, date: later(0.9), text: `${t.doneText} FICTIONAL RECORD.` });
    if (scenario === "done_elsewhere") docs.push({ id: `${id}_d2`, type: "outside_record", title: `Outside record: ${t.doneTitle}`, date: later(0.9), text: `RECORD FROM ANOTHER HEALTH SYSTEM. ${t.doneText} FICTIONAL RECORD.` });
    if (scenario === "false_completion") docs.push({ id: `${id}_d2`, type: "appointment", title: "Appointment record", date: later(0.8), text: `APPOINTMENT: attended. ${t.wrongVisit} FICTIONAL RECORD.` });
    if (scenario === "barrier") docs.push({ id: `${id}_d2`, type: "patient_message", title: "Portal message from patient", date: later(0.7), text: `Hi, about the follow-up. ${pick(r, BARRIERS)} FICTIONAL MESSAGE.` });
    if (r() < 0.35) docs.push({ id: `${id}_d9`, type: "visit_note", title: "Primary care visit", date: addDays(reportDate, -30 - r() * 200), text: "VISIT NOTE. Annual physical. Vitals normal. FICTIONAL RECORD." });
    out.push({ id, name, age: 38 + Math.floor(r() * 45), source: "generated", docs: docs.sort((a, b) => a.date.localeCompare(b.date)), truth: { scenario, testKey: t.key } });
  }
  return out;
}
