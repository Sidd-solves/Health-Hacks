/**
 * Lost Patients scan: a fast first pass over a whole population.
 *
 * It reads record TEXT with plain, testable rules (no model):
 *   1. Find:  sentences that recommend a follow-up, and ones that say none is needed.
 *   2. Match: look in LATER records for proof it happened (same test and same body site).
 *             A later visit for something else is reported as "looks done, isn't".
 *   3. Time:  the window comes from the report's own words; nothing is guessed.
 *   4. Rank:  priority for human review = how late + the report's own urgency words.
 *             It is never a diagnosis or a clinical risk score.
 * Every result keeps the exact character offsets of its source sentence.
 */
import type { ScanDoc, ScanPatient } from "./cohort";

export interface Quote {
  docId: string;
  start: number;
  end: number;
  text: string;
}
export type ScanStatus = "closed" | "closed_outside" | "declined" | "overdue" | "due" | "not_due" | "no_timing" | "not_needed";

export interface ScanFind {
  patientId: string;
  patientName: string;
  source: ScanPatient["source"];
  test: string; // "CT chest"
  testKey: string;
  reportDocId: string;
  reportTitle: string;
  reportDate: string;
  quote: Quote;
  window?: { start: string; end: string };
  daysLate: number | null; // positive = past the window end
  status: ScanStatus;
  evidence?: { docId: string; title: string; date: string; quote: Quote; outside: boolean };
  falseCompletion?: { docId: string; title: string; date: string; quote: Quote };
  barrier?: { docId: string; date: string; quote: Quote; kind: string };
  urgentWording?: string;
  priority: number;
  why: string[];
}

const MODALITIES: { key: string; label: string; re: RegExp }[] = [
  { key: "biopsy", label: "Biopsy", re: /\bbiops(y|ies)\b|tissue sampling|fine needle aspiration|\bFNA\b/i },
  { key: "colposcopy", label: "Colposcopy", re: /\bcolposcop(y|ies)\b/i },
  { key: "excision", label: "Re-excision", re: /\bre-?excision\b|\bwide (local )?excision\b/i },
  { key: "colonoscopy", label: "Colonoscopy", re: /\bcolonoscop(y|ies)\b/i },
  { key: "mammogram", label: "Mammogram", re: /\bmammogra(m|phy)\b/i },
  { key: "mri", label: "MRI", re: /\bMRI\b|magnetic resonance/i },
  { key: "ct", label: "CT", re: /\bCT\b|computed tomography/i },
  { key: "ultrasound", label: "Ultrasound", re: /\bultrasound\b|\bsonograph/i },
  { key: "psa", label: "PSA", re: /\bPSA\b|prostate-specific antigen/i },
  { key: "echo", label: "Echocardiogram", re: /\becho(cardiogra(m|phy))?\b/i },
  { key: "pft", label: "Lung function tests", re: /pulmonary function|\bPFTs?\b/i },
  { key: "xray", label: "X-ray", re: /\bx-?ray\b|radiograph/i },
  { key: "imaging", label: "Imaging", re: /\bimaging\b/i },
  { key: "referral", label: "Referral", re: /\breferr(al|ed)\b|\bconsult\b/i },
];
const SITES: { key: string; label: string; re: RegExp }[] = [
  { key: "chest", label: "chest", re: /\bchest\b|\blung\b|\bpulmonary\b/i },
  { key: "thyroid", label: "thyroid", re: /\bthyroid\b/i },
  { key: "breast", label: "breast", re: /\bbreast\b/i },
  { key: "liver", label: "liver", re: /\bliver\b|\bhepatic\b/i },
  { key: "abdomen", label: "abdomen", re: /\babdom(en|inal)\b/i },
  { key: "adrenal", label: "adrenal", re: /\badrenal\b/i },
  { key: "kidney", label: "kidney", re: /\brenal\b|\bkidney/i },
  { key: "pancreas", label: "pancreas", re: /\bpancrea/i },
  { key: "aorta", label: "aorta", re: /\baort(a|ic)\b/i },
  { key: "urology", label: "urology", re: /\burolog/i },
  { key: "colon", label: "colon", re: /\bcolon/i },
  { key: "prostate", label: "prostate", re: /\bprostate|\bPSA\b/i },
];

const RECOMMEND = /\b(recommend(ed|s|ations?)?|suggest(ed|s)?|advis(e|ed)|is indicated|should (have|undergo))\b|^\W*(repeat|follow-?up|surveillance)\b[^.]*\b(in|within)\s+\d|^\W*follow-?up (imaging|ct|mri|ultrasound|x-?ray)\b/i;
/** A sentence that says something did NOT happen, or is only planned, is never proof. */
const NOT_DONE = /\b(not|never|no one|nobody|hasn'?t|haven'?t|wasn'?t|pending|overdue|due|reminder|schedul(e|ing)|will|plan(ned)?|needs?|order(ed)?|recommend|reviewed)\b/i;
const SIDE = /\b(left|right)\b/i;
const NEGATED = /\brecommends? no (further |additional )?\w+|\bno (further |early |short-interval |follow-up |additional )*(follow-up|imaging|biopsy|referral|repeat|testing|ct|mri|ultrasound)\b[^.]*\b(is |are )?(needed|required|recommended|indicated)\b|\bnot (needed|required|indicated)\b|\bno [a-z ]*(is|are) (needed|required)\b/i;
const URGENT = /\b(biops(y|ies)|tissue sampling|urgent(ly)?|promptly|suspicious|BI-RADS 4|BI-RADS 5)\b/i;
const INTERVAL = /\b(?:in|within)\s+(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(day|week|month|year)s?\b/i;
const BARRIER: [RegExp, string][] = [
  [/\bride\b|transport|\bdrive\b|\bbus\b/i, "Transportation"],
  [/insurance|denied|cost|afford|copay/i, "Insurance or cost"],
  [/nobody (ever )?called|never (got|heard)|no one called/i, "Never contacted"],
  [/time off|work schedule|childcare/i, "Schedule"],
  [/english|language|interpreter|translat/i, "Language"],
];

/**
 * Reports wrap long sentences onto the next line ("Recommend adrenal protocol\n   CT in 12 months.").
 * A line break inside a sentence becomes a space (same length, so quote offsets stay exact) when the line
 * has no closing punctuation and the next line continues it: it starts lowercase, or this line recommends something.
 */
function unwrap(text: string): string {
  const lines = text.split("\n");
  return lines
    .map((l, i) => {
      const next = lines[i + 1];
      if (next === undefined) return l;
      const t = l.trimEnd();
      const cont = t.length > 0 && !/[.!?:;]$/.test(t) && next.trim().length > 0 && (/^\s*[a-z]/.test(next) || RECOMMEND.test(t.slice(t.lastIndexOf(".") + 1)));
      return l + (cont ? " " : "\n");
    })
    .join("");
}

function sentences(doc: ScanDoc): Quote[] {
  const out: Quote[] = [];
  const re = /[^.!?\n]+[.!?]?/g;
  const body = unwrap(doc.text);
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const text = raw.trim().replace(/\s+/g, " ");
    if (text.length < 6) continue;
    out.push({ docId: doc.id, start: m.index + lead, end: m.index + lead + raw.trim().length, text });
  }
  return out;
}

const addDays = (iso: string, d: number) => {
  const x = new Date(`${iso}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + Math.round(d));
  return x.toISOString().slice(0, 10);
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const unitDays = (u: string) => (u.startsWith("day") ? 1 : u.startsWith("week") ? 7 : u.startsWith("month") ? 30.44 : 365.25);

const COMPLETION_TYPES = new Set<ScanDoc["type"]>(["imaging_report", "lab_report", "procedure_report", "outside_record", "visit_note"]);

/** Scan one patient. Returns every recommendation found (and correctly-not-flagged "no follow-up needed" lines). */
export function scanPatient(p: ScanPatient, today: string): ScanFind[] {
  const finds: ScanFind[] = [];
  const docs = [...p.docs].sort((a, b) => a.date.localeCompare(b.date));
  for (const doc of docs) {
    if (doc.type === "patient_message" || doc.type === "appointment") continue;
    for (const q of sentences(doc)) {
      const negated = NEGATED.test(q.text);
      if (!negated && !RECOMMEND.test(q.text)) continue;
      const mods = MODALITIES.filter((m) => m.re.test(q.text)).filter((m, _, all) => m.key !== "imaging" || all.length === 1);
      const mod = mods[0];
      if (!mod && !negated) continue;
      // Body site: from the sentence, or else from the report's exam line.
      const site = SITES.find((s) => s.re.test(q.text)) ?? SITES.find((s) => s.re.test(doc.text.split("\n")[0] + " " + doc.title));
      const either = mods.length > 1 && /\bor\b/i.test(q.text) ? [...mods].sort((a, b) => q.text.search(a.re) - q.text.search(b.re)).slice(0, 2).map((x) => x.label).join(" or ") : null;
      const test = `${either ?? mod?.label ?? "Follow-up"}${site && mod?.key !== "referral" && mod?.key !== "colonoscopy" && mod?.key !== "psa" ? ` ${site.label}` : mod?.key === "referral" && site ? ` to ${site.label}` : ""}`;
      const base: Omit<ScanFind, "status" | "priority" | "why" | "daysLate"> = {
        patientId: p.id,
        patientName: p.name,
        source: p.source,
        test,
        testKey: `${mod?.key ?? "x"}:${site?.key ?? "x"}`,
        reportDocId: doc.id,
        reportTitle: doc.title,
        reportDate: doc.date,
        quote: q,
      };
      if (negated) {
        finds.push({ ...base, status: "not_needed", daysLate: null, priority: -1, why: ["The report says no follow-up is needed, so nothing is flagged."] });
        continue;
      }
      // Timing from the report's own words.
      const iv = INTERVAL.exec(q.text);
      let window: ScanFind["window"];
      if (iv) {
        const lo = Number(iv[1]);
        const hi = Number(iv[2] ?? iv[1]);
        const ud = unitDays(iv[3].toLowerCase());
        window = { start: addDays(doc.date, /within/i.test(iv[0]) ? 0 : lo * ud), end: addDays(doc.date, hi * ud) };
      }
      // Proof in later records: same test AND same site.
      const later = docs.filter((d) => d.date > doc.date && d.id !== doc.id);
      const side = SIDE.exec(q.text)?.[1]?.toLowerCase();
      const proofFor = (m: (typeof MODALITIES)[number]) => {
        for (const d of later) {
          if (!COMPLETION_TYPES.has(d.type)) continue;
          const header = `${d.title} ${d.text.split("\n")[0]}`;
          for (const s of sentences(d)) {
            const imagingLike = d.type !== "visit_note";
            const sameTest = m.key === "imaging" ? /\b(CT|MRI|ultrasound|x-?ray|radiograph)\b/i.test(s.text) : m.re.test(s.text);
            if (!sameTest) continue;
            if (site && !site.re.test(s.text) && !site.re.test(header)) continue;
            if (side && (s.text + " " + header).toLowerCase().includes(side === "left" ? "right" : "left") && !(s.text + header).toLowerCase().includes(side)) continue;
            if (NOT_DONE.test(s.text)) continue;
            // In a visit note, the sentence must say it was done; in a report, its exam header must name the test.
            const consultNote = m.key === "referral" && m.re.test(header) && (!site || site.re.test(header));
            if (!imagingLike && !consultNote && !/\b(performed|completed|done|obtained|underwent)\b/i.test(s.text)) continue;
            if (imagingLike && !(m.key === "imaging" ? /\b(CT|MRI|ultrasound|x-?ray|radiograph)\b/i.test(header) : m.re.test(header)) && !/^(EXAM|PROCEDURE|TEST)\b/i.test(s.text)) continue;
            return { docId: d.id, title: d.title, date: d.date, quote: s, outside: d.type === "outside_record" };
          }
        }
        return undefined;
      };
      const proofs = mods.map(proofFor);
      // A documented decision (the patient declined) closes it without a test, and is shown as such.
      let declined: ScanFind["evidence"];
      for (const d of later) {
        const hit = sentences(d).find((s) => mods.some((m) => m.re.test(s.text)) && /\b(declin(es|ed)|refus(es|ed)|opted not|does not wish|chose not)\b/i.test(s.text));
        if (hit) {
          declined = { docId: d.id, title: d.title, date: d.date, quote: hit, outside: false };
          break;
        }
      }
      const evidence: ScanFind["evidence"] = proofs.every(Boolean) ? proofs[0] : undefined;
      const partial = !evidence && proofs.some(Boolean);
      let falseCompletion: ScanFind["falseCompletion"];
      let barrier: ScanFind["barrier"];
      for (const d of later) {
        const ss = sentences(d);
        if (d.type === "appointment" && !falseCompletion) {
          const first = ss.find((s) => !/^APPOINTMENT/i.test(s.text)) ?? ss[0];
          const isSame = mod!.re.test(d.text) && (!site || site.re.test(d.text));
          if (first && !isSame) falseCompletion = { docId: d.id, title: d.title, date: d.date, quote: first };
        }
        if (d.type === "patient_message" && !barrier) {
          for (const s of ss) {
            const b = BARRIER.find(([re]) => re.test(s.text));
            if (b) {
              barrier = { docId: d.id, date: d.date, quote: s, kind: b[1] };
              break;
            }
          }
        }
      }
      const daysLate = window ? dayDiff(window.end, today) : null;
      const status: ScanStatus = declined && !evidence ? "declined" : evidence ? (evidence.outside ? "closed_outside" : "closed") : !window ? "no_timing" : daysLate! > 0 ? "overdue" : dayDiff(window.start, today) >= 0 ? "due" : "not_due";
      const urgent = URGENT.exec(q.text)?.[0] ?? URGENT.exec(doc.text)?.[0];
      // Priority for review (not a clinical risk score).
      const why: string[] = [];
      let priority = 0;
      if (!evidence && !declined) {
        if (status === "overdue") {
          priority += Math.min(daysLate!, 1095) / 3;
          why.push(`${daysLate} days past the report's own window`);
        }
        if (status === "due") {
          priority += 25;
          why.push("Inside its window now, no proof yet");
        }
        if (status === "no_timing") {
          priority += 35;
          why.push("Recommended with no timing, and nothing later shows it happened");
        }
        if (urgent) {
          priority += 250;
          why.push(`Report wording: “${urgent}”`);
        }
        if (partial) {
          priority += 20;
          why.push("Only part of it was done");
        }
        if (falseCompletion) {
          priority += 40;
          why.push("A later visit looks like follow-up but was for something else");
        }
        if (barrier) {
          priority += 30;
          why.push(`Patient reported a barrier: ${barrier.kind.toLowerCase()}`);
        }
      }
      if (finds.some((x) => x.testKey === base.testKey && x.quote.text === q.text)) continue; // same line copied into another record
      finds.push({ ...base, window, daysLate, status, evidence: evidence ?? declined, falseCompletion, barrier, urgentWording: urgent, priority: Math.round(priority), why });
    }
  }
  // A later line that restates the same follow-up with no timing ("GI recommended repeat colonoscopy")
  // is the same item, not a second one: keep the version that has a window or a decision.
  return finds.filter((f) => f.status !== "no_timing" || !finds.some((g) => g !== f && g.testKey === f.testKey && g.status !== "no_timing" && g.status !== "not_needed"));
}

export const OPEN: ScanStatus[] = ["overdue", "due", "no_timing"];
export const isOpen = (f: ScanFind) => OPEN.includes(f.status);

export interface ScanSummary {
  patients: number;
  records: number;
  recommendations: number;
  notNeeded: number;
  closed: number;
  open: number;
  overdue: number;
  overYear: number;
  falseCompletions: number;
  barriers: number;
  notDue: number;
  lostPatients: number; // patients with at least one open follow-up
}

export function summarize(patients: ScanPatient[], finds: ScanFind[]): ScanSummary {
  const recs = finds.filter((f) => f.status !== "not_needed");
  const open = recs.filter(isOpen);
  return {
    patients: patients.length,
    records: patients.reduce((n, p) => n + p.docs.length, 0),
    recommendations: recs.length,
    notNeeded: finds.length - recs.length,
    closed: recs.filter((f) => f.status === "closed" || f.status === "closed_outside" || f.status === "declined").length,
    open: open.length,
    overdue: open.filter((f) => f.status === "overdue").length,
    overYear: open.filter((f) => (f.daysLate ?? 0) > 365).length,
    falseCompletions: open.filter((f) => f.falseCompletion).length,
    barriers: open.filter((f) => f.barrier).length,
    notDue: recs.filter((f) => f.status === "not_due").length,
    lostPatients: new Set(open.map((f) => f.patientId)).size,
  };
}

/** For generated patients: how often the scan matched what the generator intended. */
export function selfCheck(patients: ScanPatient[], finds: ScanFind[]) {
  let right = 0,
    total = 0;
  const misses: string[] = [];
  const by = new Map<string, ScanFind[]>();
  for (const f of finds) by.set(f.patientId, [...(by.get(f.patientId) ?? []), f]);
  for (const p of patients) {
    if (!p.truth) continue;
    total++;
    const fs = by.get(p.id) ?? [];
    const s = p.truth.scenario;
    const ok =
      s === "no_followup"
        ? fs.length > 0 && fs.every((f) => f.status === "not_needed")
        : s === "done" || s === "done_elsewhere"
          ? fs.some((f) => f.status === (s === "done" ? "closed" : "closed_outside"))
          : s === "not_due"
            ? fs.some((f) => f.status === "not_due" || f.status === "due")
            : s === "no_timing"
              ? fs.some((f) => f.status === "no_timing")
              : s === "false_completion"
                ? fs.some((f) => isOpen(f) && f.falseCompletion)
                : s === "barrier"
                  ? fs.some((f) => isOpen(f) && f.barrier)
                  : fs.some((f) => isOpen(f));
    if (ok) right++;
    else if (misses.length < 20) misses.push(`${p.id} (${s}, ${p.truth.testKey})`);
  }
  return { right, total, misses };
}

/** What a sentence is about: test, body site, side. Used to explain a match or a mismatch. */
export function describe(text: string): { test?: string; site?: string; side?: string } {
  return {
    test: MODALITIES.find((m) => m.key !== "imaging" && m.re.test(text))?.label ?? MODALITIES.find((m) => m.re.test(text))?.label,
    site: SITES.find((s) => s.re.test(text))?.label,
    side: SIDE.exec(text)?.[1]?.toLowerCase(),
  };
}
