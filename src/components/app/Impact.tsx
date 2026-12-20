"use client";
import type { CSSProperties } from "react";
import { EyeOff, FileSearch, Megaphone, MessageSquareWarning, ShieldCheck, Timer } from "lucide-react";
import type { CaseState } from "@/shared/types";
import { orderLoops, useAllCases } from "@/ui/data";
import { relDays, TONE_VAR, type Tone } from "@/ui/labels";
import { dueWindow } from "@/ui/timing";
import { CountUp, Skeleton } from "./ui";

/** What CareThread did across every fictional case, counted from the case state (nothing typed in by hand). */
export function impactOf(cases: Map<string, CaseState>) {
  let found = 0,
    buried = 0,
    closedWithProof = 0,
    falseCaught = 0,
    spoken = 0,
    patientVoice = 0,
    silent = 0;
  const lateDays: number[] = [];
  for (const s of cases.values()) {
    found += s.tasks.length;
    closedWithProof += s.tasks.filter((t) => t.outcome === "verified" && t.evidence.some((e) => e.supports === "completion")).length;
    falseCaught += s.tasks.filter((t) => t.evidence.some((e) => e.supports === "against")).length;
    spoken += s.tasks.filter((t) => /^said in the visit/i.test(t.title)).length;
    patientVoice += s.barriers.filter((b) => b.provenance === "patient_reported").length;
    silent += s.tasks.filter((t) => t.outcome === "verified" && !s.actions.some((a) => a.taskId === t.id)).length;
    for (const t of s.tasks) {
      if (t.due.state !== "overdue") continue;
      const w = dueWindow(t.due.timing);
      if (w) lateDays.push(relDays(w.end, s.asOf));
    }
  }
  // Same definition as Open loops: a follow-up a report recommended, tracked from the report.
  const asOf = (cases.values().next().value as CaseState | undefined)?.asOf ?? new Date().toISOString();
  const fromReports = orderLoops(cases, asOf).filter((l) => l.source === "report");
  buried = fromReports.length;
  const buriedOpen = fromReports.filter((l) => l.status === "waiting" && !l.steps.ordered).length;
  lateDays.sort((a, b) => a - b);
  const medianLate = lateDays.length ? lateDays[Math.floor(lateDays.length / 2)] : 0;
  return { patients: cases.size, found, buried, buriedOpen, closedWithProof, falseCaught, spoken, patientVoice, silent, medianLate, overdue: lateDays.length };
}

export function Impact() {
  const cases = useAllCases();
  if (!cases) return <Skeleton className="mb-3 h-[132px]" />;
  const m = impactOf(cases);
  const tiles: { icon: typeof Timer; n: number; label: string; hint: string; tone: Tone; wide?: boolean }[] = [
    { icon: FileSearch, n: m.buried, label: "Buried recommendations found", hint: `follow-ups a report recommended; ${m.buriedOpen} still never ordered`, tone: "violet", wide: true },
    { icon: ShieldCheck, n: m.closedWithProof, label: "Verified with proof", hint: "evidence found, then a clinician verified", tone: "emerald" },
    { icon: EyeOff, n: m.silent, label: "Closed with no alert", hint: "nobody was bothered", tone: "teal" },
    { icon: MessageSquareWarning, n: m.falseCaught, label: "False completions caught", hint: "a visit that wasn't the follow-up", tone: "orange" },
    { icon: Megaphone, n: m.spoken, label: "Said, never ordered", hint: m.spoken ? "promises caught from visit talk" : "play the sample in Visit mode to catch one", tone: "sky" },
    { icon: Timer, n: m.medianLate, label: "Median days overdue when caught", hint: m.overdue ? `${m.overdue} overdue follow-ups across ${m.patients} patients` : "nothing is overdue right now", tone: "rose" },
  ];
  return (
    <section data-tour="impact" className="card mb-3 overflow-hidden">
      <div className="card-head">
        Impact across {m.patients} patients <span className="font-normal text-ink-3">counted live from the case data</span>
      </div>
      <div className="grid grid-cols-2 gap-px bg-[var(--line)] md:grid-cols-4 lg:grid-cols-7">
        <div className="col-span-2 flex flex-col justify-center bg-white px-4 py-3 lg:col-span-1">
          <div className="text-[30px] leading-none font-semibold tracking-tight">
            <CountUp value={m.found} />
          </div>
          <div className="mt-1 text-[12px] font-medium">follow-ups tracked</div>
          <div className="text-[11px] text-ink-4">each one tied to a source passage</div>
        </div>
        {tiles.map((t, i) => (
          <div key={t.label} className={`fade-up bg-white px-4 py-3 ${t.wide ? "" : ""}`} style={{ animationDelay: `${i * 50}ms` }}>
            <div className="mb-1 flex items-center gap-1.5">
              <span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${TONE_VAR[t.tone]} 12%, white)`, color: TONE_VAR[t.tone] } as CSSProperties}>
                <t.icon size={13} />
              </span>
              <span className="stat-num text-[24px] leading-none">
                <CountUp value={t.n} />
              </span>
            </div>
            <div className="text-[12px] leading-tight font-medium">{t.label}</div>
            <div className="mt-0.5 text-[11px] leading-tight text-ink-4">{t.hint}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
