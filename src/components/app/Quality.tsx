"use client";
import type { CSSProperties } from "react";
import { FlaskConical, Info } from "lucide-react";
import { useApi } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { CountUp, Ring, Skeleton } from "./ui";

interface Metric {
  id: string;
  name: string;
  definition: string;
  direction: "higher_is_better" | "lower_is_better";
  target: number;
  numerator: number;
  denominator: number;
  value: number | null;
}
interface Report {
  generatedAt: string;
  disclaimer: string;
  cases: { total: number; tuning: number; heldout: number };
  metrics: { all: Metric[] };
}

const HEADLINE = ["taskOutcome", "resultLinking", "recRecall", "recPrecision"];

export function Quality() {
  const r = useApi<Report>("/api/evals");
  if (!r.data) return <Skeleton className="mx-auto h-[60vh] max-w-[1200px]" />;
  const ms = r.data.metrics.all.filter((m) => m.denominator > 0);
  const head = HEADLINE.map((id) => ms.find((m) => m.id === id)).filter(Boolean) as Metric[];
  const rest = ms.filter((m) => !HEADLINE.includes(m.id));
  const good = (m: Metric) => (m.direction === "higher_is_better" ? (m.value ?? 0) >= m.target : (m.value ?? 1) <= m.target);
  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h1 className="text-[18px] font-semibold">How well the engine follows the records</h1>
        <span className="text-[12px] text-ink-3">
          {r.data.cases.total} fictional cases ({r.data.cases.heldout} held out) · {fmtDate(r.data.generatedAt)}
        </span>
      </div>
      <div className="panel rise mb-3 flex items-start gap-2.5 p-3 text-[12px] text-ink-2" style={{ borderColor: "color-mix(in oklab, var(--amber) 35%, transparent)" }}>
        <FlaskConical size={14} className="mt-0.5 shrink-0 text-amber" />
        <span>
          Measured with scripted, correct AI answers, so these numbers test CareThread’s rules (linking, timing, completion), not a live model. {r.data.disclaimer}
        </span>
      </div>
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {head.map((m, i) => (
          <div key={m.id} className="panel-hi lift rise flex items-center gap-3 p-4" style={{ "--i": i } as CSSProperties}>
            <Ring value={m.numerator} max={m.denominator} tone={good(m) ? "emerald" : "amber"} size={62} stroke={5}>
              <span className="text-[14px]">
                <CountUp value={Math.round((m.value ?? 0) * 100)} />%
              </span>
            </Ring>
            <div className="min-w-0">
              <div className="text-[13px] leading-snug font-semibold">{m.name}</div>
              <div className="text-[11px] text-ink-3">
                {m.numerator}/{m.denominator} · target {Math.round(m.target * 100)}%
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="panel overflow-hidden">
        {rest.map((m, i) => {
          const pct = (m.value ?? 0) * 100;
          const lower = m.direction === "lower_is_better";
          const c = good(m) ? "var(--emerald)" : "var(--amber)";
          return (
            <div key={m.id} className="rise row-hover grid grid-cols-[1fr_220px_70px] items-center gap-4 border-b border-white/5 px-4 py-2.5 last:border-0" style={{ "--i": i } as CSSProperties} title={m.definition}>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                  {m.name}
                  <Info size={11} className="text-ink-3" />
                </div>
                <div className="truncate text-[11px] text-ink-3">{m.definition}</div>
              </div>
              <div className="relative h-1.5 rounded-full bg-white/6">
                <div className="h-full rounded-full" style={{ width: `${Math.max(lower ? 2 : 0, pct)}%`, background: c, boxShadow: `0 0 8px ${c}`, animation: `grow .9s ${i * 0.05}s cubic-bezier(.16,1,.3,1) both`, transformOrigin: "left" }} />
                <span className="absolute -top-1 h-3.5 w-px bg-white/40" style={{ left: `${m.target * 100}%` }} title="target" />
              </div>
              <div className="text-right text-[13px] font-semibold tabular-nums" style={{ color: c }}>
                {pct.toFixed(pct % 1 ? 1 : 0)}%
              </div>
            </div>
          );
        })}
      </div>
      <style>{`@keyframes grow{from{transform:scaleX(0)}}`}</style>
    </div>
  );
}
