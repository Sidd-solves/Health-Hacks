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
    if (done && canceled && done.documentId !== canceled.documentId) {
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

const SAYS_DONE = /\b(completed|complete|done|attended|took place|was seen|were seen|been seen|seen by|seen in|seen at|seen on|had (?:the|my|her|his|their) (?:visit|appointment|appt|exam|scan|procedure))\b/i;
const STOP_WORDS = new Set("with from that this have will been were appointment appt visit status type reason patient new possible".split(" "));

/** Sentences of a document, with their character offsets (so the citation is the record's own words). */
function sentences(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const re = /[^.\n]+[.\n]?/g;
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
    const topic = `${a.department ?? ""} ${a.purpose ?? ""}`.toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !STOP_WORDS.has(w)) ?? [];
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

/** An amended document vs. the original it corrects. */
export function amendmentConflict(state: CaseState, amendedId: string, originalId: string, amendedCite: Citation, originalCite: Citation): Conflict {
  const dates = new Map(state.documents.map((d) => [d.id, d.documentedAt ?? d.occurredAt]));
  void amendedId;
  void originalId;
  return { ...conflictFromInconsistency("An amended report corrects an earlier version.", originalCite, amendedCite, dates), status: "unresolved" };
}
