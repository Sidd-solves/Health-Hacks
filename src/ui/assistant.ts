/**
 * Case assistant: answers a question about ONE patient from the engine's CaseState.
 * Deterministic and offline (no model): it picks the matching part of the case graph, or searches
 * the record text, and every line it returns carries the exact source passage. When nothing in the
 * record answers the question it says so instead of guessing.
 */
import type { CaseState, Citation, Task } from "@/shared/types";
import { BARRIER, DUE, fmtDate, plainWhy } from "./labels";
import { unanalyzedDocs } from "./caseGaps";
import { isLate } from "./data";
import { catchLine } from "./visitCatch";

export interface AnswerLine {
  text: string;
  cite?: Citation;
  tone?: "rose" | "amber" | "emerald" | "sky" | "violet" | "slate";
  /** A small heading that splits a two-part answer (not a statement, so it carries no quote). */
  section?: boolean;
}
export interface Answer {
  headline: string;
  lines: AnswerLine[];
  /** What part of the record the answer came from (shown under the answer). */
  basis: string;
  found: boolean;
}

const CLOSED = new Set(["verified", "declined", "replaced", "deferred"]);
const STOP = new Set("the a an and or of to in on for is are was were be been it this that with what when who why how did does do has have had any about from at by as patient patients her his their there they she he me my we our you your can could should would will happened happen type record records visit note report date time tell know show give get find said say much many any some".split(" "));

export const SUGGESTED = ["What's overdue and why?", "What should happen next?", "Who owns each follow-up?", "Is anything blocking care?", "Which results are still missing?", "What did the patient tell us?"];

function originCite(s: CaseState, t: Task): Citation | undefined {
  const f = t.recommendationOf ? s.findings.find((x) => x.id === t.recommendationOf) : undefined;
  const o = t.orderId ? s.orders.find((x) => x.id === t.orderId) : undefined;
  return f?.recommendation?.citations[0] ?? f?.citations[0] ?? o?.citations[0] ?? t.evidence[0]?.citations[0];
}

const words = (q: string) => q.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];

/** Everyday words for the terms records use ("lung scan" -> chest CT). */
const SYN: Record<string, string[]> = {
  scan: ["ct", "mri", "imaging", "x-ray", "ultrasound", "pet"],
  lung: ["chest", "pulmonary", "nodule"],
  lungs: ["chest", "pulmonary", "nodule"],
  heart: ["cardi", "echo"],
  colon: ["colonoscopy"],
  thyroid: ["tsh", "thyroid"],
  blood: ["lab", "cbc", "panel"],
  shoulder: ["shoulder"],
  knee: ["knee"],
};
const expand = (w: string[]) => [...new Set(w.flatMap((x) => [x, ...(SYN[x] ?? [])]))];
function taskText(s: CaseState, t: Task) {
  const f = t.recommendationOf ? s.findings.find((x) => x.id === t.recommendationOf) : undefined;
  return `${t.title} ${f?.description ?? ""} ${f?.recommendation?.text ?? ""}`.toLowerCase();
}

/** Tasks the question names ("the MRI", "her lung scan"), or all open ones. */
function scopeTasks(s: CaseState, q: string, includeClosed = false): Task[] {
  const pool = includeClosed ? s.tasks : s.tasks.filter((t) => !CLOSED.has(t.outcome));
  const w = expand(words(q)).filter((x) => x.length > 1);
  const score = (t: Task) => w.filter((x) => new RegExp(`\\b${x.replace(/[^a-z0-9-]/g, "")}`).test(taskText(s, t))).length;
  const best = Math.max(0, ...pool.map(score));
  const named = best > 0 ? pool.filter((t) => score(t) === best) : [];
  return named.length ? named : pool.filter((t) => !CLOSED.has(t.outcome));
}

function ownerText(t: Task) {
  const o = t.owner;
  if (o.state === "none") return "nobody is named";
  if (o.transfer && !o.transfer.acceptedBy) return `transfer from ${o.transfer.from} to ${o.transfer.to} not accepted yet`;
  return `${o.name ?? o.team ?? "someone"}${o.state === "suggested" ? " (suggested, not confirmed)" : o.state === "acknowledged" ? " (acknowledged)" : ""}`;
}

/** Search the record text for sentences that share the question's words. */
function search(s: CaseState, q: string): AnswerLine[] {
  const w = words(q);
  if (!w.length) return [];
  const hits: { score: number; line: AnswerLine }[] = [];
  for (const d of s.documents) {
    const re = /[^.!?\n]+[.!?]?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(d.text))) {
      const sent = m[0].trim();
      if (sent.length < 12) continue;
      const low = `${d.title} ${sent}`.toLowerCase();
      const own = sent.toLowerCase();
      const score = w.filter((x) => new RegExp(`\\b${x}`).test(low)).length;
      if (score < Math.max(1, Math.ceil(w.length * 0.6)) || !w.some((x) => own.includes(x))) continue;
      const start = m.index + m[0].indexOf(sent);
      hits.push({ score: score + (score === w.length ? 2 : 0), line: { text: `${d.title}${d.occurredAt ? `, ${fmtDate(d.occurredAt)}` : ""}`, cite: { documentId: d.id, start, end: start + sent.length, quote: sent } } });
    }
  }
  const perDoc = new Map<string, number>();
  return hits
    .sort((a, b) => b.score - a.score)
    .filter((h) => {
      const n = perDoc.get(h.line.cite!.documentId) ?? 0;
      perDoc.set(h.line.cite!.documentId, n + 1);
      return n < 2;
    })
    .slice(0, 4)
    .map((h) => h.line);
}

type Part = { headline: string; lines: AnswerLine[]; basis: string; found: boolean; title?: string };
const TITLE: Record<string, string> = { done: "Was it done?", when: "When it is due", recommend: "What the record recommended", visit: "What was said in the visit", why: "Why it was needed, and where it stands", barrier: "What is in the way", status: "Open follow-ups", next: "Next steps", owner: "Owners", results: "Results", said: "What the patient said", conflict: "Disagreements", summary: "Summary" };

/** Why a follow-up is still needed: what the record recommended, and where it stands now. */
function why(s: CaseState, q: string, first: string): Part {
  const ts = scopeTasks(s, q, true);
  const lines = ts.map<AnswerLine>((t) => {
    const f = t.recommendationOf ? s.findings.find((x) => x.id === t.recommendationOf) : undefined;
    const reason = f ? `${f.description}. The record recommends: ${f.recommendation?.text ?? t.title}` : t.title;
    const state = CLOSED.has(t.outcome) ? `Closed (${t.outcome.replace(/_/g, " ")}).` : t.outcome === "evidence_found" || t.outcome === "awaiting_review" ? "Completion evidence found; a clinician still has to verify it." : `Still open (${DUE[t.due.state].label.toLowerCase()}): ${plainWhy(t.due.why)}`;
    return { text: `${reason} ${state}`, cite: originCite(s, t), tone: CLOSED.has(t.outcome) ? "emerald" : t.due.state === "overdue" ? "rose" : "amber" };
  });
  const open = ts.filter((t) => !CLOSED.has(t.outcome)).length;
  return {
    headline: !lines.length ? `No follow-up for that is recorded for ${first}.` : open ? `${first} still needs it because the record recommended it and nothing yet shows it was done:` : `That follow-up is already closed for ${first}:`,
    lines,
    basis: "The recommendation in the record and the follow-up's status",
    found: lines.length > 0,
  };
}

function barriers(s: CaseState, q: string): Part {
  const scoped = new Set(scopeTasks(s, q, true).map((t) => t.id));
  const all = s.barriers.filter((b) => b.status !== "addressed");
  const named = all.filter((b) => scoped.has(b.taskId));
  const bs = named.length ? named : all;
  const lines = bs.map<AnswerLine>((b) => {
    const t = s.tasks.find((x) => x.id === b.taskId);
    const past = !!t && CLOSED.has(t.outcome);
    return {
      text: `${BARRIER[b.kind]} on “${t?.title ?? "a follow-up"}”${b.provenance === "patient_reported" ? " (the patient told us)" : ""}${past ? ". That follow-up has since closed, so this is history, not a next step" : b.nextAction ? `. Next: ${b.nextAction}` : ""}.`,
      cite: b.citations[0],
      tone: past ? "slate" : "amber",
    };
  });
  const live = bs.filter((b) => { const t = s.tasks.find((x) => x.id === b.taskId); return !(t && CLOSED.has(t.outcome)); }).length;
  return { headline: live ? `${live} barrier${live > 1 ? "s" : ""} in the way:` : lines.length ? "No current barriers; earlier ones are shown for history." : "No barriers are recorded.", lines, basis: "Recorded barriers", found: true };
}

const INTENTS: { id: string; re: RegExp }[] = [
  { id: "visit", re: /\b(?:doctor|clinician|dr\.?|provider|i|we|you)\s+(?:say|said|tell|told|mention(?:ed)?|promise(?:d)?)\b.*\b(?:visit|room|conversation|appointment|transcript)|\b(?:in|during) (?:the|today'?s|that|my|our|the recorded) (?:visit|conversation)|recorded visit|visit conversation/ },
  { id: "done", re: /\b(?:is|was|has|have|did)\b.*\b(?:done|complete[d]?|finished|performed|happen(?:ed)?|closed?|taken care of)\b|\bdid (?:she|he|they|the patient) (?:get|go|have|do)\b|\b(?:was|is) (?:the|that) .* (?:for|about|related to)\b|\bdid (?:anyone|someone|we|they|you|i|the doctor) (?:order|book|schedule|send|refer)\b|\bcount(?:s)? as\b|\bclose(?:s)? (?:it|the)\b/ },
  { id: "when", re: /\bwhen\b|\bdue\b|deadline|\bby what date\b|how (?:long|soon)|time ?frame|window/ },
  { id: "recommend", re: /recommend|advi[sc]e|suggest(?:ed|s)?\b|radiologist|what did the (?:report|ct|mri|scan|imaging)|report say/ },
  { id: "why", re: /\bwhy\b.*\b(need|still|open|have to|must|get|another|again)|\b(reason|purpose) for\b/ },
  { id: "status", re: /overdue|late|behind|still open|status|what.?s open|outstanding|unfinished/ },
  { id: "next", re: /\bnext\b|should (i|we)|to do\b|action|plan\b/ },
  { id: "owner", re: /\bwho\b(?! is (?:she|he|this|the patient|they)\b)|owner|\bown\b|responsib|assigned|in charge/ },
  { id: "barrier", re: /block|barrier|ride|transport|insurance|cost|afford|language|can.?t|stuck|stopping|prevent|in the way|keeping (her|him|them)/ },
  { id: "results", re: /result|\blab|missing|pending|waiting|received/ },
  { id: "said", re: /patient (said|told|report)|told us|\bsaid\b|reported|\bcall/ },
  { id: "conflict", re: /conflict|disagree|contradict|mismatch/ },
  { id: "summary", re: /summar|overview|history|tell me about|who is (?:she|he|this|the patient|they)\b|background|concern/ },
];

function part(id: string, s: CaseState, q: string, first: string): Part {
  const tasks = scopeTasks(s, q);
  switch (id) {
    case "why":
      return why(s, q, first);
    case "barrier":
      return barriers(s, q);
    case "done": {
      const ts = scopeTasks(s, q, true);
      const lines: AnswerLine[] = [];
      let direct = "";
      for (const t of ts) {
        const state = CLOSED.has(t.outcome)
          ? t.outcome === "verified" ? "Yes. Done, and verified by a clinician." : `Closed as ${t.outcome.replace(/_/g, " ")}.`
          : t.outcome === "evidence_found" || t.outcome === "awaiting_review" ? "Evidence it was done was found; a clinician still has to verify it." : `Not yet. Nothing in the record shows it was done (${DUE[t.due.state].label.toLowerCase()}).`;
        lines.push({ text: `${t.title}: ${state}`, cite: originCite(s, t), tone: t.outcome === "verified" ? "emerald" : CLOSED.has(t.outcome) ? "slate" : t.due.state === "overdue" ? "rose" : "amber" });
        // Records the question names ("the knee appointment") first; otherwise every record checked.
        const qw = expand(words(q));
        // Score by the record's title first (it names the visit), then by the explanation.
        const score = (e: (typeof t.evidence)[number]) => {
          const title = (s.documents.find((d) => d.id === e.documentId)?.title ?? "").toLowerCase();
          return qw.reduce((n, x) => n + (title.includes(x) ? 3 : e.explanation.toLowerCase().includes(x) ? 1 : 0), 0);
        };
        const top = Math.max(0, ...t.evidence.map(score));
        const named = top > 0 ? t.evidence.filter((e) => score(e) === top) : [];
        if (named.length === 1 && /\b(?:was|is|did) (?:the|that|this|her|his)\b.*\b(?:for|about|related to|count|close)/.test(q)) {
          direct = named[0].supports === "against" ? "No. CareThread checked that record, and it does not count toward this follow-up:" : named[0].supports === "partial" ? "Only in part:" : "Yes, that record counts as completion evidence (a clinician still verifies it):";
        }
        for (const e of named.length && named.length < t.evidence.length ? named : t.evidence) {
          const d = s.documents.find((x) => x.id === e.documentId);
          const verdict = e.supports === "against" ? "Does not count" : e.supports === "partial" ? "Counts only in part" : "Counts as completion evidence";
          lines.push({ text: `${verdict}: ${d?.title ?? "a record"}${d?.occurredAt ? `, ${fmtDate(d.occurredAt)}` : ""}. ${e.explanation}`, cite: e.citations[0], tone: e.supports === "against" ? "amber" : e.supports === "partial" ? "sky" : "emerald" });
        }
      }
      const any = ts.some((t) => !CLOSED.has(t.outcome));
      return { headline: direct || (!ts.length ? `No follow-up for that is recorded for ${first}.` : any ? `Not done yet, as far as the record shows. Here is what CareThread checked:` : `Yes, that is closed:`), lines, basis: "Each follow-up's status and every record checked as possible proof", found: ts.length > 0 };
    }
    case "when": {
      const ts = scopeTasks(s, q, true);
      const lines = ts.map<AnswerLine>((t) => ({ text: `${t.title}: ${CLOSED.has(t.outcome) ? "already closed" : DUE[t.due.state].label.toLowerCase()}. ${plainWhy(t.due.why)}`, cite: originCite(s, t), tone: CLOSED.has(t.outcome) ? "emerald" : t.due.state === "overdue" ? "rose" : t.due.state === "needs_clarification" ? "violet" : "amber" }));
      return { headline: lines.length ? "When each is due, from the timing the record gives:" : `No follow-up for that is recorded for ${first}.`, lines, basis: "Timing taken from the record's own words; unclear timing is flagged, not guessed", found: lines.length > 0 };
    }
    case "recommend": {
      const w = expand(words(q)).filter((x) => !["recommend", "recommended", "radiologist", "report", "say", "suggest"].includes(x));
      const recs = s.findings.filter((f) => f.recommendation);
      const named = recs.filter((f) => w.some((x) => `${f.description} ${f.recommendation!.text}`.toLowerCase().includes(x)));
      const lines = (named.length ? named : recs).map<AnswerLine>((f) => {
        const t = s.tasks.find((x) => x.recommendationOf === f.id);
        return { text: `${f.description}: “${f.recommendation!.text}”${t ? ` Tracked as a follow-up (${CLOSED.has(t.outcome) ? "closed" : DUE[t.due.state].label.toLowerCase()}).` : ""}`, cite: f.recommendation!.citations[0] ?? f.citations[0], tone: "sky" };
      });
      return { headline: lines.length ? "What the record recommended, in its own words:" : `No recommendations are recorded for ${first}.`, lines, basis: "Recommendations found in reports and notes", found: lines.length > 0 };
    }
    case "visit": {
      const convs = s.documents.filter((d) => /\b(conversation|transcript)\b/i.test(`${d.title} ${d.source.name}`));
      const ids = new Set(convs.map((d) => d.id));
      const lines: AnswerLine[] = [];
      for (const o of s.orders) {
        const c = o.citations.find((x) => ids.has(x.documentId));
        if (c) lines.push({ text: `${o.label}${o.citations.some((x) => !ids.has(x.documentId)) ? " (also in the written record)" : " (said out loud; no order in the written record)"}`, cite: c, tone: o.citations.some((x) => !ids.has(x.documentId)) ? "emerald" : "amber" });
      }
      for (const f of s.findings) {
        const c = f.recommendation?.citations.find((x) => ids.has(x.documentId));
        if (c) lines.push({ text: `Plan: ${f.recommendation!.text}`, cite: c, tone: "sky" });
      }
      const unread = new Set(unanalyzedDocs(s).map((d) => d.id));
      for (const d of convs.filter((x) => unread.has(x.id))) lines.push(...visitCatches(d));
      dedupe(lines);
      return { headline: lines.length ? "Tests and plans said in the visit:" : `No visit conversation with a test or plan is in ${first}'s record.`, lines, basis: "Visit conversations: orders and plans quoted from them, plus live catches from any not yet read", found: lines.length > 0 };
    }
    case "status": {
      const lines = tasks.map<AnswerLine>((t) => ({ text: `${t.title}: ${DUE[t.due.state].label.toLowerCase()}. ${plainWhy(t.due.why)}`, cite: originCite(s, t), tone: t.due.state === "overdue" ? "rose" : "amber" }));
      const overdue = tasks.filter(isLate).length;
      return { headline: lines.length ? `${first} has ${lines.length} open follow-up${lines.length > 1 ? "s" : ""}${overdue ? `, ${overdue} overdue` : ""}.` : `${first} has no open tracked follow-ups.`, lines, basis: "Open follow-ups and their documented timing", found: true };
    }
    case "next": {
      const lines = tasks.map<AnswerLine>((t) => {
        const b = s.barriers.find((x) => x.taskId === t.id && x.status !== "addressed");
        const step = b ? (b.nextAction ?? `Remove the barrier first (${BARRIER[b.kind].toLowerCase()})`) : t.owner.state === "none" ? "Name an owner" : t.outcome === "evidence_found" || t.outcome === "awaiting_review" ? "Verify the evidence and close it" : t.due.state === "needs_clarification" ? "A clinician needs to set the timing" : "Schedule it with the patient";
        return { text: `${t.title} → ${step}.`, cite: b?.citations[0] ?? originCite(s, t), tone: b ? "amber" : "sky" };
      });
      return { headline: lines.length ? "Suggested next steps, most urgent first:" : `No tracked follow-up is open for ${first}.`, lines, basis: "Open follow-ups, owners and barriers (a suggestion, not a decision)", found: true };
    }
    case "owner": {
      const lines = tasks.map<AnswerLine>((t) => ({ text: `${t.title}: ${ownerText(t)}.`, cite: originCite(s, t), tone: t.owner.state === "none" ? "rose" : "slate" }));
      return { headline: "Who owns each open follow-up:", lines, basis: "Ownership on each follow-up", found: lines.length > 0 };
    }
    case "results": {
      const lines = s.orders
        .filter((o) => o.state !== "canceled" && o.state !== "replaced")
        .map<AnswerLine>((o) => {
          const r = s.results.find((x) => x.orderId === o.id);
          return { text: r ? `${o.label}: result received${r.reviewedBy ? " and reviewed" : ", not reviewed yet"}.` : `${o.label}: ordered${o.orderedAt ? ` ${fmtDate(o.orderedAt)}` : ""}, no result in the record.`, cite: r?.summaryCitations[0] ?? o.citations[0], tone: r ? (r.reviewedBy ? "emerald" : "amber") : "rose" };
        });
      return { headline: lines.length ? "Orders and whether their results came back:" : "No orders in the record.", lines, basis: "Orders matched to results", found: lines.length > 0 };
    }
    case "said": {
      const lines: AnswerLine[] = [
        ...s.summary.filter((x) => x.provenance === "patient_reported").map<AnswerLine>((x) => ({ text: x.text, cite: x.citations[0], tone: "violet" })),
        ...s.barriers.filter((b) => b.provenance === "patient_reported").map<AnswerLine>((b) => ({ text: `Reported: ${BARRIER[b.kind].toLowerCase()}.`, cite: b.citations[0], tone: "violet" })),
      ];
      return { headline: lines.length ? `What ${first} told the care team:` : `Nothing ${first} said is in the record yet.`, lines, basis: "Statements marked patient-reported", found: lines.length > 0 };
    }
    case "conflict": {
      const lines = s.conflicts.map<AnswerLine>((c) => ({ text: `${c.description} (${c.status.replace(/_/g, " ")})`, cite: c.sideA.citation, tone: c.status === "resolved" ? "emerald" : "rose" }));
      return { headline: lines.length ? "Where the records disagree:" : "No disagreements between records were found.", lines, basis: "Conflicts between documents", found: true };
    }
    default: {
      const lines = s.summary.slice(0, 6).map<AnswerLine>((x) => ({ text: x.text, cite: x.citations[0], tone: "sky" }));
      return { headline: `${s.patient.name}, in short:`, lines, basis: "The cited case summary", found: lines.length > 0 };
    }
  }
}

/** Records in the case that CareThread has not read yet and that mention the question's words. */
function unreadHits(s: CaseState, q: string, loose = true): AnswerLine[] {
  const unread = unanalyzedDocs(s);
  if (!unread.length) return [];
  const w = loose ? expand(words(q)) : words(q);
  const named = unread.filter((d) => w.some((x) => `${d.title} ${d.text}`.toLowerCase().includes(x)));
  const seen = new Set<string>();
  return named.flatMap<AnswerLine>((d) => {
    if (/\b(conversation|transcript)\b/i.test(`${d.title} ${d.source.name}`)) {
      const c = dedupe(visitCatches(d), seen).filter((l) => !w.length || w.some((x) => l.text.toLowerCase().includes(x) || (l.cite?.quote ?? "").toLowerCase().includes(x)));
      if (c.length) return c;
    }
    const key = `${d.title}|${d.text.slice(0, 80)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const t = d.text.trim();
    const cut = t.length > 260 ? Math.max(t.lastIndexOf(".", 260) + 1, 120) : t.length;
    const start = d.text.indexOf(t);
    return { text: `“${d.title}” is in the case but has not been analyzed yet, so any follow-up in it is not tracked. Its opening:`, cite: { documentId: d.id, start, end: start + cut, quote: d.text.slice(start, start + cut) }, tone: "violet" };
  });
}

export function answer(s: CaseState, raw: string): Answer {
  // The patient's own name matches every record header, so it never counts as a search word.
  const names = s.patient.name.toLowerCase().split(/\s+/);
  const q = names.reduce((acc, n) => acc.replace(new RegExp(`\\b${n.replace(/[^a-z]/g, "")}('s)?\\b`, "g"), "the patient"), raw.trim().toLowerCase());
  const first = s.patient.name.split(" ")[0];
  const unread = unanalyzedDocs(s);
  // Every part of the question, in the order it was asked ("why does she need X and what's stopping her").
  const ids = INTENTS.map((i) => ({ id: i.id, at: q.search(i.re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).map((x) => x.id);
  if (ids.includes("why") && ids.includes("status")) ids.splice(ids.indexOf("status"), 1);
  const unreadLines = unreadHits(s, q, ids.length === 0);
  const note: AnswerLine[] = unreadLines.length ? [{ text: "Not analyzed yet", section: true }, ...unreadLines] : unread.length ? [{ text: `${unread.length} record${unread.length > 1 ? "s" : ""} in this case ${unread.length > 1 ? "have" : "has"} not been analyzed yet (live AI is off), so this answer may be incomplete.`, tone: "violet" }] : [];

  if (ids.length) {
    const parts = ids.slice(0, 3).map((id) => ({ ...part(id, s, q, first), title: TITLE[id] }));
    if (parts.length === 1) return { ...parts[0], lines: [...parts[0].lines, ...note] };
    return {
      headline: parts.map((p) => p.headline.replace(/:$/, ".")).join(" "),
      lines: [...parts.flatMap((p) => [{ text: p.title ?? p.basis, section: true } as AnswerLine, ...p.lines]), ...note],
      basis: parts.map((p) => p.basis.toLowerCase()).join("; "),
      found: parts.some((p) => p.found),
    };
  }
  const hits = search(s, q);
  const readHits = hits.filter((h) => !unread.some((d) => d.id === h.cite?.documentId));
  if (readHits.length) return { headline: `Here is where ${first}'s record mentions it:`, lines: [...readHits, ...note], basis: "Text search across every record (closest passages first)", found: true };
  if (unreadLines.length)
    return { headline: `That appears only in a record CareThread has not analyzed yet, so it is not tracked as a follow-up.`, lines: unreadLines, basis: "Text search, including records waiting for analysis", found: true };
  return { headline: `I couldn't find that in ${first}'s records.`, lines: note, basis: `Searched all ${s.documents.length} records; nothing matched, so I'm not guessing`, found: false };
}

/** A visit conversation CareThread has not read yet: what the live rules catch in it, each quoting the line. */
function visitCatches(d: CaseState["documents"][number]): AnswerLine[] {
  const out: AnswerLine[] = [];
  const re = /^\[(\d{1,2}:\d{2})\][^:\n]*:\s*(.+)$/gm;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(d.text))) {
    n++;
    const said = m[2].trim();
    const start = m.index + m[0].indexOf(said);
    for (const c of catchLine(said, n, m[1])) {
      out.push({ text: `${c.what}${c.when ? `, ${c.when}` : ", timing not said"} (said at ${m[1]}; caught by rules, not yet a tracked follow-up)`, cite: { documentId: d.id, start, end: start + said.length, quote: said }, tone: "violet" });
    }
  }
  return out;
}

/** The same words caught in several recordings show once. */
function dedupe(lines: AnswerLine[], seen = new Set<string>()): AnswerLine[] {
  const key = (l: AnswerLine) => `${l.text.replace(/\(said at [^;]+;/, "(")}|${l.cite?.quote ?? ""}`;
  for (let i = lines.length - 1; i >= 0; i--) if (seen.has(key(lines[i])) || lines.slice(0, i).some((x) => key(x) === key(lines[i]))) lines.splice(i, 1);
  for (const l of lines) seen.add(key(l));
  return lines;
}
