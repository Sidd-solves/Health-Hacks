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
const TITLE: Record<string, string> = { why: "Why it was needed, and where it stands", barrier: "What is in the way", status: "Open follow-ups", next: "Next steps", owner: "Owners", results: "Results", said: "What the patient said", conflict: "Disagreements", summary: "Summary" };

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
  { id: "why", re: /\bwhy\b.*\b(need|still|open|have to|must|get|another|again)|\b(reason|purpose) for\b/ },
  { id: "status", re: /overdue|late|behind|still open|status|what.?s open|outstanding|unfinished/ },
  { id: "next", re: /\bnext\b|should (i|we)|to do\b|action|plan\b/ },
  { id: "owner", re: /\bwho\b(?! is)|owner|\bown\b|responsib|assigned/ },
  { id: "barrier", re: /block|barrier|ride|transport|insurance|cost|afford|language|can.?t|stuck|stopping|prevent|in the way|keeping (her|him|them)/ },
  { id: "results", re: /result|\blab|missing|pending|waiting|received/ },
  { id: "said", re: /patient (said|told|report)|told us|\bsaid\b|reported|\bcall/ },
  { id: "conflict", re: /conflict|disagree|contradict|mismatch/ },
  { id: "summary", re: /summar|overview|history|tell me about|who is|background|concern/ },
];

function part(id: string, s: CaseState, q: string, first: string): Part {
  const tasks = scopeTasks(s, q);
  switch (id) {
    case "why":
      return why(s, q, first);
    case "barrier":
      return barriers(s, q);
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
  return named.map<AnswerLine>((d) => {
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
