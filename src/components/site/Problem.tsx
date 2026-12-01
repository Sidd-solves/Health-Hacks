"use client";
import { animate, createTimeline, stagger } from "animejs";
import { ArrowRight, BellRing, Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Count, Reveal, SitePage } from "./SitePage";
import { RealReports } from "./RealReports";

/* ---------- scroll helpers ---------- */
/** 0→1 progress of a tall "scrub" section scrolling past. */
function useScrub<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        const r = el.getBoundingClientRect();
        const span = Math.max(1, r.height - window.innerHeight);
        const v = Math.min(1, Math.max(0, -r.top / span));
        setP((old) => (Math.abs(old - v) > 0.001 ? v : old));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return [ref, p] as const;
}

function useSeen<T extends HTMLElement>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

const Kicker = ({ c, children }: { c: string; children: ReactNode }) => (
  <div className="font-mono text-[11px] tracking-[0.18em]" style={{ color: c }}>
    {children}
  </div>
);
const Source = ({ children }: { children: ReactNode }) => <div className="mt-4 font-mono text-[10.5px] tracking-[0.08em] text-[#5d6a90]">SOURCE · {children}</div>;

/* ---------- 0 · live counter ---------- */
const PER_SECOND = 12_000_000 / (365 * 24 * 3600); // Singh 2014: ~12 million outpatient diagnostic errors a year
function LiveCounter() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    const id = setInterval(() => setN(((performance.now() - t0) / 1000) * PER_SECOND), 100);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="mt-12 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-white/10 pt-6">
      <span className="font-mono text-[clamp(40px,6vw,72px)] leading-none font-semibold tracking-tight text-[#ff5c7a] tabular-nums">{Math.floor(n)}</span>
      <span className="max-w-[460px] text-[15px] leading-snug text-[#b9c2e6]">
        Americans have had a diagnostic error in outpatient care since you opened this page.{" "}
        <span className="text-[#5d6a90]">Estimated at the published rate of 12 million a year (Singh et al., BMJ Quality &amp; Safety, 2014).</span>
      </span>
    </div>
  );
}

/* ---------- 1 · evidence: 65 patients ---------- */
const ORDER = Array.from({ length: 65 }, (_, i) => i)
  .sort((a, b) => ((a * 37) % 65) - ((b * 37) % 65))
  .slice(0, 46);
function SixtyFive() {
  const [ref, p] = useScrub<HTMLElement>();
  // 19 of 65 got the recommended follow-up. As you scroll, the other 46 go dark, one by one.
  const gone = Math.round(Math.min(1, Math.max(0, (p - 0.15) / 0.6)) * 46);
  const dark = new Set(ORDER.slice(0, gone));
  return (
    <section ref={ref} className="relative overflow-x-clip" style={{ height: "260vh" }}>
      <div className="sticky top-0 flex min-h-[100svh] items-center px-5 sm:px-8">
        <div className="mx-auto grid w-full max-w-[1180px] items-center gap-12 lg:grid-cols-2">
          <div>
            <Kicker c="#ffb547">EVIDENCE 01</Kicker>
            <p className="mt-5 text-[clamp(30px,4.4vw,58px)] leading-[1.02] font-semibold tracking-[-0.04em]">
              The radiologist wrote it down. <span className="text-[#ffb547]">Most patients never got it.</span>
            </p>
            <div className="mt-8 flex items-end gap-4">
              <span className="text-[clamp(64px,9vw,128px)] leading-none font-semibold tracking-[-0.05em] text-[#eef2ff] tabular-nums">{65 - gone}</span>
              <span className="pb-3 text-[18px] text-[#9aa6c8]">
                of 65 patients
                <br />
                {gone < 46 ? "keep scrolling…" : "got the follow-up their report recommended."}
              </span>
            </div>
            <Source>Blagev et al., Journal of the American College of Radiology, 2014 · incidental lung nodules on ED chest CT</Source>
          </div>
          <div className="grid grid-cols-[repeat(13,minmax(0,1fr))] gap-2.5" role="img" aria-label="65 patients; 19 received the recommended follow-up, 46 did not">
            {Array.from({ length: 65 }, (_, i) => (
              <span
                key={i}
                className="aspect-square rounded-full transition-all duration-700"
                style={{ background: dark.has(i) ? "rgba(160,180,255,.08)" : "#ffb547", boxShadow: dark.has(i) ? "none" : "0 0 14px rgba(255,181,71,.55)", transform: dark.has(i) ? "scale(.55)" : "scale(1)" }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 2 · evidence: seen, then nothing ---------- */
function SeenNothing() {
  const [ref, seen] = useSeen<HTMLDivElement>(0.4);
  const card = useRef<HTMLDivElement>(null);
  const tick = useRef<HTMLDivElement>(null);
  const after = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!seen) return;
    const tl = createTimeline({ defaults: { ease: "outExpo" } });
    tl.add(card.current!, { translateY: [-40, 0], opacity: [0, 1], duration: 700 })
      .add(card.current!, { scale: [1, 1.03, 1], duration: 400 }, "+=500")
      .add(tick.current!, { opacity: [0, 1], scale: [0.4, 1], duration: 500, ease: "outBack(3)" }, "-=200")
      .add(card.current!, { translateX: [0, 420], opacity: [1, 0], duration: 800, ease: "inExpo" }, "+=900")
      .add(after.current!, { opacity: [0, 1], translateY: [16, 0], duration: 900 }, "+=200");
    return () => void tl.pause();
  }, [seen]);
  return (
    <section className="px-5 py-[16vh] sm:px-8">
      <div ref={ref} className="mx-auto grid max-w-[1180px] items-center gap-12 lg:grid-cols-2">
        <div>
          <Kicker c="#4cc9ff">EVIDENCE 02</Kicker>
          <p className="mt-5 text-[clamp(30px,4.4vw,58px)] leading-[1.02] font-semibold tracking-[-0.04em]">
            Sending an alert <span className="text-[#4cc9ff]">isn&apos;t the same</span> as someone acting on it.
          </p>
          <p className="mt-6 text-[18px] text-[#b9c2e6]">
            <b className="text-[clamp(28px,3vw,40px)] text-[#eef2ff]">
              <Count to={7.7} decimals={1} suffix="%" />
            </b>{" "}
            of critical imaging alerts had no timely follow-up. Alerts that were opened did no better.
          </p>
          <Source>Singh et al., Archives of Internal Medicine, 2009</Source>
        </div>
        <div className="relative h-[260px] overflow-hidden">
          <div ref={card} className="absolute top-10 right-0 left-0 mx-auto w-full max-w-[380px] rounded-2xl border border-white/15 bg-[#111a38]/90 p-4 opacity-0 shadow-2xl backdrop-blur">
            <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.1em] text-[#ff5c7a]">
              <BellRing size={14} /> CRITICAL RESULT ALERT
            </div>
            <div className="mt-2 text-[15px] text-[#eef2ff]">CT chest: new 8 mm nodule. Follow-up recommended.</div>
            <div ref={tick} className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#3be48b]/15 px-2.5 py-1 text-[12px] font-medium text-[#3be48b] opacity-0">
              <Check size={13} /> Seen 9:42 AM
            </div>
          </div>
          <div ref={after} className="absolute inset-x-0 bottom-6 text-center opacity-0">
            <div className="font-mono text-[11px] tracking-[0.16em] text-[#5d6a90]">ACTIONS TAKEN</div>
            <div className="mt-1 text-[72px] leading-none font-semibold tracking-tight text-[#eef2ff]">0</div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 3 · one person: 226 days ---------- */
const DAYS = [
  { d: 0, t: "CT finds an 8 mm spot. “Follow-up CT in 6–12 months.”" },
  { d: 1, t: "Discharged, relieved. The sentence goes into her chart." },
  { d: 72, t: "A knee appointment. The chart now says “seen.”" },
  { d: 160, t: "Her daughter, her only ride, moves away." },
  { d: 190, t: "“I have no way to get there.” The message sits unread." },
  { d: 226, t: "Today. Nobody has booked the scan." },
];
function Rosa() {
  const [ref, p] = useScrub<HTMLElement>();
  const day = Math.round(Math.min(1, p / 0.9) * 226);
  const date = new Date(Date.UTC(2026, 2, 9 + day));
  return (
    <section ref={ref} className="relative overflow-x-clip bg-[#0a1024]" style={{ height: "380vh" }}>
      <div className="sticky top-0 flex min-h-[100svh] items-center px-5 sm:px-8">
        <div className="mx-auto grid w-full max-w-[1180px] gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div>
            <Kicker c="#ff5c7a">ONE PERSON · FICTIONAL, BUILT FROM REAL PATTERNS</Kicker>
            <div className="mt-6 font-mono text-[13px] tracking-[0.14em] text-[#7c87b3]">{date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).toUpperCase()}</div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="text-[clamp(80px,12vw,168px)] leading-[0.85] font-semibold tracking-[-0.06em] tabular-nums" style={{ color: day >= 190 ? "#ff5c7a" : "#eef2ff", transition: "color .6s" }}>
                {day}
              </span>
              <span className="text-[20px] text-[#9aa6c8]">days</span>
            </div>
            <p className="mt-4 text-[18px] text-[#b9c2e6]">since Rosa&apos;s report asked for one more scan.</p>
            <div className="mt-6 h-1.5 w-full max-w-[420px] overflow-hidden rounded-full bg-white/10">
              <div className="h-full origin-left rounded-full bg-gradient-to-r from-[#4cc9ff] via-[#ffb547] to-[#ff5c7a]" style={{ transform: `scaleX(${day / 226})` }} />
            </div>
          </div>
          <ol className="flex flex-col gap-4" aria-live="polite">
            {DAYS.map((x) => {
              const on = x.d <= day;
              const last = x.d === 226;
              return (
                <li key={x.d} className="flex items-start gap-4 transition-all duration-700" style={{ opacity: on ? 1 : 0.08, transform: on ? "none" : "translateX(24px)", filter: on ? "none" : "blur(3px)" }}>
                  <span className="w-16 shrink-0 pt-1 text-right font-mono text-[11px] text-[#5d6a90]">DAY {x.d}</span>
                  <span className={`text-[clamp(17px,1.6vw,21px)] leading-snug ${last ? "font-semibold text-[#ff5c7a]" : "text-[#dfe4f7]"}`}>{x.t}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ---------- 4 · the thread falls between people ---------- */
const HANDS = [
  { who: "Radiologist", why: "writes it in paragraph three" },
  { who: "ER doctor", why: "reads the part about pneumonia" },
  { who: "Primary care", why: "assumes the specialist has it" },
  { who: "Specialist", why: "assumes primary care has it" },
  { who: "Inbox", why: "one message among hundreds" },
  { who: "Patient", why: "no ride, and a letter she didn't understand" },
];
function Thread() {
  const [ref, p] = useScrub<HTMLElement>();
  const k = Math.min(1, Math.max(0, (p - 0.05) / 0.85));
  const W = 1000;
  const xs = HANDS.map((_, i) => 60 + (i * (W - 120)) / (HANDS.length - 1));
  // a hand-drawn-feeling thread: smooth curves between people, sagging lower each time
  const pts = xs.map((x, i) => [x, i % 2 ? 150 : 100] as const);
  const path = pts.map(([x, y], i) => (i ? `S ${x - 60} ${y + (i % 2 ? 30 : -30)}, ${x} ${y}` : `M ${x} ${y}`)).join(" ");
  const reached = Math.floor(k * (HANDS.length - 1) + 0.0001);
  return (
    <section ref={ref} className="relative overflow-x-clip" style={{ height: "300vh" }}>
      <div className="sticky top-0 flex min-h-[100svh] flex-col justify-center px-5 sm:px-8">
        <div className="mx-auto w-full max-w-[1180px]">
          <Kicker c="#a08cff">WHY IT HAPPENS</Kicker>
          <p className="mt-5 max-w-[820px] text-[clamp(30px,4.4vw,58px)] leading-[1.02] font-semibold tracking-[-0.04em]">
            Nobody drops it. <span className="text-[#a08cff]">It falls between people.</span>
          </p>
          <svg viewBox={`0 0 ${W} 230`} className="mt-10 w-full overflow-visible" role="img" aria-label="A follow-up passing between six people and getting lost">
            <defs>
              <linearGradient id="thr" x1="0" x2="1">
                <stop offset="0" stopColor="#4cc9ff" />
                <stop offset=".6" stopColor="#ffb547" />
                <stop offset="1" stopColor="#ff5c7a" />
              </linearGradient>
            </defs>
            <path d={path} fill="none" stroke="rgba(160,180,255,.14)" strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" />
            <path d={path} fill="none" stroke="url(#thr)" strokeWidth="3.5" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - k} />
            {pts.map(([x, y], i) => {
              const on = i <= reached;
              const end = i === HANDS.length - 1;
              return (
                <g key={HANDS[i].who} style={{ transition: "opacity .5s", opacity: on ? 1 : 0.3 }}>
                  {on && end && <circle cx={x} cy={y} r={26} fill="none" stroke="#ff5c7a" strokeOpacity=".5" className="thread-ping" />}
                  <circle cx={x} cy={y} r={on ? 10 : 6} fill={on ? (end ? "#ff5c7a" : "#eef2ff") : "#2a3350"} style={{ transition: "r .4s, fill .4s" }} />
                  <text x={x} y={i % 2 ? y + 44 : y - 26} textAnchor="middle" fill="#eef2ff" fontSize="19" fontWeight="600">
                    {HANDS[i].who}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            {HANDS.map((h, i) => (
              <div key={h.who} className="text-[14px] leading-snug transition-all duration-500" style={{ opacity: i <= reached ? 1 : 0.15, transform: i <= reached ? "none" : "translateY(8px)" }}>
                <span className="font-mono text-[10.5px] text-[#5d6a90]">0{i + 1}</span>
                <div className="text-[#c7d0ea]">{h.why}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 5 · scale you can picture ---------- */
function Stadium() {
  const [ref, seen] = useSeen<HTMLDivElement>(0.3);
  const seats = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!seen || !seats.current) return;
    const a = animate(seats.current.children, { opacity: [0, 1], scale: [0.2, 1], delay: stagger(5, { grid: [40, 12], from: "center" }), duration: 500, ease: "outExpo" });
    return () => void a.pause();
  }, [seen]);
  return (
    <section className="px-5 py-[16vh] sm:px-8">
      <div ref={ref} className="mx-auto max-w-[1180px] text-center">
        <Kicker c="#ff8a3d">EVIDENCE 03</Kicker>
        <div className="mt-6 text-[clamp(64px,11vw,160px)] leading-none font-semibold tracking-[-0.06em] text-[#eef2ff]">
          <Count to={795000} />
        </div>
        <p className="mx-auto mt-4 max-w-[640px] text-[clamp(18px,2vw,24px)] leading-snug text-[#c7d0ea]">Americans each year are estimated to die or be permanently disabled after a diagnostic error.</p>
        <div ref={seats} className="mx-auto mt-10 grid max-w-[720px] grid-cols-[repeat(40,minmax(0,1fr))] gap-[3px]" aria-hidden>
          {Array.from({ length: 480 }, (_, i) => (
            <span key={i} className="aspect-square rounded-[2px]" style={{ opacity: 0, background: i % 7 === 0 ? "#ff5c7a" : "#ff8a3d" }} />
          ))}
        </div>
        <p className="mt-6 text-[18px] text-[#9aa6c8]">Enough to fill a 70,000-seat stadium about every 32 days.</p>
        <Source>Newman-Toker et al., BMJ Quality &amp; Safety, 2024 · the stadium comparison is our arithmetic</Source>
      </div>
    </section>
  );
}

/* ---------- 6 · who carries it ---------- */
function Carries() {
  const lines = [
    ["The patient", "finds out late. Or never."],
    ["The family", "asks one question for years: why didn't anyone call?"],
    ["The clinician", "did everything right, and still carries it."],
  ];
  return (
    <section className="bg-[#0a1024] px-5 py-[18vh] sm:px-8">
      <div className="mx-auto flex max-w-[980px] flex-col gap-14">
        {lines.map(([who, what], i) => (
          <Reveal key={who} delay={i * 80}>
            <p className="text-[clamp(28px,4vw,52px)] leading-[1.05] font-semibold tracking-[-0.035em]">
              {who} <span className="text-[#7c87b3]">{what}</span>
            </p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function ProblemPage() {
  return (
    <SitePage>
      <section className="mx-auto max-w-[1080px] px-5 pt-[10vh] pb-[12vh] sm:px-8">
        <Reveal>
          <Kicker c="#ff5c7a">THE PROBLEM</Kicker>
          <h1 className="mt-5 text-[clamp(40px,7vw,96px)] leading-[0.96] font-semibold tracking-[-0.05em]">
            Somewhere right now, a test result is waiting for someone <span className="font-serif font-normal text-[#ffb547] italic">who will never read it.</span>
          </h1>
        </Reveal>
        <Reveal delay={250}>
          <LiveCounter />
        </Reveal>
      </section>
      <SixtyFive />
      <SeenNothing />
      <Rosa />
      <Thread />
      <Stadium />
      <Carries />
      <section className="border-y border-white/5 bg-[#0a1024] px-5 py-[16vh] sm:px-8">
        <RealReports compact />
      </section>
      <section className="mx-auto max-w-[900px] px-5 py-[16vh] text-center sm:px-8">
        <Reveal>
          <p className="text-[clamp(32px,5vw,64px)] leading-[1.02] font-semibold tracking-[-0.04em]">
            The answer was always in the record. <span className="text-[#3be48b]">Someone just had to read it.</span>
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <a href="/features" className="group flex h-12 items-center gap-2 rounded-full bg-[#eef2ff] px-6 text-[15px] font-semibold text-[#0a0f1f] transition-transform hover:scale-[1.03]">
              See what CareThread does <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
            </a>
            <a href="/app/scan" className="flex h-12 items-center rounded-full border border-white/20 px-6 text-[15px] font-medium transition-colors hover:bg-white/5">
              Find the lost patients
            </a>
          </div>
        </Reveal>
      </section>
    </SitePage>
  );
}
