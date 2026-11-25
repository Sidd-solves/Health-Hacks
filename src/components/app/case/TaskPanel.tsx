"use client";
import { useState, type CSSProperties } from "react";
import { AlertOctagon, Ban, BadgeCheck, CheckCheck, ChevronDown, CircleDashed, Clock3, HelpCircle, Pencil, Send, ShieldCheck, Undo2, UserCheck, X, Scale } from "lucide-react";
import type { ProposedAction, Task } from "@/shared/types";
import { apiPost, useAction, useSession } from "@/ui/api";
import { BARRIER, DUE, EVIDENCE, OUTCOME, PROVENANCE, TASK_KIND, TONE_VAR, fmtDate, relDays } from "@/ui/labels";
import { dueWindow, timingWords } from "@/ui/timing";
import { Avatar, Chip } from "../ui";
import { Cite, useCase } from "./context";

export function TaskList({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const { state } = useCase();
  const order = (t: Task) => (["verified", "declined", "replaced", "deferred"].includes(t.outcome) ? 1 : 0);
  const tasks = [...state.tasks].sort((a, b) => order(a) - order(b));
  if (!tasks.length)
    return (
      <div className="panel rise grid place-items-center gap-2 px-6 py-10 text-center">
        <BadgeCheck className="text-emerald" size={26} />
        <div className="text-[14px] font-semibold">Nothing unfinished</div>
        <div className="max-w-xs text-[12px] text-ink-3">Every recommendation in these records was completed or needs no follow-up. CareThread raises no alert.</div>
      </div>
    );
  return (
    <div className="flex flex-col gap-2.5">
      {state.conflicts.filter((c) => c.status !== "resolved").map((c) => (
        <ConflictCard key={c.id} id={c.id} />
      ))}
      {tasks.map((t, i) => (
        <TaskCard key={t.id} task={t} open={selected === t.id || (selected === null && i === 0)} onToggle={() => onSelect(t.id)} i={i} />
      ))}
    </div>
  );
}

function ConflictCard({ id }: { id: string }) {
  const { state, patientId, readOnly } = useCase();
  const { run, busy } = useAction();
  const c = state.conflicts.find((x) => x.id === id)!;
  return (
    <div className="panel rise p-3" style={{ borderColor: "color-mix(in oklab, var(--rose) 35%, transparent)" }}>
      <div className="mb-2 flex items-center gap-2">
        <Scale size={14} className="text-rose" />
        <span className="text-[12.5px] font-semibold">Records disagree</span>
        <Chip tone="rose">Unresolved</Chip>
      </div>
      <div className="mb-2 text-[12.5px]">{c.description}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[c.sideA, c.sideB].map((s, i) => (
          <div key={i} className="rounded-lg border border-white/6 bg-white/[.02] p-2">
            <div className="mb-1 text-[10.5px] text-ink-3">
              {state.documents.find((d) => d.id === s.documentId)?.title} · {fmtDate(s.date)}
            </div>
            <Cite c={s.citation} tone="rose" />
          </div>
        ))}
      </div>
      {!readOnly && (
        <button className="btn mt-2" disabled={!!busy} onClick={() => run("res", (a) => apiPost(`/api/conflicts/${id}`, a, { status: "evidence_requested", note: "Asked the clinic which record is correct.", patientId }), "Marked: evidence requested")}>
          <HelpCircle size={12} /> Ask which record is right
        </button>
      )}
    </div>
  );
}

function DueBar({ task, now }: { task: Task; now: string }) {
  const w = dueWindow(task.due.timing);
  const due = DUE[task.due.state];
  if (!w)
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed px-2.5 py-2 text-[12px]" style={{ borderColor: `color-mix(in oklab, ${TONE_VAR.violet} 40%, transparent)` }}>
        <HelpCircle size={13} className="text-violet" />
        <span className="text-ink-2">{timingWords(task.due.timing)}. A clinician needs to set it; CareThread will not invent a deadline.</span>
      </div>
    );
  const pad = Math.max(30, relDays(w.start, w.end) * 0.35);
  const lo = Math.min(Date.parse(w.start) - pad * 864e5, Date.parse(now) - 20 * 864e5);
  const hi = Math.max(Date.parse(w.end) + pad * 864e5, Date.parse(now) + 20 * 864e5);
  const pct = (iso: string) => ((Date.parse(iso.slice(0, 10)) - lo) / (hi - lo)) * 100;
  const closed = task.due.state === "none";
  return (
    <div>
      <div className="relative mt-5 mb-5 h-2 rounded-full bg-white/6">
        <div
          className="absolute top-0 h-2 origin-left rounded-full"
          style={{ left: `${pct(w.start)}%`, width: `${Math.max(1.2, pct(w.end) - pct(w.start))}%`, background: closed ? "var(--emerald)" : TONE_VAR[due.tone === "rose" ? "amber" : due.tone], boxShadow: `0 0 12px ${closed ? "var(--emerald)" : TONE_VAR[due.tone]}`, animation: "grow .9s cubic-bezier(.16,1,.3,1) both" }}
        />
        {task.due.state === "overdue" && (
          <div className="absolute top-0 h-2 rounded-r-full" style={{ left: `${pct(w.end)}%`, width: `${Math.max(0, pct(now) - pct(w.end))}%`, background: "repeating-linear-gradient(45deg, color-mix(in oklab, var(--rose) 70%, transparent) 0 4px, transparent 4px 8px)" }} />
        )}
        <span className="absolute -top-4 text-[10px] text-ink-3" style={{ left: `${pct(w.start)}%`, transform: "translateX(-50%)" }}>
          {fmtDate(w.start, false)}
        </span>
        {w.end !== w.start && (
          <span className="absolute -top-4 text-[10px] text-ink-3" style={{ left: `${pct(w.end)}%`, transform: "translateX(-50%)" }}>
            {fmtDate(w.end, false)}
          </span>
        )}
        <span className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2" style={{ left: `${pct(now)}%` }}>
          <span className="pulse-dot absolute inset-0 m-auto" style={{ "--c": "var(--ink)" } as CSSProperties} />
        </span>
        <span className="absolute top-3.5 text-[10px] font-semibold text-ink" style={{ left: `${pct(now)}%`, transform: "translateX(-50%)" }}>
          today
        </span>
      </div>
      <style>{`@keyframes grow{from{transform:scaleX(0)}}`}</style>
    </div>
  );
}

function TaskCard({ task, open, onToggle, i }: { task: Task; open: boolean; onToggle: () => void; i: number }) {
  const { state, readOnly } = useCase();
  const o = OUTCOME[task.outcome];
  const due = DUE[task.due.state];
  const closed = ["verified", "declined", "replaced", "deferred"].includes(task.outcome);
  const stripe = closed ? TONE_VAR.emerald : TONE_VAR[due.tone];
  const barriers = state.barriers.filter((b) => b.taskId === task.id);
  const actions = state.actions.filter((a) => a.taskId === task.id);
  const questions = state.questions.filter((q) => q.about.includes(task.id) && !q.answer);
  return (
    <div className={`panel rise relative overflow-hidden ${open ? "panel-hi" : "lift"}`} style={{ "--i": i } as CSSProperties} id={`task-${task.id}`}>
      <span className="absolute top-0 bottom-0 left-0 w-[3px]" style={{ background: stripe, boxShadow: `0 0 12px ${stripe}` }} />
      <button className="flex w-full items-start gap-2.5 p-3 pl-4 text-left" onClick={onToggle}>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">{TASK_KIND[task.kind]}</span>
            <Chip tone={o.tone} pulse={task.outcome === "evidence_found"}>
              {o.label}
            </Chip>
            {!closed && (
              <Chip tone={due.tone}>
                {task.due.state === "overdue" ? <AlertOctagon size={10} /> : <Clock3 size={10} />}
                {due.label}
              </Chip>
            )}
            {barriers.filter((b) => b.status !== "addressed").map((b) => (
              <Chip key={b.id} tone="orange">
                <Ban size={10} /> {BARRIER[b.kind]}
              </Chip>
            ))}
          </div>
          <div className="text-[14px] leading-snug font-semibold">{task.title}</div>
        </div>
        <ChevronDown size={15} className={`mt-1 shrink-0 text-ink-3 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>
      <div className="grid transition-all duration-500" style={{ gridTemplateRows: open ? "1fr" : "0fr", transitionTimingFunction: "cubic-bezier(.16,1,.3,1)" }}>
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-3 px-4 pb-4">
            <DueBar task={task} now={state.asOf} />
            <div className="text-[12px] leading-relaxed text-ink-2">{task.due.why}</div>

            <Owner task={task} />

            {task.evidence.length > 0 && (
              <Section title="Evidence checked" icon={<ShieldCheck size={12} />} tone="teal">
                {task.evidence.map((e, k) => (
                  <div key={k} className="rise rounded-lg border border-white/6 bg-white/[.02] p-2.5" style={{ "--i": k } as CSSProperties}>
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <Chip tone={EVIDENCE[e.supports].tone}>
                        {e.supports === "against" ? <X size={10} /> : <CheckCheck size={10} />}
                        {EVIDENCE[e.supports].label}
                      </Chip>
                      <Chip tone={PROVENANCE[e.provenance].tone} dot={false}>
                        {PROVENANCE[e.provenance].label}
                      </Chip>
                      <span className="text-[10.5px] text-ink-3">{state.documents.find((d) => d.id === e.documentId)?.title}</span>
                    </div>
                    <div className="mb-1.5 text-[12px] leading-snug">{e.explanation}</div>
                    <div className="flex flex-col gap-1">
                      {e.citations.slice(0, 2).map((c, j) => (
                        <Cite key={j} c={c} tone={EVIDENCE[e.supports].tone} />
                      ))}
                    </div>
                  </div>
                ))}
              </Section>
            )}

            {barriers.length > 0 && (
              <Section title="Barriers" icon={<Ban size={12} />} tone="orange">
                {barriers.map((b) => (
                  <div key={b.id} className="rounded-lg border border-white/6 bg-white/[.02] p-2.5">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <Chip tone="orange">{BARRIER[b.kind]}</Chip>
                      <Chip tone={PROVENANCE[b.provenance].tone} dot={false}>
                        {PROVENANCE[b.provenance].label}
                      </Chip>
                      <span className="text-[10.5px] text-ink-3">{b.status}</span>
                    </div>
                    {b.nextAction && <div className="mb-1 text-[12px]">Next: {b.nextAction}</div>}
                    {b.citations.slice(0, 1).map((c, j) => (
                      <Cite key={j} c={c} tone="pink" />
                    ))}
                    <div className="mt-1 text-[10.5px] text-ink-3">Solving a barrier never completes the follow-up itself.</div>
                  </div>
                ))}
              </Section>
            )}

            {actions.length > 0 && (
              <Section title="Proposed next steps" icon={<Send size={12} />} tone="sky">
                {actions.map((a) => (
                  <ActionCard key={a.id} a={a} />
                ))}
              </Section>
            )}

            {questions.map((q) => (
              <QuestionBox key={q.id} id={q.id} />
            ))}

            {task.decision && (
              <div className="rounded-lg border border-white/6 bg-white/[.02] p-2.5 text-[12px]">
                <span className="font-semibold">Decision: </span>
                {task.decision.note}
                <span className="text-ink-3"> · {fmtDate(task.decision.at)}</span>
                {task.decision.citations.slice(0, 1).map((c, j) => (
                  <div key={j} className="mt-1">
                    <Cite c={c} tone="violet" />
                  </div>
                ))}
              </div>
            )}

            {!readOnly && <Decisions task={task} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, icon, tone, children }: { title: string; icon: React.ReactNode; tone: "teal" | "orange" | "sky"; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wide uppercase" style={{ color: TONE_VAR[tone] }}>
        {icon}
        {title}
      </div>
      <div className="flex flex-col gap-1.5">{children}</div>
    </div>
  );
}

function Owner({ task }: { task: Task }) {
  const { patientId, readOnly } = useCase();
  const { actor } = useSession();
  const { run, busy } = useAction();
  const me = actor.kind === "user" ? actor : null;
  const o = task.owner;
  const label = { none: "No owner", suggested: "Suggested, not confirmed", assigned: "Assigned", acknowledged: "Owner confirmed", waiting_on_other_team: "Waiting on another team" }[o.state];
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-white/6 bg-white/[.02] px-2.5 py-2">
      {o.name ? <Avatar id={o.userId ?? o.name} name={o.name} size={24} /> : <CircleDashed size={22} className="text-violet" />}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium">{o.name ?? "Nobody yet"}</div>
        <div className="text-[10.5px]" style={{ color: o.state === "acknowledged" ? "var(--emerald)" : "var(--violet)" }}>
          {label}
          {o.team ? ` · ${o.team}` : ""}
          {o.suggestedBy?.kind === "ai" ? " · suggested by AI" : ""}
        </div>
      </div>
      {!readOnly && me && o.state !== "acknowledged" && (
        <button
          className="btn"
          disabled={!!busy}
          onClick={() =>
            run(
              "own",
              async (a) => {
                if (o.userId !== me.userId || o.state === "suggested" || o.state === "none") await apiPost(`/api/tasks/${task.id}/owner`, a, { op: "assign", to: me.userId, patientId });
                return apiPost(`/api/tasks/${task.id}/owner`, a, { op: "acknowledge", patientId });
              },
              `${me.name} now owns this follow-up`,
            )
          }
        >
          <UserCheck size={12} /> I’ll own it
        </button>
      )}
    </div>
  );
}

const ACTION_STEPS: ProposedAction["state"][] = ["proposed", "approved", "sent", "delivered", "acknowledged"];

function ActionCard({ a }: { a: ProposedAction }) {
  const { patientId, readOnly } = useCase();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(a.draft ?? a.what);
  const step = Math.max(0, ACTION_STEPS.indexOf(a.state === "edited" ? "proposed" : a.state));
  const live = a.state === "proposed" || a.state === "edited";
  return (
    <div className="rounded-lg border p-2.5" style={{ borderColor: "color-mix(in oklab, var(--sky) 25%, transparent)", background: "color-mix(in oklab, var(--sky) 5%, transparent)" }}>
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-[12.5px] font-semibold">{a.what}</span>
      </div>
      <div className="mb-1.5 text-[11.5px] text-ink-2">{a.why}</div>
      {a.citations.slice(0, 1).map((c, j) => (
        <Cite key={j} c={c} tone="pink" />
      ))}
      <div className="mt-2 mb-2 flex items-center gap-1">
        {["Draft", "Approved", "Sent", "Delivered", "Read"].map((s, k) => (
          <div key={s} className="flex flex-1 flex-col gap-1">
            <div className="h-1 rounded-full transition-all duration-700" style={{ background: k <= step && !["rejected", "deferred"].includes(a.state) ? "var(--sky)" : "rgba(160,180,255,.12)", boxShadow: k <= step ? "0 0 8px var(--sky)" : undefined, transitionDelay: `${k * 120}ms` }} />
            <span className={`text-[9.5px] ${k <= step ? "text-ink-2" : "text-ink-3"}`}>{s}</span>
          </div>
        ))}
      </div>
      {a.delivery && (
        <div className="mb-2 text-[11px] text-ink-3">
          {a.delivery.simulated ? "Simulated send" : "Sent"} via {a.delivery.system} · {fmtDate(a.delivery.at)}. Nothing real was sent.
        </div>
      )}
      {["rejected", "deferred"].includes(a.state) && <div className="mb-2 text-[11px] text-ink-3">{a.state === "rejected" ? "Rejected" : "Deferred"}.</div>}
      {editing && (
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} className="mb-2 w-full rounded-lg border border-white/10 bg-black/30 p-2 text-[12px] outline-none focus:border-sky/50" />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto text-[11px] text-ink-3">For {a.performer}</span>
        {!readOnly && live && (
          <>
            {editing ? (
              <button className="btn" disabled={!!busy} onClick={() => run("edit", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "edit", draft, patientId }), "Draft saved").then(() => setEditing(false))}>
                Save draft
              </button>
            ) : (
              <button className="btn" onClick={() => setEditing(true)}>
                <Pencil size={12} /> Edit
              </button>
            )}
            <button className="btn" disabled={!!busy} onClick={() => run("rej", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "reject", note: "Not needed", patientId }), "Rejected")}>
              <X size={12} /> Reject
            </button>
            <button className="btn btn-brand" disabled={!!busy} onClick={() => run("ok", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "approve", patientId }), "Approved. Simulated send only; nothing left the demo.")}>
              <Send size={12} /> Approve & send
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function QuestionBox({ id }: { id: string }) {
  const { state, patientId, readOnly } = useCase();
  const { run, busy } = useAction();
  const [v, setV] = useState("");
  const q = state.questions.find((x) => x.id === id)!;
  return (
    <div className="rounded-lg border p-2.5" style={{ borderColor: "color-mix(in oklab, var(--violet) 35%, transparent)", background: "color-mix(in oklab, var(--violet) 6%, transparent)" }}>
      <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
        <HelpCircle size={13} className="text-violet" /> {q.question}
      </div>
      <div className="mb-2 text-[11px] text-ink-3">Would resolve: {q.wouldResolve}</div>
      {!readOnly && (
        <div className="flex gap-1.5">
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Your answer" className="h-7 flex-1 rounded-lg border border-white/10 bg-black/30 px-2 text-[12px] outline-none focus:border-violet/50" />
          <button className="btn" disabled={!v.trim() || !!busy} onClick={() => run("ans", (a) => apiPost(`/api/questions/${id}`, a, { answer: v, patientId }), "Answer recorded").then(() => setV(""))}>
            Answer
          </button>
        </div>
      )}
    </div>
  );
}

function Decisions({ task }: { task: Task }) {
  const { patientId } = useCase();
  const { run, busy } = useAction();
  const [mode, setMode] = useState<null | "declined" | "undeterminable">(null);
  const [note, setNote] = useState("");
  const closed = ["verified", "declined", "replaced", "deferred", "undeterminable"].includes(task.outcome);
  const review = (outcome: string, n?: string, okText?: string) => run(outcome, (a) => apiPost(`/api/tasks/${task.id}/review`, a, { outcome, note: n, patientId }), okText);
  return (
    <div className="border-t border-white/6 pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {task.outcome === "evidence_found" && (
          <button className="btn btn-brand" disabled={!!busy} onClick={() => review("verified", "Reviewed the cited completion evidence", "Verified complete, with the evidence attached")}>
            <BadgeCheck size={13} /> Verify complete
          </button>
        )}
        {!closed && (
          <>
            <button className="btn" onClick={() => setMode(mode === "declined" ? null : "declined")}>
              Patient declined
            </button>
            <button className="btn" onClick={() => setMode(mode === "undeterminable" ? null : "undeterminable")}>
              Can’t tell
            </button>
          </>
        )}
        {closed && (
          <button className="btn" disabled={!!busy} onClick={() => review("open", "Reopened for another look", "Reopened")}>
            <Undo2 size={12} /> Reopen
          </button>
        )}
        <span className="ml-auto text-[10.5px] text-ink-3">Only a clinician can close clinical follow-up.</span>
      </div>
      {mode && (
        <div className="fade mt-2 flex gap-1.5">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required): what was decided and where it's documented" className="h-7 flex-1 rounded-lg border border-white/10 bg-black/30 px-2 text-[12px] outline-none focus:border-sky/50" />
          <button
            className="btn"
            disabled={!note.trim() || !!busy}
            onClick={() =>
              review(mode, note, "Decision recorded").then(() => {
                setMode(null);
                setNote("");
              })
            }
          >
            Record
          </button>
        </div>
      )}
    </div>
  );
}

