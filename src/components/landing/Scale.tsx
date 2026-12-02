"use client";
import { ArrowUpRight, Mic, Radar } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { generateCohort } from "@/ui/scan/cohort";
import { isOpen, scanPatient, summarize } from "@/ui/scan/scanner";

const N = 240;
const COLORS = { lost: "#ff5c7a", late: "#ff8a3d", open: "#ffb547", closed: "#3be48b", waiting: "#4cc9ff", clear: "#33405f" };

/** Landing chapter: the same scanner the app uses, run live on a small fictional population. */
export function Scale() {
  const box = useRef<HTMLDivElement>(null);
  const [cells, setCells] = useState<string[]>([]);
  const [shown, setShown] = useState(0);
  const [stat, setStat] = useState<{ lost: number; overYear: number; total: number } | null>(null);

  useEffect(() => {
    const el = box.current!;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const today = "2026-10-21";
        const pts = generateCohort(N, today, 3);
        const finds = pts.flatMap((p) => scanPatient(p, today));
        const by = new Map<string, typeof finds>();
        finds.forEach((f) => by.set(f.patientId, [...(by.get(f.patientId) ?? []), f]));
        const cs = pts.map((p) => {
          const fs = by.get(p.id) ?? [];
          const o = fs.filter(isOpen);
          if (o.some((f) => (f.daysLate ?? 0) > 365)) return COLORS.lost;
          if (o.some((f) => f.status === "overdue")) return COLORS.late;
          if (o.length) return COLORS.open;
          if (fs.some((f) => f.status === "not_due")) return COLORS.waiting;
          if (fs.some((f) => f.status.startsWith("closed") || f.status === "declined")) return COLORS.closed;
          return COLORS.clear;
        });
        const s = summarize(pts, finds);
        setCells(cs);
        setStat({ lost: s.lostPatients, overYear: s.overYear, total: N });
        const t0 = performance.now();
        const tick = () => {
          const k = Math.min(1, (performance.now() - t0) / 3200);
          setShown(Math.round(k * N));
          if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const done = shown >= N && stat;
  return (
    <section className="relative px-5 py-[16vh] sm:px-12" style={{ background: "linear-gradient(to bottom, transparent, rgba(5,8,18,0.94) 12%, rgba(5,8,18,0.94) 88%, transparent)" }}>
      <div className="mx-auto max-w-[1240px]">
        <div className="font-mono text-[10.5px] tracking-[0.16em] text-[#ff5c7a]">AT SCALE · FIND THE FOLLOW-UPS THAT SLIPPED</div>
        <h2 className="mt-4 max-w-[860px] text-[clamp(34px,4.6vw,64px)] leading-[0.98] font-semibold tracking-[-0.04em] text-[#eef2ff]">Rosa wasn&apos;t the only one.</h2>
        <p className="mt-4 max-w-[640px] text-[16px] leading-relaxed text-[#9aa6c8]">Point CareThread at a whole population. It reads each patient&apos;s records and lists the unfinished follow-ups it detects, each with the sentence that proves it.</p>

        <div className="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div ref={box} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-sm">
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] tracking-[0.12em] text-[#9aa6c8]">
              <Radar size={14} className="text-[#4cc9ff]" /> LOST PATIENTS SCAN · {N} FICTIONAL PATIENTS
              <span className="ml-auto tabular-nums">
                {shown}/{N}
              </span>
            </div>
            <div className="grid gap-[3px]" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }} aria-hidden>
              {Array.from({ length: N }, (_, i) => (
                <span key={i} className="aspect-square rounded-[3px] transition-[background,transform] duration-300" style={{ background: i < shown && cells[i] ? cells[i] : "rgba(160,180,255,0.08)", transform: i < shown ? "scale(1)" : "scale(0.7)" }} />
              ))}
            </div>
            <div className="mt-4 min-h-[56px]">
              {done ? (
                <div className="text-[clamp(20px,2.2vw,28px)] leading-tight font-semibold tracking-tight text-[#eef2ff]">
                  <span className="text-[#ff8a3d]">{stat.lost}</span> of {stat.total} patients have a follow-up nobody finished.{" "}
                  <span className="text-[#ff5c7a]">{stat.overYear}</span> are more than a year late.
                </div>
              ) : (
                <div className="font-mono text-[12px] tracking-[0.12em] text-[#4a5679]">READING RECORDS…</div>
              )}
            </div>
            <a href="/app/scan" className="group mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#eef2ff] px-4 text-[13.5px] font-semibold text-[#0a0f1f] transition-transform hover:scale-[1.03]">
              Run it on 1,000 patients <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </a>
          </div>

          <div className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-sm">
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] tracking-[0.12em] text-[#9aa6c8]">
              <Mic size={14} className="text-[#a08cff]" /> VISIT MODE · SAID, BUT NEVER ORDERED
            </div>
            <div className="flex flex-col gap-2 text-[14px]">
              <div className="rounded-lg bg-white/[0.05] p-3 text-[#c7d0ea]">
                <span className="font-mono text-[10.5px] text-[#4a5679]">03:05 · DOCTOR</span>
                <br />
                “I also want to get an MRI of your right shoulder.”
              </div>
              <div className="rounded-lg bg-white/[0.05] p-3 text-[#c7d0ea]">
                <span className="font-mono text-[10.5px] text-[#4a5679]">WRITTEN NOTE · ORDERS</span>
                <br />
                Physical therapy referral. <span className="text-[#4a5679]">No MRI.</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[#ff5c7a]/40 bg-[#ff5c7a]/10 p-3 text-[#ffd1da]">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff5c7a]" /> Said in the visit, never ordered: MRI right shoulder
              </div>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#9aa6c8]">CareThread compares what was said with what was written, and flags the promise that never became an order.</p>
            <a href="/app/visit" className="group mt-auto inline-flex h-10 w-fit items-center gap-2 rounded-full border border-white/15 px-4 text-[13.5px] font-medium text-[#eef2ff] transition-colors hover:bg-white/5">
              Play a sample visit <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
