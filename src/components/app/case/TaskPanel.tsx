"use client";
import { useState, type ReactNode } from "react";
import { ArrowRightLeft, MoreHorizontal, BadgeCheck, Ban, Braces, Clock, MessageCircle, MessageSquareText, Phone, Bot, CalendarClock, Check, ChevronDown, CircleDashed, Cog, HelpCircle, Lock, Scale, Send, ShieldCheck, Undo2, UserCheck, X } from "lucide-react";
import type { CaseState, ProposedAction, Task } from "@/shared/types";
import { apiGet, apiPost, mcpCall, useAction, useSession, STAFF } from "@/ui/api";
import { BARRIER, DUE, EVIDENCE, OUTCOME, PROVENANCE, STEP_LABEL, TASK_KIND, TONE_VAR, currentStep, fmtDate, plainExplanation, relDays, plainWhy } from "@/ui/labels";
import { spokenOnly } from "@/ui/clinical";
import { dueWindow, timingWords } from "@/ui/timing";
import { isClosed } from "@/ui/data";
import { Avatar, Chip, Dropdown, Empty } from "../ui";
import { Cite, useCase } from "./context";
import { CallPanel, ExplainPanel } from "./PatientComms";
import { BestChannel, CheckInPanel, DoneChecklist, GuidelineCard } from "./FollowUpExtras";

export function TaskList({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const { state } = useCase();
  const tasks = [...state.tasks].sort((a, b) => Number(isClosed(a.outcome)) - Number(isClosed(b.outcome)));
  if (!tasks.length) {
    // Never claim "completed" when nothing was ever opened: say exactly which empty state this is.
    const failed = state.aiRuns.filter((r) => r.status === "failed").length;
    const noneNeeded = state.findings.filter((f) => f.noFollowUpNeeded).length;
    const waiting = state.orders.filter((o) => o.state === "requested").length;
    const asOf = fmtDate(state.asOf);
    const [title, body] = failed
      ? ["Analysis incomplete", `${failed} reading step${failed === 1 ? "" : "s"} did not finish, so a follow-up could be missing. Check the AI runs tab before relying on this.`]
      : noneNeeded
        ? ["No follow-up needed", `The record says no follow-up is needed for ${noneNeeded === 1 ? "its finding" : `${noneNeeded} findings`}, so nothing was opened and nobody was alerted.`]
        : waiting
          ? ["No follow-up recommended yet", `As of ${asOf}, no record recommends a follow-up. ${waiting} order${waiting === 1 ? " is" : "s are"} still waiting for results.`]
          : ["No follow-up recommended", `As of ${asOf}, no record in this case recommends a follow-up.`];
    return (
      <div className="card">
        <Empty icon={<BadgeCheck size={24} className={failed ? "text-amber" : "text-ink-3"} />} title={title}>
          {body}
        </Empty>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      {state.conflicts.filter((c) => c.status !== "resolved").map((c) => (
        <ConflictCard key={c.id} id={c.id} />
      ))}
      {tasks.map((t, i) => (
        <TaskCard key={t.id} task={t} open={selected === t.id || (!selected && i === 0)} onToggle={() => onSelect(t.id)} />
      ))}
    </div>
  );
}

function ConflictCard({ id }: { id: string }) {
  const { state, patientId, readOnly } = useCase();
  const { run, busy } = useAction();
  const c = state.conflicts.find((x) => x.id === id)!;
  return (
    <div className="card border-l-[3px] p-3" style={{ borderLeftColor: "var(--rose)" }}>
      <div className="mb-1.5 flex items-center gap-2">
        <Scale size={14} className="text-rose" />
        <span className="text-[13px] font-semibold">Records disagree</span>
        <Chip tone="rose">{c.status === "evidence_requested" ? "Evidence requested" : "Unresolved"}</Chip>
      </div>
      <div className="mb-2 text-[12.5px] text-ink-2">{c.description}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[c.sideA, c.sideB].map((s, i) => (
          <div key={i}>
            <div className="mb-1 text-[11px] text-ink-3">
              {state.documents.find((d) => d.id === s.documentId)?.title} · {fmtDate(s.date)}
            </div>
            <Cite c={s.citation} tone="rose" />
          </div>
        ))}
      </div>
      {!readOnly && c.status === "unresolved" && (
        <button className="btn mt-2.5" disabled={!!busy} onClick={() => run("res", (a) => apiPost(`/api/conflicts/${id}`, a, { status: "evidence_requested", note: "Asked the clinic which record is correct.", patientId }), "Marked: evidence requested")}>
          <HelpCircle size={12} /> Ask which record is right
        </button>
      )}
    </div>
  );
}

export function DueBar({ task, now, doneAt }: { task: Task; now: string; doneAt?: string }) {
  const w = dueWindow(task.due.timing);
  if (!w)
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed border-blue-300 bg-blue-50/60 px-2.5 py-2 text-[12px] text-ink-2">
        <HelpCircle size={13} className="shrink-0 text-violet" />
        {timingWords(task.due.timing)}. A clinician has to set it; CareThread will not invent a deadline.
      </div>
    );
  const pad = Math.max(30, relDays(w.start, w.end) * 0.35);
  const lo = Math.min(Date.parse(w.start) - pad * 864e5, Date.parse(now) - 20 * 864e5);
  const hi = Math.max(Date.parse(w.end) + pad * 864e5, Date.parse(now) + 20 * 864e5);
  const pct = (iso: string) => ((Date.parse(iso.slice(0, 10)) - lo) / (hi - lo)) * 100;
  const closed = task.due.state === "none";
  // Done (proof arrived): no red "late" stretch to today; a marker shows when it actually happened.
  const late = task.due.state === "overdue" && !doneAt;
  return (
    <div className="pt-4 pb-4">
      <div className="relative h-1.5 rounded-full bg-[var(--surface-3)]">
        <div className="absolute top-0 h-1.5 rounded-full" style={{ left: `${pct(w.start)}%`, width: `${Math.max(1.2, pct(w.end) - pct(w.start))}%`, background: closed ? "var(--emerald)" : "var(--sky)" }} />
        {late && <div className="absolute top-0 h-1.5 rounded-r-full bg-rose-300" style={{ left: `${pct(w.end)}%`, width: `${Math.max(0, pct(now) - pct(w.end))}%` }} />}
        <span className="absolute -top-4 -translate-x-1/2 text-[11px] text-ink-3" style={{ left: `${pct(w.start)}%` }}>
          {fmtDate(w.start, false)}
        </span>
        {w.end !== w.start && (
          <span className="absolute -top-4 -translate-x-1/2 text-[11px] text-ink-3" style={{ left: `${pct(w.end)}%` }}>
            {fmtDate(w.end, false)}
          </span>
        )}
        {doneAt && (
          <>
            <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--surface)] bg-[var(--teal)]" style={{ left: `${pct(doneAt)}%` }} title={`Done ${fmtDate(doneAt)}`} />
            <span className="absolute top-2.5 -translate-x-1/2 text-[11px] font-semibold whitespace-nowrap text-[var(--teal)]" style={{ left: `${Math.min(pct(doneAt), pct(now) - 8)}%` }}>
              Done {fmtDate(doneAt, false)}
            </span>
          </>
        )}
        <span className="absolute top-1/2 h-3.5 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded bg-ink" style={{ left: `${pct(now)}%` }} />
        <span className="absolute top-2.5 -translate-x-1/2 text-[11px] font-semibold" style={{ left: `${pct(now)}%` }}>
          Today
        </span>
      </div>
    </div>
  );
}

/** Days late or left, in words. */
export function dueWords(task: Pick<Task, "due" | "outcome">, now: string): string {
  const w = dueWindow(task.due.timing);
  if (isClosed(task.outcome)) return OUTCOME[task.outcome].label;
  if (task.outcome === "evidence_found" || task.outcome === "awaiting_review") return "Proof arrived, check it";
  if (!w) return DUE[task.due.state].label;
  const late = relDays(w.end, now);
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  if (task.due.state === "overdue") return `${n(late, "day")} overdue`;
  if (task.due.state === "upcoming") return `Opens in ${n(relDays(now, w.start), "day")}`;
  if (task.due.state === "due") return late > 0 ? `${late} day${late === 1 ? "" : "s"} past target` : `${-late} day${late === -1 ? "" : "s"} left`;
  return DUE[task.due.state].label;
}

/** The closure rule the engine applies to this follow-up, in plain words (the "contract" for what counts as done). */
export function doneWhen(t: Task): string {
  const what = t.title.replace(/\s*\(.*\)\s*$/, "").replace(/^(Said in the visit, never ordered|Result not received|Consult not received|Review result|Review outside record):\s*/i, "").replace(/\s+(?:is|are)\s+(?:recommended|advised|suggested)\.?$/i, "").replace(/\s+(?:in|within)\s+\d+(?:\s*(?:-|to)\s*\d+)?\s+(?:days?|weeks?|months?|years?)\s*$/i, "");
  // Lower-case the first letter for the sentence, but never an acronym ("MRI", "CT").
  const lead = /^[A-Z][a-z]/.test(what) ? what.charAt(0).toLowerCase() + what.slice(1) : what;
  switch (t.kind) {
    case "follow_up_recommendation":
      return `a later record shows ${lead} was actually performed: same exam, same body part and side. Scheduled, canceled, or a visit for something else never counts. Then a clinician verifies it.`;
    case "missing_result":
      return `the ${/consult/i.test(t.title) ? "consult note" : "result"} for ${what} arrives and is linked to this order. A clinician then reviews it.`;
    case "result_review":
      return "a clinician marks the result reviewed. Reviewing a result never closes a follow-up by itself.";
    case "clarification":
      return `${what} is written down (an order record or the signed note names it), or a clinician documents that it is not needed.`;
    default:
      return "the documented action happens and a person confirms it. Removing a barrier never completes the follow-up itself.";
  }
}

export function TaskCard({ task, open, onToggle, flat = false }: { task: Task; open: boolean; onToggle?: () => void; flat?: boolean }) {
  const { state, readOnly } = useCase();
  const o = OUTCOME[task.outcome];
  const due = DUE[task.due.state];
  const closed = isClosed(task.outcome);
  const proven = task.outcome === "evidence_found" || task.outcome === "awaiting_review";
  const barriers = state.barriers.filter((b) => b.taskId === task.id);
  const actions = state.actions.filter((a) => a.taskId === task.id);
  const questions = state.questions.filter((q) => q.about.includes(task.id) && !q.answer);
  const stripe = closed ? "var(--emerald)" : proven ? "var(--teal)" : TONE_VAR[due.tone];
  return (
    <div className={`${flat ? "" : "card"} relative overflow-clip`} id={`task-${task.id}`}>
      {!flat && <span className="absolute top-0 bottom-0 left-0 w-[3px]" style={{ background: stripe }} />}
      <button className={`flex w-full items-start gap-2.5 text-left ${flat ? "pb-2" : "p-3 pl-4"}`} onClick={onToggle} disabled={!onToggle}>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <span className="eyebrow">{TASK_KIND[task.kind]}</span>
            <Chip tone={o.tone}>{o.label}</Chip>
            {!closed && <Chip tone={proven ? "teal" : due.tone}>{dueWords(task, state.asOf)}</Chip>}
            {!proven && barriers.filter((b) => b.status !== "addressed").map((b) => (
              <Chip key={b.id} tone="orange">
                <Ban size={10} /> {BARRIER[b.kind]}
              </Chip>
            ))}
          </div>
          <div className="text-[14px] leading-snug font-semibold">{task.title}</div>
        </div>
        {onToggle && <ChevronDown size={15} className={`mt-1 shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />}
      </button>
      {open && (
        <div className={`fade flex flex-col gap-4 ${flat ? "" : "px-4 pb-4"}`}>
          {!readOnly && <Decisions task={task} flat={flat} />}
          <div>
            <DueBar task={task} now={state.asOf} doneAt={proven ? state.documents.find((d) => d.id === task.evidence.find((e) => e.supports === "completion")?.documentId)?.occurredAt : undefined} />
            <p className="text-[12.5px] leading-relaxed text-ink-2">{plainWhy(task.due.why)}</p>
            <p className="mt-1.5 text-[12px] leading-snug text-ink-3">
              <b className="font-semibold text-ink-2">Closes when </b>
              {doneWhen(task)}
            </p>
          </div>
          <div className="@container">
          <div className="grid gap-2 @[30rem]:grid-cols-2">
            <DoneChecklist task={task} state={state} />
            {(() => {
              const f = task.recommendationOf ? state.findings.find((x) => x.id === task.recommendationOf) : undefined;
              return f ? <GuidelineCard text={`${f.description} ${f.recommendation?.text ?? ""} ${task.title}`} timing={f.recommendation?.timing} /> : null;
            })()}
          </div>
          </div>

          {actions.length > 0 && (
            <Block title={actions.every((a) => isObsolete(a, state) || a.state === "rejected") ? "Previous proposals" : "Proposed next steps"} icon={<Send size={12} />}>
              {actions.map((a) => (
                <ActionCard key={a.id} a={a} />
              ))}
            </Block>
          )}

          {task.evidence.length > 0 && (
            <Block title={`Evidence checked (${task.evidence.length})`} icon={<ShieldCheck size={12} />}>
              {task.evidence.map((e, k) => (
                <details key={k} className="group/ev rounded-md border border-[var(--line)] transition-colors open:bg-[var(--surface-2)] hover:border-[var(--line-2)]" open={e.supports !== "against"}>
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 p-2 [&::-webkit-details-marker]:hidden">
                    <Chip tone={EVIDENCE[e.supports].tone}>
                      {e.supports === "against" ? <X size={10} /> : <Check size={10} />}
                      {EVIDENCE[e.supports].label}
                    </Chip>
                    <Chip tone={PROVENANCE[e.provenance].tone}>{PROVENANCE[e.provenance].label}</Chip>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2">{state.documents.find((d) => d.id === e.documentId)?.title}</span>
                    <ChevronDown size={13} className="shrink-0 text-ink-3 transition-transform group-open/ev:rotate-180" />
                  </summary>
                  <div className="fade px-2.5 pb-2.5">
                    <div className="mb-1.5 text-[12.5px] leading-snug">{plainExplanation(e.explanation)}</div>
                    <div className="flex flex-col gap-1">
                      {e.citations.slice(0, 2).map((c, j) => (
                        <Cite key={j} c={c} tone={EVIDENCE[e.supports].tone} />
                      ))}
                    </div>
                  </div>
                </details>
              ))}
            </Block>
          )}

          {barriers.length > 0 && (
            <Block title={isClosed(task.outcome) || task.outcome === "evidence_found" ? "Previous barriers" : "Barriers"} icon={<Ban size={12} />}>
              {barriers.map((b) => (
                <div key={b.id} className="rounded-md border border-[var(--line)] p-2.5">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <Chip tone="orange">{BARRIER[b.kind]}</Chip>
                    <Chip tone={PROVENANCE[b.provenance].tone}>{PROVENANCE[b.provenance].label}</Chip>
                    {isClosed(task.outcome) ? <span className="text-[11px] text-ink-3">Affected this follow-up before it closed</span> : task.outcome === "evidence_found" ? <span className="text-[11px] text-ink-3">No longer blocking: the follow-up was done</span> : <span className="text-[11px] text-ink-3 capitalize">{b.status}</span>}
                  </div>
                  {b.nextAction && !isClosed(task.outcome) && task.outcome !== "evidence_found" && <div className="mb-1.5 text-[12.5px]">Next: {currentStep(b.nextAction, state.asOf)}</div>}
                  {b.nextAction && task.outcome === "evidence_found" && (
                    <div className="mb-1.5 text-[12px] text-ink-3">
                      <span className="line-through decoration-[var(--line-2)]">Next: {b.nextAction}</span> · no longer needed: a record shows the follow-up was done. Kept for the history.
                    </div>
                  )}
                  {b.citations.slice(0, 1).map((c, j) => (
                    <Cite key={j} c={c} tone="pink" />
                  ))}
                  <div className="mt-1.5 text-[11px] text-ink-3">Removing a barrier never completes the follow-up itself.</div>
                </div>
              ))}
            </Block>
          )}


          {questions.map((q) => (
            <QuestionBox key={q.id} id={q.id} />
          ))}

          {task.decision && (
            <div className="rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-2.5 text-[12.5px]">
              <span className="font-semibold">Decision: </span>
              {task.decision.note}
              <span className="text-ink-3"> · {fmtDate(task.decision.at)}</span>
              {task.decision.citations.slice(0, 1).map((c, j) => (
                <div key={j} className="mt-1.5">
                  <Cite c={c} tone="violet" />
                </div>
              ))}
            </div>
          )}

          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12px] font-medium text-ink-2 hover:text-ink">
              <ChevronDown size={13} className="transition-transform group-open:rotate-180" /> How CareThread got here (agent trail and escalation)
            </summary>
            <div className="mt-2">
              <AgentTrail task={task} />
            </div>
          </details>

        </div>
      )}
    </div>
  );
}

function Block({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="eyebrow mb-1.5 flex items-center gap-1.5">
        {icon}
        {title}
      </div>
      <div className="flex flex-col gap-1.5">{children}</div>
    </div>
  );
}

const LADDER: { key: string; label: string }[] = [
  { key: "agenda_item", label: "Next planned visit" },
  { key: "radiologist", label: "Reporting radiologist" },
  { key: "owner_reminder", label: "Remind owner" },
  { key: "ownership_clarification", label: "Confirm owner" },
  { key: "coordination_team", label: "Coordination team" },
  { key: "supervisor_review", label: "Supervisor" },
];

/** Who did what for this follow-up: the four jobs, each tied to real runs and evidence. */
function AgentTrail({ task }: { task: Task }) {
  const { state } = useCase();
  const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
  const findDoc = finding ? state.documents.find((d) => d.id === finding.citations[0]?.documentId) : undefined;
  const order = task.orderId ? state.orders.find((o) => o.id === task.orderId) : undefined;
  const findRun = findDoc ? state.aiRuns.find((r) => r.step === "find_incidental" && r.inputDocumentIds.includes(findDoc.id)) : undefined;
  const sb = task.owner.suggestedBy;
  const ownerRun = sb?.kind === "ai" ? state.aiRuns.find((r) => r.id === sb.runId) : undefined;
  const audits = task.evidence;
  const auditRun = state.aiRuns.find((r) => r.step === "review_completion" && audits.some((e) => r.inputDocumentIds.includes(e.documentId)));
  const esc = state.actions.filter((a) => a.taskId === task.id && ((a.proposedBy.kind === "system" && a.proposedBy.rule.startsWith("escalation.")) || (a.proposedBy.kind === "ai" && a.proposedBy.step === "propose_escalation")));
  const last = esc.at(-1);
  const radiologist = state.actions.find((a) => a.taskId === task.id && a.kind === "message_clinic" && /radiologist/i.test(a.what));
  const escKey = last ? (last.proposedBy.kind === "system" ? last.proposedBy.rule.split(".")[1] : last.kind === "agenda_item" ? "agenda_item" : "owner_reminder") : radiologist ? "radiologist" : null;
  const closed = isClosed(task.outcome);
  const reportResult = finding ? state.results.find((r) => r.id === finding.resultId) : undefined;
  const scanReason = reportResult ? state.orders.find((o) => o.id === reportResult.orderId)?.reason : undefined;
  const skipped = finding ? state.findings.filter((f) => f.resultId === finding.resultId && f.noFollowUpNeeded).length : 0;

  const steps: { name: string; who: ReactNode; text: ReactNode; done: boolean }[] = [
    {
      name: "Found",
      who: <Who model={findRun?.model} step={findRun ? "find_incidental" : undefined} />,
      text: finding ? (
        <>
          {finding.incidental ? "Incidental finding" : "Finding"} in <b>{findDoc?.title ?? "a report"}</b>: {finding.description}
          {finding.recommendation ? ". The report itself recommends follow-up." : "."}
          {finding.incidental && scanReason ? <> Not why the scan was done (that was: {scanReason}).</> : null}
          {skipped > 0 ? <> {skipped} other finding{skipped > 1 ? "s" : ""} in this report said no follow-up is needed, so {skipped > 1 ? "they were" : "it was"} not flagged.</> : null}
        </>
      ) : order ? (
        <>
          {spokenOnly(state, order.id) ? (
            <>
              <b>{order.label}</b> was said in the visit on {fmtDate(order.orderedAt)}. No written order or signed note names it yet.
            </>
          ) : (
            <>
              Tracking <b>{order.label}</b>, ordered {fmtDate(order.orderedAt)}. No result has closed it.
            </>
          )}
        </>
      ) : (
        "Created by the rules from the record."
      ),
      done: true,
    },
    {
      name: "Owner",
      who: <Who model={ownerRun?.model} step={ownerRun ? "propose_owner" : undefined} />,
      text: task.owner.name ? (
        <>
          {task.owner.state === "suggested" ? "Suggested" : task.owner.state === "acknowledged" ? "Confirmed" : task.owner.state === "waiting_on_other_team" ? "Waiting on" : "Assigned"}: <b>{task.owner.name ?? task.owner.team}</b>
          {task.owner.team && task.owner.name ? ` (${task.owner.team})` : ""}
          {task.owner.state === "suggested" ? ". Not confirmed yet." : "."}
        </>
      ) : (
        "No owner yet. It sits in the coordinator queue."
      ),
      done: task.owner.state === "acknowledged" || task.owner.state === "assigned",
    },
    {
      name: "Closure audit",
      who: <Who model={auditRun?.model} step={auditRun ? "review_completion" : undefined} />,
      text: audits.length ? (
        <>
          Checked {audits.length} later record{audits.length > 1 ? "s" : ""}: {audits.filter((e) => e.supports === "completion").length} show completion, {audits.filter((e) => e.supports === "against").length} do not.
          {task.outcome === "evidence_found" ? " A clinician still has to verify." : ""}
        </>
      ) : (
        "No later record shows it was done."
      ),
      done: closed || task.outcome === "evidence_found",
    },
    {
      name: "Escalation",
      who: <Who />,
      text: closed ? "Not needed: closed." : last ? <>Proposed: {LADDER.find((l) => l.key === escKey)?.label ?? last.what}. It never resends an alert that went unanswered.</> : radiologist ? <>Proposed: tell the reporting radiologist the recommendation is still open ({radiologist.state}).</> : task.due.state === "overdue" ? "Overdue. The next step on the ladder is proposed when the clock advances." : task.due.state === "due" ? "Due now. If nothing happens by the end of the window, the first step on the ladder is proposed." : "Not yet: still inside the documented window.",
      done: closed,
    },
  ];
  const srcDoc = state.documents.find((d) => d.id === (finding?.citations[0]?.documentId ?? order?.citations[0]?.documentId));
  const ladder = LADDER.filter((l) => l.key !== "radiologist" || srcDoc?.type === "imaging_report");
  return (
    <div className="rounded-md border border-[var(--line)]">
      <div className="flex items-center gap-1.5 border-b border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-1.5">
        <span className="eyebrow">Agent trail</span>
        <span className="text-[11px] text-ink-3">what each step did, and who did it</span>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.name} className="grid grid-cols-[18px_92px_1fr] items-start gap-2 border-b border-[var(--line)] px-2.5 py-2 last:border-0">
            <span className={`mt-0.5 grid h-[16px] w-[16px] place-items-center rounded-full text-[9.5px] font-bold ${s.done ? "bg-emerald-600 text-white" : "border border-[var(--line-2)] text-ink-3"}`}>{s.done ? <Check size={10} /> : i + 1}</span>
            <span>
              <span className="block text-[12px] font-semibold">{s.name}</span>
              {s.who}
            </span>
            <span className="text-[12px] leading-snug text-ink-2">{s.text}</span>
          </li>
        ))}
      </ol>
      {!closed && (
        <div className="flex flex-wrap items-center gap-1 border-t border-[var(--line)] px-2.5 py-2">
          <span className="mr-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Escalation ladder</span>
          {ladder.map((l, i) => (
            <span key={l.key} className="flex items-center gap-1">
              <span className={`rounded px-1.5 py-0.5 text-[11px] ${escKey === l.key ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface-3)] text-ink-3"}`}>{l.label}</span>
              {i < ladder.length - 1 && <span className="text-[11px] text-ink-4">›</span>}
            </span>
          ))}
        </div>
      )}
      <BestChannel task={task} state={state} />
    </div>
  );
}

function Who({ model, step }: { model?: string; step?: string }) {
  if (!step)
    return (
      <span className="flex items-center gap-1 text-[11px] text-ink-3">
        <Cog size={10} /> Rules
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-[11px] text-teal" title={`${STEP_LABEL[step] ?? step} · ${model ?? ""}`}>
      <Bot size={10} /> AI step
    </span>
  );
}

const ACTION_STEPS: ProposedAction["state"][] = ["proposed", "approved", "sent", "delivered", "acknowledged"];

/** A pending proposal is obsolete once its follow-up has completion evidence or is closed: never offer to arrange care that already happened. */
export function isObsolete(a: ProposedAction, state: CaseState) {
  if (a.state !== "proposed" && a.state !== "edited") return false;
  // A patient explanation is judged by when it was written (a.outdated), not by the task's state:
  // a new "your MRI was done" draft written after the proof arrived is exactly what should be sent.
  if (a.kind === "patient_explanation") return false;
  const t = a.taskId ? state.tasks.find((x) => x.id === a.taskId) : undefined;
  return Boolean(t && (isClosed(t.outcome) || t.outcome === "evidence_found"));
}

function ActionCard({ a }: { a: ProposedAction }) {
  const { patientId, readOnly, state } = useCase();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(a.draft ?? a.what);
  const step = Math.max(0, ACTION_STEPS.indexOf(a.state === "edited" ? "proposed" : a.state));
  const obsolete = isObsolete(a, state);
  const live = (a.state === "proposed" || a.state === "edited") && !obsolete;
  const stopped = a.state === "rejected" || a.state === "deferred" || obsolete;
  return (
    <div className="rounded-md border border-[var(--line)] p-2.5">
      <div className="mb-0.5 text-[12.5px] font-semibold">{a.what}</div>
      <div className="mb-1.5 text-[12px] text-ink-2">{a.why.replace(/\b([Aa]) (?=(?:insurance|other|ability|access|appointment)\b)/g, "$1n ")}</div>
      {a.citations.slice(0, 1).map((c, j) => (
        <Cite key={j} c={c} tone="pink" />
      ))}
      <div className="mt-2.5 mb-2 grid grid-cols-5 gap-1">
        {["Draft", "Approved", "Sent", "Delivered", "Read"].map((s, k) => (
          <div key={s}>
            <div className="h-1 rounded-full" style={{ background: !stopped && k <= step ? "var(--accent)" : "var(--surface-3)" }} />
            <span className={`text-[11px] ${!stopped && k <= step ? "text-ink-2" : "text-ink-4"}`}>{s}</span>
          </div>
        ))}
      </div>
      {a.delivery && <div className="mb-2 text-[11px] text-ink-3">Sent via CareThread outbox, {fmtDate(a.delivery.at)}.</div>}
      {stopped && (
        <div className="mb-2 text-[11px] text-ink-3">
          {obsolete ? "No longer needed: completion evidence for this follow-up arrived. Kept for the record; nothing will be sent." : a.state === "rejected" ? "Rejected." : "Deferred."}
        </div>
      )}
      {a.outdated && (a.state === "proposed" || a.state === "edited") && !obsolete && (
        <div className="mb-2 rounded-md border border-[color-mix(in_oklab,var(--amber)_45%,var(--line))] bg-[color-mix(in_oklab,var(--amber)_8%,transparent)] px-2.5 py-1.5 text-[11.5px] text-ink-2">
          <b className="text-ink">Outdated draft.</b> It was written before {a.outdated}. It can&apos;t be approved; use Explain to patient to write a new one. The patient has not seen it.
        </div>
      )}
      {editing && <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} className="field mb-2 h-auto py-2" />}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto flex items-center gap-1.5 text-[11px] text-ink-3">
          <Avatar id={a.performer} name={a.performer} size={16} /> {a.performer}
        </span>
        {!readOnly && live && (
          <>
            {editing ? (
              <button className="btn" disabled={!!busy} onClick={() => run("edit", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "edit", draft, patientId }), "Draft saved").then(() => setEditing(false))}>
                Save draft
              </button>
            ) : (
              <button className="btn btn-ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            <button className="btn btn-ghost" disabled={!!busy} onClick={() => run("rej", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "reject", note: "Not needed", patientId }), "Rejected")}>
              Reject
            </button>
            <button className="btn btn-primary" disabled={!!busy || Boolean(a.outdated)} title={a.outdated ? "Outdated: write a new draft" : undefined} onClick={() => run("ok", (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "approve", patientId }), "Approved. Simulated send only; nothing left the demo.")}>
              <Send size={12} /> Approve and send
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
    <div className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5">
      <div className="mb-0.5 flex items-center gap-1.5 text-[12.5px] font-semibold">
        <HelpCircle size={13} className="text-violet" /> {q.question}
      </div>
      <div className="mb-2 text-[11.5px] text-ink-3">Would resolve: {q.wouldResolve}</div>
      {!readOnly && (
        <div className="flex gap-1.5">
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Your answer" className="field flex-1" />
          <button className="btn" disabled={!v.trim() || !!busy} onClick={() => run("ans", (a) => apiPost(`/api/questions/${id}`, a, { answer: v, patientId }), "Answer recorded").then(() => setV(""))}>
            Answer
          </button>
        </div>
      )}
    </div>
  );
}

const BARRIER_KINDS = Object.entries(BARRIER) as [keyof typeof BARRIER, string][];

function Locked({ children }: { children: ReactNode }) {
  return (
    <span className="btn cursor-not-allowed opacity-60" title="Clinician only. Switch role to Dr. Amara Chen.">
      <Lock size={11} /> {children}
    </span>
  );
}

/** Role-aware actions. Buttons a role can't use are shown locked with the reason; the engine enforces it anyway. */
function Decisions({ task, flat = false }: { task: Task; flat?: boolean }) {
  const { patientId, state } = useCase();
  const { actor } = useSession();
  const { run, busy } = useAction();
  const role = actor.kind === "user" ? actor.role : "patient";
  const clinician = role === "clinician";
  const [mode, setMode] = useState<null | "declined" | "undeterminable" | "defer" | "timing" | "transfer" | "barrier">(null);
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [to, setTo] = useState<string | null>(null);
  const [kind, setKind] = useState<keyof typeof BARRIER | null>(null);
  const closed = isClosed(task.outcome);
  const review = (outcome: string, extra: Record<string, unknown>, ok: string) => run(outcome, (a) => apiPost(`/api/tasks/${task.id}/review`, a, { outcome, patientId, ...extra }), ok);
  const reset = () => {
    setMode(null);
    setNote("");
    setDate("");
  };
  const me = actor.kind === "user" ? actor : null;
  const transfer = task.owner.transfer && !task.owner.transfer.acceptedBy ? task.owner.transfer : null;
  const people = [
    ...state.patient.careTeam.map((m) => ({ value: m.userId, label: m.name, hint: `${m.role}${m.team ? ` · ${m.team}` : ""}` })),
    ...STAFF.filter((s) => !state.patient.careTeam.some((m) => m.userId === s.actor.userId)).map((s) => ({ value: s.actor.userId, label: s.actor.name, hint: s.actor.role })),
  ];
  const nameOf = (id: string | null) => people.find((p) => p.value === id)?.label ?? id ?? "";
  const [fhir, setFhir] = useState<string | null>(null);
  const [comm, setComm] = useState<null | "explain" | "call" | "checkin">(null);
  const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
  const report = finding ? state.documents.find((d) => d.id === finding.citations[0]?.documentId) : undefined;
  const alreadyToldRadiologist = state.actions.some((a) => a.taskId === task.id && a.kind === "message_clinic" && /radiologist/i.test(a.what));
  const tellRadiologist = () =>
    run(
      "rad",
      (a) =>
        mcpCall(a, "propose_action", {
          patientId,
          taskId: task.id,
          kind: "message_clinic",
          what: `Tell ${report!.author} (reporting radiologist) that the follow-up they recommended is still open`,
          why: `The ${report!.title} on ${fmtDate(report!.occurredAt)} recommended: "${finding!.recommendation!.text}". It has not been done (${dueWords(task, state.asOf)}). The radiologist hears that the recommendation is not done; no new alert to the same inbox.`,
          performer: me?.name ?? "Care coordination",
          citations: finding!.recommendation!.citations.slice(0, 1),
          draft: `Dr. ${report!.author!.replace(/^Dr\.?\s*/i, "").replace(/,?\s*MD$/i, "")}, your ${report!.title.toLowerCase()} for ${state.patient.name} (${fmtDate(report!.occurredAt)}) recommended: "${finding!.recommendation!.text}". As of today this has not been done. The care team is arranging it; sharing so you know the recommendation is still open. (Fictional demo; draft for approval, nothing sent.)`,
        }),
      "Proposed: loop in the reporting radiologist. It waits for approval in Proposed next steps.",
    );

  // A promise said in the visit that was never ordered: draft the order, ready for the clinician to sign (simulated).
  const spokenOrder = task.kind === "clarification" && task.orderId && /said in the visit/i.test(task.title) ? state.orders.find((o) => o.id === task.orderId) : undefined;
  const orderDrafted = spokenOrder ? state.actions.some((a) => a.taskId === task.id && /draft order/i.test(a.what)) : true;
  const draftOrder = () =>
    run(
      "order",
      (a) =>
        mcpCall(a, "propose_action", {
          patientId,
          taskId: task.id,
          kind: "clarify_recommendation",
          what: `Draft order for signature: ${spokenOrder!.label}`,
          why: `Said in the visit but never ordered or written in the signed note. Drafted from the clinician's own words so it can be signed in one step, or dismissed if it is no longer wanted.`,
          performer: state.patient.careTeam.find((m) => m.role === "clinician")?.name ?? "Ordering clinician",
          citations: spokenOrder!.citations.slice(0, 1),
          draft: `ORDER (draft, not placed): ${spokenOrder!.label}\nPatient: ${state.patient.name}, DOB ${fmtDate(state.patient.dob)}\nReason, in the visit's words: "${spokenOrder!.citations[0]?.quote ?? ""}"\nOrdering clinician: ${state.patient.careTeam.find((m) => m.role === "clinician")?.name ?? "to confirm"}\nSign in the EHR to place it. (Fictional demo; nothing is ordered here.)`,
        }),
      "Order drafted. It waits for the clinician's approval in Proposed next steps.",
    );

  return (
    <div className="contents">
      <div className={`action-bar @container sticky top-[95px] z-20 flex flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--surface)]/95 py-2 shadow-[0_8px_14px_-12px_rgba(15,23,42,.35)] backdrop-blur-sm lg:top-12 ${flat ? "" : "-mx-4 px-4"}`}>
        {!closed && spokenOrder && !orderDrafted && (
          <button className="btn btn-primary" disabled={!!busy} onClick={draftOrder}>
            Draft the order for signature
          </button>
        )}
        {task.outcome === "evidence_found" &&
          (clinician ? (
            <button className="btn btn-primary" disabled={!!busy} onClick={() => review("verified", { note: "Reviewed the cited completion evidence" }, "Verified complete, with the evidence attached")}>
              <BadgeCheck size={13} /> Verify complete
            </button>
          ) : (
            <Locked>Verify complete</Locked>
          ))}
        {!closed && me && task.owner.state !== "acknowledged" && !transfer && (
          <button
            className={`btn ${(spokenOrder && !orderDrafted) || (task.outcome === "evidence_found" && clinician) ? "" : "btn-primary"}`}
            disabled={!!busy}
            onClick={() =>
              run(
                "own",
                async (a) => {
                  if (task.owner.userId !== me.userId || task.owner.state !== "assigned") await apiPost(`/api/tasks/${task.id}/owner`, a, { op: "assign", to: me.userId, patientId });
                  return apiPost(`/api/tasks/${task.id}/owner`, a, { op: "acknowledge", patientId });
                },
                `${me.name} now owns this follow-up`,
              )
            }
          >
            <UserCheck size={12} /> I own this
          </button>
        )}
        {transfer && me && (
          <button className="btn" disabled={!!busy} onClick={() => run("acc", (a) => apiPost(`/api/tasks/${task.id}/owner`, a, { op: "accept", patientId }), "Transfer accepted")}>
            Accept transfer from {transfer.from}
          </button>
        )}
        {closed && clinician && (
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => review("open", { note: "Reopened for another look" }, "Reopened")}>
            <Undo2 size={12} /> Reopen
          </button>
        )}
        {!closed && (
          <>
            <button className={`btn ${comm === "explain" ? "" : "btn-ghost"}`} aria-pressed={comm === "explain"} onClick={() => setComm(comm === "explain" ? null : "explain")}>
              <MessageSquareText size={12} /> Explain<span className="hidden @[40rem]:inline"> to patient</span>
            </button>
            <button className={`btn ${comm === "call" ? "" : "btn-ghost"}`} aria-pressed={comm === "call"} onClick={() => setComm(comm === "call" ? null : "call")}>
              <Phone size={12} /> Call<span className="hidden @[40rem]:inline"> patient</span>
            </button>
            <button className={`btn ${comm === "checkin" ? "" : "btn-ghost"}`} aria-pressed={comm === "checkin"} onClick={() => setComm(comm === "checkin" ? null : "checkin")}>
              <MessageCircle size={12} /> <span className="hidden @[40rem]:inline">Text </span>Check-ins
            </button>
          </>
        )}
        <MoreMenu
          groups={[
            {
              title: "Hand off",
              items: closed
                ? []
                : [
                    { label: "Transfer to someone", icon: <ArrowRightLeft size={13} />, on: () => setMode("transfer") },
                    { label: "Record a barrier", icon: <Ban size={13} />, on: () => setMode("barrier") },
                    ...(finding?.recommendation && report?.author && !alreadyToldRadiologist && (task.due.state === "overdue" || task.due.state === "due")
                      ? [{ label: "Loop in the reporting radiologist", icon: <Send size={13} />, on: tellRadiologist }]
                      : []),
                  ],
            },
            {
              title: clinician ? "Clinical decision" : "Clinical decision (clinicians only)",
              items: closed
                ? []
                : [
                    { label: "Set the due date", icon: <CalendarClock size={13} />, on: () => setMode("timing"), locked: !clinician },
                    { label: "Defer to a later date", icon: <Clock size={13} />, on: () => setMode("defer"), locked: !clinician },
                    { label: "Patient declined", icon: <X size={13} />, on: () => setMode("declined"), locked: !clinician },
                    { label: "Records unclear", icon: <HelpCircle size={13} />, on: () => setMode("undeterminable"), locked: !clinician },
                  ],
            },
            {
              title: "Share",
              items: [
                {
                  label: fhir ? "Hide FHIR Task" : "Show as FHIR Task",
                  icon: <Braces size={13} />,
                  on: async () => {
                    if (fhir) return setFhir(null);
                    const b = await apiGet<{ entry: { resource: { id: string } }[] }>(`/api/fhir/tasks/${patientId}`, actor);
                    setFhir(JSON.stringify(b.entry.find((e) => e.resource.id === task.id)?.resource ?? {}, null, 2));
                  },
                },
              ],
            },
          ]}
        />
      </div>
      {comm === "explain" && <ExplainPanel task={task} onDone={() => setComm(null)} />}
      {comm === "call" && <CallPanel task={task} onDone={() => setTimeout(() => setComm(null), 1500)} />}
      {comm === "checkin" && <div className="mt-2"><CheckInPanel task={task} state={state} onBarrier={(kind, note) => run("ci", () => apiPost(`/api/barriers`, { kind: "patient", patientId }, { taskId: task.id, kind, note, patientId }), "Patient reply recorded as a barrier")} /></div>}
      {fhir && (
        <div className="fade mt-2">
          <div className="mb-1 text-[11px] text-ink-3">This follow-up as a standard FHIR R4 Task: any EHR or agent platform can track it.</div>
          <pre className="mono scroll-thin max-h-72 overflow-auto rounded-md bg-[#0f172a] p-3 text-[11px] leading-relaxed text-slate-100">{fhir}</pre>
        </div>
      )}

      {mode && (
        <div className="fade mt-2.5 flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-2">
          {(mode === "defer" || mode === "timing") && <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field w-[150px]" aria-label={mode === "defer" ? "Review date" : "Due date"} />}
          {mode === "transfer" && <Dropdown value={to} placeholder="Select a person..." width={230} options={people} onChange={setTo} />}
          {mode === "barrier" && <Dropdown value={kind} placeholder="Select a barrier..." width={210} options={BARRIER_KINDS.map(([k, v]) => ({ value: k, label: v }))} onChange={setKind} />}
          {mode !== "transfer" && (
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === "barrier" ? "What is in the way, and what should happen next" : mode === "timing" ? "Why this date (required)" : "Note (required): what was decided and where"}
              className="field min-w-[200px] flex-1"
            />
          )}
          <button
            className="btn btn-primary"
            disabled={!!busy || (mode === "transfer" ? !to : !note.trim() || ((mode === "defer" || mode === "timing") && !date) || (mode === "barrier" && !kind))}
            onClick={() => {
              const p =
                mode === "defer"
                  ? review("deferred", { note, reviewAt: date }, `Deferred until ${fmtDate(date)}. It comes back then.`)
                  : mode === "timing"
                    ? run("tm", (a) => apiPost(`/api/tasks/${task.id}/deadline`, a, { timing: { kind: "date", date, derivation: `Set by a clinician: ${note}` }, note, patientId }), "Timing set")
                    : mode === "transfer"
                      ? run("tr", (a) => apiPost(`/api/tasks/${task.id}/owner`, a, { op: "transfer", to: nameOf(to), patientId }), "Transfer requested. It counts only once accepted.")
                      : mode === "barrier"
                        ? run("br", (a) => apiPost(`/api/barriers`, a, { taskId: task.id, kind, note, patientId }), "Barrier recorded")
                        : review(mode, { note }, "Decision recorded");
              p.then(reset);
            }}
          >
            Save
          </button>
          <button className="btn btn-ghost" onClick={reset}>
            Cancel
          </button>
        </div>
      )}
      {!clinician && !closed && <p className="mt-2 text-[11px] text-ink-3">Acting as a {role}. Closing clinical follow-up needs a clinician.</p>}
      {task.owner.state === "none" && !closed && (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-violet">
          <CircleDashed size={11} /> No owner yet.
        </p>
      )}
    </div>
  );
}

/** Every action stays on screen, grouped under a small label so the row reads at a glance. */
function MoreMenu({ groups }: { groups: { title: string; items: { label: string; icon: ReactNode; on: () => unknown; locked?: boolean }[] }[] }) {
  const [open, setOpen] = useState(false);
  const shown = groups.filter((g) => g.items.length);
  if (!shown.length) return null;
  const count = shown.reduce((n, g) => n + g.items.length, 0);
  return (
    <>
    <button className={`btn ${open ? "" : "btn-ghost"}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <MoreHorizontal size={12} /> More <span className="mono rounded bg-[var(--surface-3)] px-1 text-[10.5px] text-ink-3">{count}</span>
      <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    {open && (
    <div className="fade grid w-full gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-2 sm:grid-cols-[auto_1fr]">
      {shown.map((g) => (
        <div key={g.title} className="contents">
          <div className="pt-1 text-[10.5px] font-semibold tracking-wider whitespace-nowrap text-ink-3 uppercase">{g.title.replace(" (clinicians only)", "")}</div>
          <div className="flex flex-wrap gap-1">
            {g.items.map((it) => (
              <button
                key={it.label}
                disabled={it.locked}
                title={it.locked ? "Needs a clinician. Switch role at the top right." : undefined}
                className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--line)] px-2 text-[12px] text-ink-2 transition-colors hover:border-[var(--line-2)] hover:bg-[var(--surface-3)] hover:text-ink active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
                onClick={() => {
                  setOpen(false);
                  it.on();
                }}
              >
                <span className="text-ink-3">{it.icon}</span>
                {it.label}
                {it.locked && <Lock size={10} className="text-ink-3" />}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
    )}
    </>
  );
}
