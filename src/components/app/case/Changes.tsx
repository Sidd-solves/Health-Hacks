"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Bot, Cog, FilePlus2, Flag, Handshake, History, Link2, Send, ShieldCheck, UserRound, Ban, Scale, HelpCircle, Building2 } from "lucide-react";
import type { CaseEvent, CaseState } from "@/shared/types";
import { useApi } from "@/ui/api";
import { OUTCOME, STEP_LABEL, TONE_VAR, fmtDate, plainExplanation, type Tone } from "@/ui/labels";
import { useCase } from "./context";

type P = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

function describe(e: CaseEvent, s: CaseState): { text: string; icon: ReactNode; tone: Tone; detail?: string } | null {
  const p = e.payload as P;
  const task = (id: unknown) => s.tasks.find((t) => t.id === id)?.title ?? "a follow-up";
  const doc = (id: unknown) => s.documents.find((d) => d.id === id)?.title ?? "a record";
  switch (e.type) {
    case "document.confirmed":
    case "document.received":
      return { text: `Record added: ${(p.document as P | undefined)?.title ?? doc(p.documentId)}`, icon: <FilePlus2 size={12} />, tone: "sky" };
    case "extraction.completed": {
      const step = str(p.step);
      return { text: `${STEP_LABEL[step] ?? step}: ${doc((p.documentIds as string[] | undefined)?.[0])}`, icon: <Bot size={12} />, tone: "teal" };
    }
    case "task.created":
      return { text: `New follow-up found: ${(p.task as P | undefined)?.title ?? ""}`, icon: <Flag size={12} />, tone: "amber" };
    case "task.outcome_changed": {
      const o = OUTCOME[p.outcome as keyof typeof OUTCOME];
      if (p.outcome === p.from) return { text: `Evidence updated: ${task(p.taskId)}`, icon: <ShieldCheck size={12} />, tone: "teal", detail: plainExplanation(str(p.explanation)) };
      return { text: `${task(p.taskId)} → ${o?.label ?? str(p.outcome)}`, icon: <ShieldCheck size={12} />, tone: o?.tone ?? "teal", detail: plainExplanation(str(p.explanation)) };
    }
    case "clinical.decision_recorded": {
      const o = OUTCOME[p.outcome as keyof typeof OUTCOME];
      return { text: `${o?.label ?? str(p.outcome)}: ${task(p.taskId)}`, icon: <ShieldCheck size={12} />, tone: "emerald", detail: str((p.decision as P | undefined)?.note) };
    }
    case "task.reopened":
      return { text: `Reopened: ${task(p.taskId)}`, icon: <History size={12} />, tone: "amber", detail: str(p.reason) };
    case "result.linked":
      return { text: `Result linked to its order`, icon: <Link2 size={12} />, tone: "teal", detail: (p.reasons as string[] | undefined)?.join("; ") };
    case "barrier.recorded":
      return { text: `Barrier noted: ${str((p.barrier as P | undefined)?.kind).replace(/_/g, " ")}`, icon: <Ban size={12} />, tone: "orange" };
    case "action.proposed":
      return { text: `Next step proposed: ${str((p.action as P | undefined)?.what)}`, icon: <Send size={12} />, tone: "sky" };
    case "action.decided":
      return { text: `Next step ${str((p.decision as P | undefined)?.decision)}d`, icon: <Handshake size={12} />, tone: "sky" };
    case "action.delivered":
      return { text: `Sent (simulated): ${str((p.delivery as P | undefined)?.system)}`, icon: <Send size={12} />, tone: "sky" };
    case "conflict.detected":
      return { text: `Records disagree: ${str((p.conflict as P | undefined)?.description)}`, icon: <Scale size={12} />, tone: "rose" };
    case "question.asked":
      return { text: `Question: ${str((p.question as P | undefined)?.question)}`, icon: <HelpCircle size={12} />, tone: "violet" };
    case "question.answered":
      return { text: `Question answered`, icon: <HelpCircle size={12} />, tone: "violet" };
    default:
      if (e.type.startsWith("owner.")) return { text: `Owner: ${e.type.split(".")[1].replace(/_/g, " ")}`, icon: <UserRound size={12} />, tone: "violet" };
      return null;
  }
}

function who(e: CaseEvent): { label: string; icon: ReactNode; c: string } {
  const a = e.actor;
  if (a.kind === "ai") return { label: "AI", icon: <Bot size={10} />, c: "var(--teal)" };
  if (a.kind === "user") return { label: a.name, icon: <UserRound size={10} />, c: "var(--violet)" };
  if (a.kind === "system") return { label: "Rules", icon: <Cog size={10} />, c: "var(--sky)" };
  if (a.kind === "external") return { label: a.system, icon: <Building2 size={10} />, c: "var(--ink-3)" };
  return { label: a.kind === "patient" ? "Patient" : "Caregiver", icon: <UserRound size={10} />, c: "var(--pink)" };
}

export function Changes() {
  const { state, patientId } = useCase();
  const [ai, setAi] = useState(false);
  const r = useApi<CaseEvent[]>(`/api/cases/${patientId}/changes?since=2000-01-01T00:00:00.000Z`);
  const items = (r.data ?? [])
    .filter((e) => ai || e.type !== "extraction.completed")
    .map((e) => ({ e, d: describe(e, state) }))
    .filter((x) => x.d)
    .reverse();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-3.5 py-2.5">
        <History size={14} className="text-violet" />
        <span className="text-[12.5px] font-semibold">What changed</span>
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-3">
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} className="accent-blue-700" /> AI steps
        </label>
      </div>
      <div className="scroll-thin relative min-h-0 flex-1 overflow-auto px-3.5 py-2.5">
        <div className="absolute top-3 bottom-3 left-[23px] w-px bg-[var(--line)]" />
        {items.map(({ e, d }, i) => {
          const w = who(e);
          return (
            <div key={e.id} className="rise relative mb-2.5 flex gap-2.5" style={{ "--i": Math.min(i, 16) } as CSSProperties}>
              <span className="relative z-10 mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full" style={{ color: TONE_VAR[d!.tone], background: "white", boxShadow: `0 0 0 1px color-mix(in oklab, ${TONE_VAR[d!.tone]} 45%, white)` }}>
                {d!.icon}
              </span>
              <div className="min-w-0">
                <div className="text-[12px] leading-snug">{d!.text}</div>
                {d!.detail && <div className="mt-0.5 line-clamp-2 text-[11px] text-ink-3">{d!.detail}</div>}
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-3">
                  <span className="flex items-center gap-1" style={{ color: w.c }}>
                    {w.icon}
                    {w.label}
                  </span>
                  · {fmtDate(e.recordedAt)}
                </div>
              </div>
            </div>
          );
        })}
        {r.data && !items.length && <div className="text-[12px] text-ink-3">No changes recorded yet.</div>}
      </div>
    </div>
  );
}
