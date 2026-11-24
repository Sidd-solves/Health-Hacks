"use client";

import { animate, createTimeline, stagger } from "animejs";
import { Activity, CalendarX2, Car, FileText, Microscope, ScanLine, Sparkles, UserRound } from "lucide-react";
import { useEffect, useRef } from "react";
import { useNow } from "./motion";

const RECOMMENDED = new Date("2026-03-09T15:40:00Z").getTime();

const ROWS = [
  { icon: FileText, c: "var(--violet)", tag: "Concern", text: "Evaluate for pneumonia", note: "Visit note · Mar 2" },
  { icon: ScanLine, c: "var(--sky)", tag: "Test", text: "CT chest ordered", note: "Linked to concern" },
  { icon: Microscope, c: "var(--teal)", tag: "Result", text: "No consolidation", note: "CT report · Mar 9" },
  { icon: Sparkles, c: "var(--amber)", tag: "Incidental", text: "8 mm nodule · follow-up CT in 6–12 mo", note: "Buried mid-report" },
  { icon: CalendarX2, c: "var(--rose)", tag: "Not a match", text: "Ortho visit, knee pain", note: "Doesn't close the CT" },
  { icon: Car, c: "var(--orange)", tag: "Barrier", text: "“No ride to the scan”", note: "Patient message" },
];

function pad(n: number) {
  return String(Math.floor(n)).padStart(2, "0");
}

export default function CasePreview() {
  const root = useRef<HTMLDivElement>(null);
  const now = useNow();
  const ms = now === null ? 0 : Math.max(0, now - RECOMMENDED);
  const d = ms / 864e5;
  const h = (ms / 36e5) % 24;
  const m = (ms / 6e4) % 60;
  const s = (ms / 1e3) % 60;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const rows = el.querySelectorAll<HTMLElement>("[data-row]");
    const links = el.querySelectorAll<SVGPathElement>("[data-link]");
    const strike = el.querySelector<HTMLElement>("[data-strike]");
    const status = el.querySelector<HTMLElement>("[data-status]");

    animate(el, { opacity: [0, 1], translateY: [40, 0], rotateX: [18, 0], duration: 1600, delay: 900, ease: "outExpo" });

    const tl = createTimeline({ loop: true, loopDelay: 2600, delay: 1500 });
    tl.add(rows, { opacity: [0, 1], translateX: [26, 0], filter: ["blur(6px)", "blur(0px)"], duration: 700, delay: stagger(420), ease: "outExpo" })
      .add(links, { strokeDashoffset: [40, 0], opacity: [0, 1], duration: 500, delay: stagger(420) }, 300)
      .add(rows[3], { scale: [1, 1.04, 1], duration: 900, ease: "inOutSine" }, "-=600")
      .add(strike!, { scaleX: [0, 1], duration: 600, ease: "inOutQuart" }, "-=200")
      .add(status!, { opacity: [0, 1], scale: [0.8, 1], duration: 800, ease: "outElastic(1, .6)" }, "-=100")
      .add([...rows, ...links, strike!, status!], { opacity: 0, duration: 600, delay: 3800, ease: "inQuad" })
      .add(strike!, { scaleX: 0, duration: 1 });
    return () => {
      tl.revert();
    };
  }, []);

  return (
    <div ref={root} className="beam glass relative w-full max-w-[440px] rounded-2xl p-3.5 opacity-0" style={{ ["--c" as string]: "var(--amber)", perspective: 900 }}>
      <div className="flex items-center gap-1.5 border-b border-white/5 pb-2.5">
        <span className="h-2 w-2 rounded-full bg-rose/80" />
        <span className="h-2 w-2 rounded-full bg-amber/80" />
        <span className="h-2 w-2 rounded-full bg-emerald/80" />
        <span className="mono ml-2 truncate text-[10.5px] text-ink-3">carethread · reconstructing case</span>
        <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-emerald">
          <Activity size={11} /> live
        </span>
      </div>

      <div className="flex items-center gap-2.5 py-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-full tint" style={{ ["--c" as string]: "var(--violet)" }}>
          <UserRound size={15} className="text-violet" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[13px] font-semibold">Rosa Delgado</div>
          <div className="text-[10.5px] text-ink-3">Fictional patient · 6 records · 3 sources</div>
        </div>
      </div>

      <div className="relative space-y-1.5">
        <svg className="pointer-events-none absolute left-[15px] top-0 h-full w-3" aria-hidden>
          {ROWS.slice(0, -1).map((_, i) => (
            <path key={i} data-link d={`M6 ${i * 40 + 30} L6 ${i * 40 + 48}`} stroke={ROWS[i + 1].c} strokeWidth="2" strokeDasharray="40" opacity="0" />
          ))}
        </svg>
        {ROWS.map((r, i) => (
          <div key={i} data-row className="relative flex h-[34px] items-center gap-2.5 rounded-lg px-1.5 opacity-0" style={{ ["--c" as string]: r.c }}>
            <span className="tint grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md">
              <r.icon size={12} style={{ color: r.c }} />
            </span>
            <div className="relative min-w-0 flex-1">
              <div className="truncate text-[12px] font-medium text-ink">{r.text}</div>
              <div className="truncate text-[10px] text-ink-3">{r.note}</div>
              {i === 4 && <span data-strike className="absolute left-0 top-[8px] h-px w-[150px] origin-left scale-x-0 bg-rose" />}
            </div>
            <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide" style={{ color: r.c, background: `color-mix(in oklab, ${r.c} 14%, transparent)` }}>
              {r.tag}
            </span>
          </div>
        ))}
      </div>

      <div data-status className="tint mt-3 rounded-xl p-2.5 opacity-0" style={{ ["--c" as string]: "var(--amber)" }}>
        <div className="flex items-center justify-between">
          <span className="label" style={{ color: "var(--amber)" }}>Follow-up CT · still open</span>
          <span className="flex items-center gap-1.5 text-[10px] font-semibold text-amber">
            <span className="pulse-dot" style={{ ["--c" as string]: "var(--amber)", width: 6, height: 6 }} />
            Owner not confirmed
          </span>
        </div>
        <div className="mono mt-1 flex items-baseline gap-1 text-[22px] font-semibold tabular-nums tracking-tight text-ink">
          {Math.floor(d)}
          <span className="text-[11px] text-ink-3">d</span>
          {pad(h)}
          <span className="text-[11px] text-ink-3">h</span>
          {pad(m)}
          <span className="text-[11px] text-ink-3">m</span>
          <span className="text-amber">{pad(s)}</span>
          <span className="text-[11px] text-ink-3">s</span>
        </div>
        <div className="text-[10.5px] text-ink-3">since the radiologist recommended it</div>
      </div>
    </div>
  );
}
