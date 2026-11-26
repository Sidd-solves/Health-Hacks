/**
 * Case assistant: answers a question about ONE patient from the engine's CaseState.
 * Deterministic and offline (no model): it picks the matching part of the case graph, or searches
 * the record text, and every line it returns carries the exact source passage. When nothing in the
 * record answers the question it says so instead of guessing.
 */
import type { CaseState, Citation, Task } from "@/shared/types";
import { BARRIER, fmtDate, plainWhy } from "./labels";

export interface AnswerLine {
  text: string;
  cite?: Citation;
  tone?: "rose" | "amber" | "emerald" | "sky" | "violet" | "slate";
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

/** Tasks the question names ("the MRI", "colonoscopy"), or all open ones. */
function scopeTasks(s: CaseState, q: string): Task[] {
  const open = s.tasks.filter((t) => !CLOSED.has(t.outcome));
  const w = words(q);
  const named = open.filter((t) => w.some((x) => x.length > 2 && t.title.toLowerCase().includes(x)));
  return named.length ? named : open;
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

export function answer(s: CaseState, raw: string): Answer {
  const q = raw.trim().toLowerCase();
  const first = s.patient.name.split(" ")[0];
  const tasks = scopeTasks(s, q);

  if (/overdue|late|behind|why .*open|still open|status|what.?s open|outstanding|unfinished/.test(q)) {
    const lines = tasks.map<AnswerLine>((t) => ({ text: `${t.title}: ${t.due.state === "overdue" ? "overdue" : t.due.state.replace(/_/g, " ")}. ${plainWhy(t.due.why)}`, cite: originCite(s, t), tone: t.due.state === "overdue" ? "rose" : "amber" }));
    const overdue = tasks.filter((t) => t.due.state === "overdue").length;
    return { headline: lines.length ? `${first} has ${lines.length} open follow-up${lines.length > 1 ? "s" : ""}${overdue ? `, ${overdue} overdue` : ""}.` : `${first} has no open follow-ups.`, lines, basis: "Open follow-ups and their documented timing", found: true };
  }
  if (/next|should (i|we)|to do|action|plan/.test(q)) {
    const lines = tasks.map<AnswerLine>((t) => {
      const b = s.barriers.find((x) => x.taskId === t.id && x.status !== "addressed");
      const step = b ? (b.nextAction ?? `Remove the barrier first (${BARRIER[b.kind].toLowerCase()})`) : t.owner.state === "none" ? "Name an owner" : t.outcome === "evidence_found" || t.outcome === "awaiting_review" ? "Verify the evidence and close it" : t.due.state === "needs_clarification" ? "A clinician needs to set the timing" : "Schedule it with the patient";
      return { text: `${t.title} → ${step}.`, cite: b?.citations[0] ?? originCite(s, t), tone: b ? "amber" : "sky" };
    });
    return { headline: lines.length ? "Suggested next steps, most urgent first:" : `Nothing is open for ${first}. Every follow-up is closed with evidence or a documented decision.`, lines, basis: "Open follow-ups, owners and barriers (a suggestion, not a decision)", found: true };
  }
  if (/who|owner|own|responsib|assigned/.test(q)) {
    const lines = tasks.map<AnswerLine>((t) => ({ text: `${t.title}: ${ownerText(t)}.`, cite: originCite(s, t), tone: t.owner.state === "none" ? "rose" : "slate" }));
    return { headline: "Who owns each open follow-up:", lines, basis: "Ownership on each follow-up", found: lines.length > 0 };
  }
  if (/block|barrier|ride|transport|insurance|cost|afford|language|can.?t|stuck/.test(q)) {
    const bs = s.barriers.filter((b) => b.status !== "addressed");
    const lines = bs.map<AnswerLine>((b) => {
      const t = s.tasks.find((x) => x.id === b.taskId);
      return { text: `${BARRIER[b.kind]} on “${t?.title ?? "a follow-up"}”${b.provenance === "patient_reported" ? " (the patient told us)" : ""}${b.nextAction ? `. Next: ${b.nextAction}` : ""}.`, cite: b.citations[0], tone: "amber" };
    });
    return { headline: lines.length ? `${lines.length} open barrier${lines.length > 1 ? "s" : ""}:` : "No open barriers are recorded.", lines, basis: "Recorded barriers", found: true };
  }
  if (/result|lab|missing|pending|waiting|scan|imaging|received/.test(q)) {
    const lines = s.orders
      .filter((o) => o.state !== "canceled" && o.state !== "replaced")
      .map<AnswerLine>((o) => {
        const r = s.results.find((x) => x.orderId === o.id);
        return { text: r ? `${o.label}: result received${r.reviewedBy ? " and reviewed" : ", not reviewed yet"}.` : `${o.label}: ordered${o.orderedAt ? ` ${fmtDate(o.orderedAt)}` : ""}, no result in the record.`, cite: r?.summaryCitations[0] ?? o.citations[0], tone: r ? (r.reviewedBy ? "emerald" : "amber") : "rose" };
      });
    return { headline: lines.length ? "Orders and whether their results came back:" : "No orders in the record.", lines, basis: "Orders matched to results", found: lines.length > 0 };
  }
  if (/patient (said|told|report)|told us|said|reported|call/.test(q)) {
    const lines: AnswerLine[] = [
      ...s.summary.filter((x) => x.provenance === "patient_reported").map<AnswerLine>((x) => ({ text: x.text, cite: x.citations[0], tone: "violet" })),
      ...s.barriers.filter((b) => b.provenance === "patient_reported").map<AnswerLine>((b) => ({ text: `Reported: ${BARRIER[b.kind].toLowerCase()}.`, cite: b.citations[0], tone: "violet" })),
    ];
    return { headline: lines.length ? `What ${first} told the care team:` : `Nothing ${first} said is in the record yet.`, lines, basis: "Statements marked patient-reported", found: lines.length > 0 };
  }
  if (/conflict|disagree|contradict|mismatch/.test(q)) {
    const lines = s.conflicts.map<AnswerLine>((c) => ({ text: `${c.description} (${c.status.replace(/_/g, " ")})`, cite: c.sideA.citation, tone: c.status === "resolved" ? "emerald" : "rose" }));
    return { headline: lines.length ? "Where the records disagree:" : "No disagreements between records were found.", lines, basis: "Conflicts between documents", found: true };
  }
  if (/summar|overview|history|tell me about|who is|background|concern/.test(q)) {
    const lines = s.summary.slice(0, 6).map<AnswerLine>((x) => ({ text: x.text, cite: x.citations[0], tone: "sky" }));
    return { headline: `${s.patient.name}, in short:`, lines, basis: "The cited case summary", found: lines.length > 0 };
  }
  const hits = search(s, q);
  return hits.length
    ? { headline: `Here is where ${first}'s record mentions it:`, lines: hits, basis: "Text search across every record (closest passages first)", found: true }
    : { headline: `I couldn't find that in ${first}'s records.`, lines: [], basis: "Nothing in the record matched, so I'm not guessing", found: false };
}
