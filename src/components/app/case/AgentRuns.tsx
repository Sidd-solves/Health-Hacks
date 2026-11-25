"use client";
import type { CSSProperties } from "react";
import { Bot, CircleAlert, CircleCheck, Loader2 } from "lucide-react";
import { STEP_LABEL, fmtDate } from "@/ui/labels";
import { useCase } from "./context";

/** Real AIRun records only (product rule 10): no timers, no fake progress. */
export function AgentRuns() {
  const { state } = useCase();
  const runs = [...state.aiRuns].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const groups: { trigger: string; at: string; runs: typeof runs }[] = [];
  for (const r of runs) {
    const g = groups.find((x) => x.trigger === r.trigger);
    if (g) g.runs.push(r);
    else groups.push({ trigger: r.trigger, at: r.startedAt, runs: [r] });
  }
  const models = [...new Set(runs.map((r) => r.model))];
  const running = runs.filter((r) => r.status === "running").length;
  const docTitle = (trigger: string) => {
    const id = trigger.split(" ").at(-1);
    return state.documents.find((d) => d.id === id)?.title ?? trigger;
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-white/6 px-3.5 py-2.5">
        <Bot size={14} className="text-teal" />
        <span className="text-[12.5px] font-semibold">AI runs</span>
        <span className="text-[11px] text-ink-3">{runs.length} recorded</span>
        {running > 0 && <span className="pulse-dot ml-1" />}
        <span className="ml-auto truncate text-[10px] text-ink-3" title="The exact model recorded on every run">
          {models.join(", ")}
        </span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto px-3.5 py-2">
        {groups.slice(0, 12).map((g, i) => (
          <div key={g.trigger} className="rise mb-2.5" style={{ "--i": i } as CSSProperties}>
            <div className="mb-1 flex items-center gap-1.5 text-[11px]">
              <span className="truncate font-medium text-ink-2">{docTitle(g.trigger)}</span>
              <span className="ml-auto shrink-0 text-ink-3">{fmtDate(g.at, false)}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {g.runs.reverse().map((r) => (
                <span
                  key={r.id}
                  title={r.error ?? `${r.step} · ${r.model}${r.needsHumanReview ? " · flagged for human review" : ""}`}
                  className={`chip ${r.status === "running" ? "glow-pulse" : ""}`}
                  style={{ "--c": r.status === "failed" ? "var(--rose)" : r.needsHumanReview ? "var(--amber)" : "var(--teal)" } as CSSProperties}
                >
                  {r.status === "running" ? <Loader2 size={10} className="animate-spin" /> : r.status === "failed" ? <CircleAlert size={10} /> : <CircleCheck size={10} />}
                  {STEP_LABEL[r.step] ?? r.step}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
