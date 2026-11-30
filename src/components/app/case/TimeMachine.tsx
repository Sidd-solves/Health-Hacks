"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Inbox, Rewind, Sparkles } from "lucide-react";
import type { CaseState, Task } from "@/shared/types";
import { fmtDate, relDays } from "@/ui/labels";
import { dueWindow } from "@/ui/timing";
import { isClosed } from "@/ui/data";
import { useCase } from "./context";

interface Mark {
  at: string;
  label: string;
  tone: string;
}

function marksFor(s: CaseState, t: Task) {
  const f = t.recommendationOf ? s.findings.find((x) => x.id === t.recommendationOf) : undefined;
  const docId = f?.recommendation?.citations[0]?.documentId ?? f?.citations[0]?.documentId;
  const doc = s.documents.find((d) => d.id === docId);
  const reportAt = (doc?.occurredAt ?? doc?.receivedAt)?.slice(0, 10);
  const w = dueWindow(t.due.timing);
  const marks: Mark[] = [];
  const spoken = doc?.type === "visit_note" || doc?.type === "consult_note";
  if (reportAt) marks.push({ at: reportAt, label: spoken ? "The visit note plans it. CareThread flags it the same day." : "The report recommends it. CareThread flags it the same day.", tone: "#2563eb" });
  if (w) {
    marks.push({ at: w.start, label: "Window opens. The follow-up is due.", tone: "#d97706" });
    marks.push({ at: w.end, label: "Window closes.", tone: "#9a4a05" });
  }
  for (const e of t.evidence) {
    const d = s.documents.find((x) => x.id === e.documentId);
    const at = (d?.occurredAt ?? d?.receivedAt)?.slice(0, 10);
    if (at) marks.push({ at, label: e.supports === "against" ? `${d?.title}: looks like follow-up, but isn't. CareThread keeps it open.` : `${d?.title}: completion evidence. A clinician confirms it.`, tone: e.supports === "against" ? "#be123c" : "#059669" });
  }
  for (const b of s.barriers.filter((x) => x.taskId === t.id)) {
    const d = s.documents.find((x) => x.id === b.citations[0]?.documentId);
    const at = (d?.occurredAt ?? d?.receivedAt)?.slice(0, 10);
    if (at) marks.push({ at, label: `Barrier reported: ${b.kind.replace(/_/g, " ")}. CareThread routes it to the coordinator.`, tone: "#d97706" });
  }
  return { reportAt, spoken, window: w, marks: marks.sort((a, b) => a.at.localeCompare(b.at)) };
}

/**
 * Time machine: drag through the case and compare, on each day, what CareThread would have shown
 * with what a standard inbox shows (the report, filed, and nothing else).
 */
export function TimeMachine() {
  const { state } = useCase();
  const today = state.asOf.slice(0, 10);
  const tasks = state.tasks.filter((t) => t.kind === "follow_up_recommendation" && dueWindow(t.due.timing));
  const [tid, setTid] = useState(tasks.find((t) => !isClosed(t.outcome) && t.due.state === "overdue")?.id ?? tasks.find((t) => !isClosed(t.outcome))?.id ?? tasks[0]?.id);
  const selected = useSearchParams().get("task");
  const task = tasks.find((t) => t.id === selected) ?? tasks.find((t) => t.id === tid);
  const info = task ? marksFor(state, task) : null;
  const start = info?.reportAt ? addDays(info.reportAt, -14) : today;
  // run to today, or to the end of the window if that is still ahead
  const end = info?.window && info.window.end > today ? addDays(info.window.end, 14) : today;
  const span = Math.max(1, relDays(start, end));
  const [k, setK] = useState<number | null>(null);
  if (!task || !info?.reportAt || !info.window) return null;
  const kk = k ?? relDays(start, today) / span;
  const at = addDays(start, Math.round(span * kk));
  const known = at >= info.reportAt;
  const closedAt = info.marks.find((m) => m.tone === "#059669")?.at;
  const done = closedAt && at >= closedAt;
  const late = relDays(info.window.end, at);
  // Evidence arriving is not the same as a clinician verifying it: the two read differently on every date.
  const verifiedAt = task.outcome === "verified" ? (task.decision?.at ?? today).slice(0, 10) : null;
  const verified = Boolean(done && verifiedAt && at >= verifiedAt);
  const status = !known ? "Not written yet" : verified ? "Verified complete" : done ? "Evidence found, review pending" : at < info.window.start ? "Recommended, not due yet" : late <= 0 ? "Due now" : `Overdue by ${late} days`;
  const statusTone = !known ? "text-ink-3" : verified ? "text-emerald" : done ? "text-amber" : late > 0 && at >= info.window.start ? "text-rose" : "text-[var(--accent)]";
  const lastMark = [...info.marks].reverse().find((m) => m.at <= at);
  const missedDays = !closedAt ? relDays(info.window.end, today) : 0;

  return (
    <section className="card overflow-hidden" data-tour="timemachine">
      <div className="card-head">
        <Rewind size={13} className="text-ink-3" /> Time machine
        <span className="font-normal text-ink-3">drag through time: what CareThread shows vs. a normal inbox</span>
        {tasks.length > 1 && (
          <select value={tid} onChange={(e) => setTid(e.target.value)} aria-label="Follow-up to replay" className="field ml-auto h-7 w-auto max-w-[260px] text-[12px]">
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title.slice(0, 60)}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="p-4">
        <div className="relative mb-2 h-10 overflow-x-clip">
          <div className="absolute top-4 right-0 left-0 h-1.5 rounded-full bg-[var(--surface-3)]" />
          {(() => {
            const l = (relDays(start, info.window.start) / span) * 100;
            const r = (relDays(start, info.window.end) / span) * 100;
            return <div className="absolute top-4 h-1.5 rounded-full bg-amber-200" style={{ left: `${Math.max(0, l)}%`, width: `${Math.max(0, Math.min(100, r) - Math.max(0, l))}%` }} title="Follow-up window" />;
          })()}
          {end !== today && <span title={`Today · ${fmtDate(today)}`} className="absolute top-1 h-6 w-px bg-ink-3" style={{ left: `${(relDays(start, today) / span) * 100}%` }} />}
          {info.marks.map((m) => (
            <span key={m.at + m.label} title={`${fmtDate(m.at)} · ${m.label}`} className="absolute top-2.5 h-4 w-1.5 -translate-x-1/2 rounded-full" style={{ left: `${Math.min(100, (relDays(start, m.at) / span) * 100)}%`, background: m.tone }} />
          ))}
          <input type="range" min={0} max={1000} value={Math.round(kk * 1000)} onChange={(e) => setK(Number(e.target.value) / 1000)} aria-label="Date to view" className="tm-range absolute inset-x-0 top-1.5 w-full" />
        </div>
        <div className="mb-3 flex justify-between text-[11px] text-ink-4">
          <span>{fmtDate(start)}</span>
          <span className="font-semibold text-ink">{fmtDate(at)}</span>
          <span>{end === today ? `Today · ${fmtDate(today)}` : fmtDate(end)}</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent)]">
              <Sparkles size={13} /> With CareThread
            </div>
            <div className={`text-[17px] font-semibold ${statusTone}`}>{status}</div>
            <div className="mt-1 text-[12.5px] text-ink-2">{known ? (lastMark?.label ?? "") : "The report hasn't been written yet."}</div>
            {known && !done && <div className="mt-2 text-[12px] text-ink-3">On the worklist with an owner, the exact sentence, and a next step.</div>}
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-3">
            <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-ink-3">
              <Inbox size={13} /> Standard inbox
            </div>
            <div className="text-[17px] font-semibold text-ink-2">{!known ? "Nothing yet" : at > today ? "Still filed, still nobody" : info.spoken ? "Note filed" : "Report filed"}</div>
            <div className="mt-1 text-[12.5px] text-ink-3">{known ? (info.spoken ? "No reminder. No owner. The plan is one line in a visit note." : "No reminder. No owner. The recommendation is one sentence in paragraph three.") : "—"}</div>
          </div>
        </div>
        {!closedAt && missedDays > 0 && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
            CareThread would have flagged this on <b>{fmtDate(info.reportAt)}</b>. Without it, the window closed <b>{missedDays} days ago</b> and nobody has been reminded.
          </div>
        )}
        {!closedAt && missedDays <= 0 && (
          <div className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-[13px] text-ink-2">
            Flagged on <b>{fmtDate(info.reportAt)}</b>, {relDays(info.reportAt, today)} days ago. The window closes {fmtDate(info.window.end)}; CareThread escalates if nothing happens by then.
          </div>
        )}
      </div>
    </section>
  );
}

function addDays(iso: string, d: number) {
  const x = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
}
