/**
 * Structured contradiction checks (PURE). Each conflict carries both exact
 * passages with dates and sources. Model-reported inconsistencies (with both
 * quotes located) are also turned into conflicts here.
 */
import type { Appointment, CaseState, Citation, Conflict } from "@/shared/types";
import { stableId } from "../ids";

export function conflictFromInconsistency(
  description: string,
  a: Citation,
  b: Citation,
  dates: Map<string, string | undefined>,
): Conflict {
  const [x, y] = a.documentId < b.documentId ? [a, b] : [b, a];
  const c: Conflict = {
    id: stableId("conflict", x.documentId, x.start, y.documentId, y.start),
    description,
    sideA: { documentId: x.documentId, citation: x },
    sideB: { documentId: y.documentId, citation: y },
    status: "unresolved",
  };
  const da = dates.get(x.documentId);
  const db = dates.get(y.documentId);
  if (da) c.sideA.date = da;
  if (db) c.sideB.date = db;
  return c;
}

const COMPLETED = /\b(completed|done|attended|seen)\b/i;
const CANCELED = /\b(cancel+ed|no[- ]show|did not attend|not rescheduled)\b/i;

/** Referral/appointment status contradictions across documents (e.g. completed vs canceled). */
export function appointmentStatusConflicts(state: CaseState): Conflict[] {
  const out: Conflict[] = [];
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  const byDay = new Map<string, Appointment[]>();
  for (const a of state.appointments) {
    if (!a.scheduledFor) continue;
    const k = a.scheduledFor.slice(0, 10);
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  for (const [day, appts] of byDay) {
    const done = appts.find((a) => a.status === "attended" || a.citations.some((c) => COMPLETED.test(c.quote)));
    const canceled = appts.find((a) => a.status === "canceled" || a.status === "no_show" || a.citations.some((c) => CANCELED.test(c.quote)));
    // Same day is not enough: a dermatology visit and an eye exam on 6/2 don't contradict each other.
    if (done && canceled && done.documentId !== canceled.documentId && sameService(done, canceled)) {
      out.push(
        conflictFromInconsistency(
          `One record says the ${day} visit happened; another says it was canceled.`,
          done.citations[done.citations.length - 1],
          canceled.citations[canceled.citations.length - 1],
          dates,
        ),
      );
    }
  }
  return out;
}

const serviceWords = (a: Appointment) => `${a.department ?? ""} ${a.purpose ?? ""} ${a.citations.map((c) => c.quote).join(" ")}`.toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !STOP_WORDS.has(w) && !CANCELED.test(w) && !COMPLETED.test(w)) ?? [];
function sameService(a: Appointment, b: Appointment): boolean {
  const wb = serviceWords(b).map((w) => w.slice(0, 5));
  return serviceWords(a).some((w) => wb.includes(w.slice(0, 5)));
}

/** A date as people write it in notes: 6/2, 06/02, 6/2/26, 06/02/2026, 2026-06-02, June 2, Jun 2. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function mentionsDay(text: string, isoDay: string): boolean {
  const [y, m, d] = isoDay.split("-").map(Number);
  if (!y || !m || !d) return false;
  const t = text.toLowerCase();
  for (const x of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) {
    const yy = x[3] ? (x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3])) : y;
    if (Number(x[1]) === m && Number(x[2]) === d && yy === y) return true;
  }
  if (t.includes(isoDay)) return true;
  const name = MONTHS[m - 1];
  return new RegExp(`\\b${name}[a-z]*\\.?\\s+${d}(?!\\d)`, "i").test(t);
}

const SAYS_DONE = /\b(completed|complete|done|attended|took place|was seen|were seen|been seen|seen by|seen in|seen at|seen on|had (?:the|my|her|his|their|a) [a-z][a-z -]{2,30})\b/i;
const STOP_WORDS = new Set("with from that this have will been were appointment appt visit status type reason patient new possible procedure provider clinic scheduled scheduling record records referral summary portal arrived arrive pending reschedule rescheduled".split(" "));

/** Sentences of a document, with their character offsets (so the citation is the record's own words). */
function sentences(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  // A period inside a number ("6.2 %", "2.8 cm") does not end a sentence.
  const re = /(?:[^.\n]|\.(?=\d))+[.\n]?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (body.length > 3) out.push({ start: m.index + lead, end: m.index + lead + body.length, text: body });
  }
  return out;
}

/**
 * One record says a visit happened on a day; the clinic that would have seen the patient says that
 * same visit was canceled or missed (or the reverse). The claim can sit in any record (a referral
 * tracker, a discharge summary, a patient message), not only in an appointment record.
 * Both sides must name the same day and share the service's words (the department or purpose).
 */
export function completionClaimConflicts(state: CaseState): Conflict[] {
  const out: Conflict[] = [];
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  for (const a of state.appointments) {
    if (!a.scheduledFor) continue;
    const missed = a.status === "canceled" || a.status === "no_show" || a.citations.some((c) => CANCELED.test(c.quote));
    const went = a.status === "attended";
    if (!missed && !went) continue;
    const day = a.scheduledFor.slice(0, 10);
    // The service in the appointment's own words: department, purpose and the quoted exam line.
    const topic = serviceWords(a);
    if (!topic.length) continue;
    const own = a.citations.find((c) => (missed ? CANCELED : COMPLETED).test(c.quote)) ?? a.citations[a.citations.length - 1];
    if (!own) continue;
    for (const d of state.documents) {
      if (d.id === a.documentId) continue;
      for (const s of sentences(d.text)) {
        const claim = missed ? SAYS_DONE.test(s.text) && !CANCELED.test(s.text) : CANCELED.test(s.text) && !SAYS_DONE.test(s.text);
        if (!claim || !mentionsDay(s.text, day)) continue;
        if (!topic.some((w) => s.text.toLowerCase().includes(w.slice(0, 6)))) continue;
        const cite: Citation = { documentId: d.id, start: s.start, end: s.end, quote: d.text.slice(s.start, s.end) };
        out.push(
          conflictFromInconsistency(
            missed ? `One record says the ${day} visit was completed; the clinic's own record says it was canceled or missed.` : `One record says the ${day} visit was canceled or missed; the clinic's own record says it happened.`,
            own,
            cite,
            dates,
          ),
        );
        break;
      }
    }
  }
  return out;
}

/** Words that carry no subject on their own ("follow-up imaging is needed", sides, section names). */
const NO_SUBJECT = new Set(
  "the and for with was were are not no none this that from has have had per only side right left bilateral both follow followup imaging needed need needs necessary recommend recommended recommends further additional routine study exam report findings finding impression comparison technique history indication normal abnormal abnormality unremarkable months month years year weeks week days".split(" "),
);
const subjectWords = (q: string) => new Set((q.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !NO_SUBJECT.has(w) && !/^\d+$/.test(w)));
const BOILERPLATE = /^\s*(comparison|technique|history|indication|clinical history|reason for exam)\s*:/i;

/**
 * A model-reported disagreement is kept only when both quotes are about the SAME thing (they share
 * a subject word: "A1c", "breast" + "mass", "ovarian cyst"). A "no follow-up needed" about one finding
 * and a recommendation about another, or a section header, is not a contradiction.
 */
export function sameSubject(a: string, b: string): boolean {
  if (BOILERPLATE.test(a) || BOILERPLATE.test(b)) return false;
  const wa = subjectWords(a);
  const wb = subjectWords(b);
  // Same word, or the same stem ("cyst"/"cystic", "ovary"/"ovarian").
  for (const w of wa) if (wb.has(w) || [...wb].some((x) => x.length >= 4 && w.length >= 4 && x.slice(0, 4) === w.slice(0, 4))) return true;
  return false;
}

// ---------------------------------------------------------------- numbers and sides copied wrong

/** Lab tests a note commonly quotes back, with the words used for them. */
const TESTS: [string, RegExp][] = [
  ["A1c", /\b(?:hemoglobin\s+a1c|hba1c|a1c)\b/i],
  ["hemoglobin", /\b(?:hemoglobin(?!\s+a1c)|hgb|hb)\b/i],
  ["ferritin", /\bferritin\b/i],
  ["TSH", /\btsh\b/i],
  ["PSA", /\bpsa\b/i],
  ["LDL", /\bldl\b/i],
  ["creatinine", /\bcreatinine\b/i],
  ["vitamin B12", /\b(?:vitamin\s+)?b12\b/i],
];
const RESULT_TYPES = new Set(["lab_report"]);
const CLAIM_TYPES = new Set(["visit_note", "consult_note", "discharge", "correspondence", "patient_message", "referral"]);
const num = (s: string) => Number(s.replace(",", "."));

/**
 * A note quotes a lab value that the lab report contradicts ("A1c drawn 4/2 was 6.2 %" vs the 4/2
 * report "Hemoglobin A1c 9.4 %"). Only the same test, from the same collection day, more than 10% apart.
 */
export function valueConflicts(state: CaseState): Conflict[] {
  const out: Conflict[] = [];
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  for (const lab of state.documents.filter((d) => RESULT_TYPES.has(d.type) && d.occurredAt)) {
    const day = lab.occurredAt!.slice(0, 10);
    for (const ls of sentences(lab.text)) {
      for (const [, re] of TESTS) {
        const m = re.exec(ls.text);
        if (!m) continue;
        const after = ls.text.slice(m.index + m[0].length);
        const v = /^[^0-9\n]{0,12}?(\d+(?:[.,]\d+)?)/.exec(after);
        if (!v) continue;
        const truth = num(v[1]);
        for (const d of state.documents.filter((x) => x.id !== lab.id && CLAIM_TYPES.has(x.type))) {
          for (const s of sentences(d.text)) {
            const tm = re.exec(s.text);
            if (!tm || !mentionsDay(s.text, day)) continue;
            const rest = s.text.slice(tm.index + tm[0].length).replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ");
            const cv = /(\d+(?:[.,]\d+)?)/.exec(rest);
            if (!cv) continue;
            const claimed = num(cv[1]);
            if (Math.abs(claimed - truth) <= Math.max(0.1, truth * 0.1)) continue;
            out.push(
              conflictFromInconsistency(
                `A note quotes ${m[0]} from ${day} as ${cv[1]}; the lab report says ${v[1]}.`,
                { documentId: lab.id, start: ls.start, end: ls.end, quote: lab.text.slice(ls.start, ls.end) },
                { documentId: d.id, start: s.start, end: s.end, quote: d.text.slice(s.start, s.end) },
                dates,
              ),
            );
          }
        }
        break;
      }
    }
  }
  return out;
}

const SIDE = /\b(left|right|lt|rt)\b/gi;
const FINDING = /\b(mass|nodule|lesion|cyst|tumou?r|opacity|calcification)s?\b/i;
const SIZE = /\b(\d+(?:\.\d+)?)\s*(mm|cm)\b/i;
const sideOf = (t: string) => {
  const s = new Set([...t.matchAll(SIDE)].map((m) => (m[1].toLowerCase().startsWith("l") ? "left" : "right")));
  return s.size === 1 ? [...s][0] : null;
};

/**
 * The same finding (same size, same kind, same organ) is placed on opposite sides by a note and by
 * the imaging report ("12 mm mass in the RIGHT breast" vs "12 mm irregular mass, LEFT breast").
 */
export function lateralityConflicts(state: CaseState): Conflict[] {
  const out: Conflict[] = [];
  const dates = new Map(state.documents.map((d) => [d.id, d.occurredAt ?? d.documentedAt]));
  for (const rep of state.documents.filter((d) => d.type === "imaging_report")) {
    for (const rs of sentences(rep.text)) {
      const f = FINDING.exec(rs.text);
      const z = SIZE.exec(rs.text);
      const side = sideOf(rs.text);
      if (!f || !z || !side) continue;
      const organ = subjectWords(rs.text);
      for (const d of state.documents.filter((x) => x.id !== rep.id && CLAIM_TYPES.has(x.type))) {
        for (const s of sentences(d.text)) {
          const f2 = FINDING.exec(s.text);
          const z2 = SIZE.exec(s.text);
          const side2 = sideOf(s.text);
          if (!f2 || !z2 || !side2 || side2 === side) continue;
          if (f2[1].toLowerCase().slice(0, 4) !== f[1].toLowerCase().slice(0, 4)) continue;
          if (num(z2[1]) !== num(z[1]) || z2[2].toLowerCase() !== z[2].toLowerCase()) continue;
          const shared = [...subjectWords(s.text)].some((w) => !FINDING.test(w) && [...organ].some((o) => o.slice(0, 4) === w.slice(0, 4)));
          if (!shared) continue;
          out.push(
            conflictFromInconsistency(
              `The same ${z[0]} ${f[1].toLowerCase()} is on the ${side} in the imaging report and on the ${side2} in another record.`,
              { documentId: rep.id, start: rs.start, end: rs.end, quote: rep.text.slice(rs.start, rs.end) },
              { documentId: d.id, start: s.start, end: s.end, quote: d.text.slice(s.start, s.end) },
              dates,
            ),
          );
        }
      }
    }
  }
  return out;
}

/** An amended document vs. the original it corrects. */
export function amendmentConflict(state: CaseState, amendedId: string, originalId: string, amendedCite: Citation, originalCite: Citation): Conflict {
  const dates = new Map(state.documents.map((d) => [d.id, d.documentedAt ?? d.occurredAt]));
  void amendedId;
  void originalId;
  return { ...conflictFromInconsistency("An amended report corrects an earlier version.", originalCite, amendedCite, dates), status: "unresolved" };
}
