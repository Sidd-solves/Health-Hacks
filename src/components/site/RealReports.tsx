"use client";
/**
 * "Tested on real reports": the follow-up finder's first run on 100 real, de-identified hospital
 * radiology reports (Indiana University / Open-i). Numbers come from the published results, so the
 * home page, the problem page and Quality always agree. Worded exactly: found, not "validated".
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { animate, stagger } from "animejs";
import { ArrowRight, FileSearch, Hospital, Quote } from "lucide-react";

type Run = { summary?: { read: number; withFollowUp: number; withTiming: number }; results?: { uid: string; group: string; recommendations: { recommendation?: string }[] }[] };

// The published first run (evals/openi-results.json); used until the live numbers load.
const FALLBACK = { read: 100, withFollowUp: 36, withTiming: 14, missed: 1, quote: "This may represent a vascular structure or enlarged lymph node and could be evaluated further with chest CT.", uid: "1682" };

function Count({ to, run, c }: { to: number; run: boolean; c: string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) return;
    const o = { n: 0 };
    const a = animate(o, { n: to, duration: 1600, ease: "outExpo", onUpdate: () => setV(Math.round(o.n)) });
    return () => void a.pause();
  }, [to, run]);
  return (
    <span className="tabular-nums" style={{ color: c }}>
      {v}
    </span>
  );
}

export function RealReports({ compact = false }: { compact?: boolean }) {
  const [d, setD] = useState(FALLBACK);
  const [seen, setSeen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/api/evals/real-reports")
      .then((r) => r.json())
      .then((j: Run) => {
        if (!j.summary || !j.results) return;
        const hit = j.results.find((x) => x.group === "random rest" && x.recommendations.length);
        setD({
          read: j.summary.read,
          withFollowUp: j.summary.withFollowUp,
          withTiming: j.summary.withTiming,
          missed: j.results.filter((x) => x.group === "random rest" && x.recommendations.length).length,
          quote: hit?.recommendations[0]?.recommendation ?? FALLBACK.quote,
          uid: hit?.uid ?? FALLBACK.uid,
        });
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        setSeen(true);
        animate(el.querySelectorAll("[data-rise]"), { opacity: [0, 1], translateY: [28, 0], delay: stagger(110), duration: 1000, ease: "outExpo" });
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const stats = [
    { n: d.read, k: "real hospital radiology reports read", c: "#4cc9ff" },
    { n: d.withFollowUp, k: "recommended follow-ups found, in the report's own words", c: "#ffb547" },
    { n: d.withTiming, k: "with the timing pulled out (“6 weeks”, “6 months”)", c: "#2de2c3" },
    { n: d.missed, k: "a keyword search missed. CareThread didn't", c: "#a08cff" },
  ];
  return (
    <div ref={ref} className="mx-auto max-w-[1180px]">
      <div data-rise style={{ opacity: 0 }} className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.18em] text-[#3be48b]">
        <Hospital size={13} /> TESTED ON REAL HOSPITAL DATA
      </div>
      <h2 data-rise style={{ opacity: 0 }} className={`mt-4 max-w-[900px] font-semibold tracking-[-0.04em] leading-[0.98] text-[#eef2ff] ${compact ? "text-[clamp(30px,4.2vw,56px)]" : "text-[clamp(34px,5vw,72px)]"}`}>
        Not just our own cases. <span className="text-[#3be48b]">{d.read} real hospital reports.</span>
      </h2>
      <p data-rise style={{ opacity: 0 }} className="mt-4 max-w-[640px] text-[15px] leading-relaxed text-[#9aa6c8]">
        We ran CareThread on real, de-identified chest X-ray reports from Indiana University hospitals, written by real radiologists for real patients, with every name removed.
      </p>
      <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.k} data-rise style={{ opacity: 0, "--c": s.c } as CSSProperties} className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition-transform duration-500 hover:-translate-y-1">
            <span className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full blur-3xl" style={{ background: s.c, opacity: 0.18 }} />
            <div className="text-[clamp(40px,4.6vw,60px)] leading-none font-semibold tracking-[-0.04em]">
              <Count to={s.n} run={seen} c={s.c} />
            </div>
            <div className="mt-2 text-[13px] leading-snug text-[#c7d0ea]">{s.k}</div>
          </div>
        ))}
      </div>
      <div data-rise style={{ opacity: 0 }} className="mt-3 grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl border border-[#a08cff]/30 bg-[#a08cff]/[0.06] p-5">
          <Quote size={18} className="text-[#a08cff]" />
          <p className="mt-2 text-[clamp(17px,1.8vw,22px)] leading-snug font-medium tracking-tight text-[#eef2ff]">&ldquo;{d.quote}&rdquo;</p>
          <p className="mt-2 text-[12.5px] text-[#9aa6c8]">
            Real report #{d.uid}. No &ldquo;recommend&rdquo;, no &ldquo;follow-up&rdquo;: a keyword search walked right past it. CareThread flagged it as a follow-up to track.
          </p>
        </div>
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-[12px] leading-relaxed text-[#7c87b3]">
          <div className="flex gap-2">
            <FileSearch size={15} className="mt-0.5 shrink-0 text-[#4cc9ff]" />
            <span>
              First live run, one AI step per report, quoted exactly. Not an accuracy score yet: that needs the right answers marked by someone who isn&apos;t tuning CareThread. Single reports, not clinical validation.
            </span>
          </div>
          <span className="text-[11px] text-[#5d6890]">Source: Indiana University chest X-ray collection (Open-i; Demner-Fushman et al., JAMIA 2016), CC BY-ND 4.0, used unmodified with credit.</span>
          <a href="/app/quality#real-reports" className="group inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-[#eef2ff]">
            See every result <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
