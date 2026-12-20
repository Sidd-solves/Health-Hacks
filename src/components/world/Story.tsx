"use client";

import { animate, stagger } from "animejs";
import { ArrowUp, BadgeCheck, Beaker, Database, FlaskConical, FolderInput, Gauge, ScanSearch, Send, Sparkles, UserCheck } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AIRuns, Amended, CaseMap, Cited, Contradiction, FalseCompletion, Restraint, TimeTravel } from "../landing/Features";
import { SceneAct, SceneGap, SceneIngest, SceneProve, SceneUnderstand } from "../landing/HowItWorks";
import { AlertSequence, DotGrid, PatientStrip, RangeBar, RingStat, Source } from "../landing/Problem";
import { Clinician, Coordinator, Matrix, Patient, ROLES, Supervisor } from "../landing/Roles";
import { CountUp } from "../landing/motion";
import { Scale } from "../landing/Scale";
import { Weave } from "../landing/Weave";
import { Beat, Kicker, Words } from "./Beats";
import { COLOR } from "./chapters";
import { W, clamp } from "./state";
import { RealReports } from "../site/RealReports";
import { FeaturesBand, GapAside } from "./Fillers";

const H1 = "font-semibold tracking-[-0.04em] leading-[0.98] text-[#eef2ff]";
const MONO = "font-mono text-[10.5px] tracking-[0.16em]";

/** A cinematic chapter: tall, sticky, the 3D world performs and captions ride on top. */
function Cinema({ id, vh, children }: { id: string; vh: number; children: ReactNode }) {
  return (
    <section data-ch={id} className="relative" style={{ height: `${vh}vh` }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">{children}</div>
    </section>
  );
}

function Panel({ children, className = "", c = "#4cc9ff" }: { children: ReactNode; className?: string; c?: string }) {
  return (
    <div className={`relative rounded-[14px] border border-white/[0.07] bg-[#070b18]/70 p-5 backdrop-blur-xl ${className}`} style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,.04), 0 30px 80px -40px ${c}55` }}>
      <span className="absolute left-0 top-5 h-6 w-[2px] rounded-full" style={{ background: c, boxShadow: `0 0 12px ${c}` }} />
      {children}
    </div>
  );
}

/* ================= 01 · HOOK ================= */
function Hook() {
  return (
    <Cinema id="hook" vh={330}>
      <Beat ch="hook" at={[-1, -0.9, 0.14, 0.24]} className="absolute inset-x-0 bottom-[14%] px-5 sm:bottom-[13%] sm:px-12">
        <Kicker color={COLOR.followup}>THE PROBLEM · ONE CASE</Kicker>
        <h1 className={`${H1} mt-4 text-[clamp(40px,8.4vw,112px)]`}>
          Her scan found <span className="font-serif italic font-normal text-[#ffb547]">something.</span>
          <br />
          <span className="text-[#ff5c7a]">Nobody told her.</span>
        </h1>
        <p className="mt-5 max-w-[520px] text-[15px] leading-relaxed text-[#9aa6c8]">
          Rosa went home relieved. The one sentence asking for a second scan sat in her chart for seven months. CareThread reads every record in her case, catches the sentence that was missed, and works with her care team until she gets the care she was promised.
        </p>
      </Beat>

      <Beat ch="hook" at={[0.32, 0.4, 0.62, 0.7]} className="absolute inset-x-5 bottom-[9%] sm:inset-x-auto sm:bottom-auto sm:right-14 sm:top-1/2 sm:w-[360px] sm:-translate-y-1/2">
        <div className={`${MONO} text-[#ffb547]`}>MAR 09 · CT CHEST · PARAGRAPH THREE</div>
        <p className="mt-3 text-[clamp(22px,2.4vw,32px)] font-semibold leading-[1.15] tracking-tight text-[#eef2ff]">
          The CT ruled out pneumonia. It also found an 8 mm lung nodule.
        </p>
        <p className="mt-3 font-mono text-[13px] leading-relaxed text-[#ffcf85]">&ldquo;Recommend follow-up chest CT in 6–12 months.&rdquo;</p>
      </Beat>

      <Beat ch="hook" at={[0.72, 0.8, 0.95, 1.02]} className="absolute inset-x-0 bottom-[6%] text-center">
        <p className={`${H1} text-[clamp(30px,4.6vw,64px)]`}>One line asked for a rescan.</p>
        <p className="mt-2 text-[15px] text-[#9aa6c8]">Nobody booked it. Nobody noticed.</p>
      </Beat>
    </Cinema>
  );
}

/* ================= 02 · SCATTER ================= */
function Scatter() {
  return (
    <Cinema id="scatter" vh={340}>
      <Beat ch="scatter" at={[0.04, 0.1, 0.24, 0.3]} className="absolute inset-x-0 top-[22%] px-5 text-center">
        <Kicker color="#9fb4d8">
          <span className="mx-auto">CH 02 · WHY IT GETS LOST</span>
        </Kicker>
        <p className={`${H1} mt-4 text-[clamp(32px,5.4vw,76px)]`}>Her care was split across three systems.</p>
      </Beat>
      <Beat ch="scatter" at={[0.5, 0.56, 0.7, 0.76]} className="absolute inset-x-0 bottom-[20%] px-5 text-center">
        <div className="mx-auto flex max-w-[720px] flex-wrap justify-center gap-x-8 gap-y-3">
          {[
            ["6", "records"],
            ["3", "systems"],
            ["4", "people"],
            ["1", "patient"],
          ].map(([n, l]) => (
            <div key={l} className="text-center">
              <div className="text-[clamp(40px,5vw,72px)] font-semibold leading-none tracking-[-0.04em] text-[#eef2ff]">{n}</div>
              <div className={`${MONO} mt-1 text-[#7c87b3]`}>{l.toUpperCase()}</div>
            </div>
          ))}
        </div>
      </Beat>
      <Beat ch="scatter" at={[0.8, 0.86, 0.97, 1.03]} className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-5 text-center">
        <p className={`${H1} text-[clamp(30px,4.8vw,68px)]`}>
          Each record was right.
          <br />
          <span className="text-[#7c87b3]">Nobody saw them together.</span>
        </p>
      </Beat>
    </Cinema>
  );
}

/* ================= 03 · THE GAP (content) ================= */
function Gap() {
  return (
    <section data-ch="gap" data-dim="0.5" className="relative px-5 py-[18vh] sm:px-12">
      <div className="mx-auto max-w-[1240px]">
        <div className="max-w-[640px]">
          <Kicker color={COLOR.missed}>CH 03 · HOW OFTEN THIS HAPPENS · PUBLISHED RESEARCH</Kicker>
          <h2 className={`${H1} mt-4 text-[clamp(34px,4.6vw,64px)]`}>
            Results get read. <span className="text-[#ff5c7a]">The follow-up gets lost.</span>
          </h2>
          <p className="mt-4 max-w-[520px] text-[15px] leading-relaxed text-[#9aa6c8]">Rosa isn&apos;t rare. Study after study finds the same gap between the follow-up a report recommends and the care that actually happens.</p>
        </div>

        <div className="mt-14 flex gap-10">
        <div className="grid max-w-[760px] gap-3 sm:grid-cols-2">
          <Panel c={COLOR.verified} className="sm:col-span-2">
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <div className="relative shrink-0 scale-90">
                <RingStat />
                <div className="absolute inset-0 grid place-items-center text-center">
                  <div>
                    <CountUp to={29} suffix="%" className="text-[42px] font-semibold tracking-tight text-[#3be48b]" />
                    <div className={`${MONO} -mt-1 text-[#7c87b3]`}>GOT FOLLOW-UP</div>
                  </div>
                </div>
              </div>
              <div>
                <p className="text-[19px] font-semibold leading-snug tracking-tight text-[#eef2ff]">
                  of patients with incidental lung nodules got the recommended follow-up, <span className="text-[#ff5c7a]">even when the report spelled it out.</span>
                </p>
                <p className="mt-2 text-[13px] text-[#7c87b3]">19 of 65 patients, emergency-department CT scans.</p>
                <Source s="blagev" />
              </div>
            </div>
            <PatientStrip />
          </Panel>
          <Panel c={COLOR.followup}>
            <div className="flex items-baseline gap-2">
              <span className="text-[13px] text-[#7c87b3]">up to</span>
              <CountUp to={62} suffix="%" className="text-[40px] font-semibold tracking-tight text-[#ffb547]" />
            </div>
            <p className="text-[14.5px] font-medium text-[#eef2ff]">of lab results weren&apos;t followed up, across 19 studies.</p>
            <RangeBar />
            <Source s="callen" />
          </Panel>
          <Panel c={COLOR.test}>
            <CountUp to={7.7} decimals={1} suffix="%" className="text-[40px] font-semibold tracking-tight text-[#4cc9ff]" />
            <p className="text-[14.5px] font-medium text-[#eef2ff]">
              of critical imaging alerts had no timely follow-up. <span className="text-[#7c87b3]">Acknowledged alerts did no better.</span>
            </p>
            <AlertSequence />
            <Source s="singh09" />
          </Panel>
          <Panel c={COLOR.missed} className="sm:col-span-2">
            <div className="grid items-center gap-5 sm:grid-cols-[1fr_1.2fr]">
              <div>
                <div className="flex items-baseline gap-2">
                  <CountUp to={12} suffix="M" className="text-[44px] font-semibold tracking-tight text-[#ff5c7a]" />
                  <span className="text-[13px] text-[#7c87b3]">US adults a year</span>
                </div>
                <p className="text-[14.5px] font-medium text-[#eef2ff]">experience an outpatient diagnostic error, about 1 in 20. About half have the potential for severe harm.</p>
                <Source s="singh14" />
              </div>
              <DotGrid />
            </div>
          </Panel>
        </div>
        <GapAside />
        </div>
      </div>
    </section>
  );
}

/* ================= 04 · UNRAVEL ================= */
function Unravel() {
  return (
    <Cinema id="unravel" vh={460}>
      <Beat ch="unravel" at={[-0.08, 0.0, 0.06, 0.1]} className="absolute inset-x-0 top-[16%] px-5 text-center">
        <Kicker color={COLOR.barrier}>
          <span className="mx-auto">CH 04 · HOW A FOLLOW-UP SLIPS</span>
        </Kicker>
        <p className={`${H1} mt-4 text-[clamp(30px,4.6vw,64px)]`}>Watch it slip, step by step.</p>
      </Beat>
      <Beat ch="unravel" at={[0.9, 0.94, 1.02, 1.1]} className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-5 text-center">
        <div className={`${MONO} text-[#a08cff]`}>06 · EVERYONE ASSUMES SOMEONE ELSE</div>
        <p className={`${H1} mt-3 text-[clamp(30px,4.8vw,68px)]`}>
          No one dropped it on purpose.
          <br />
          <span className="font-serif font-normal italic text-[#ffb547]">It just unraveled.</span>
        </p>
      </Beat>
    </Cinema>
  );
}

/* ================= 05 · REVEAL ================= */
function Reveal() {
  return (
    <Cinema id="reveal" vh={320}>
      <Beat ch="reveal" at={[0.07, 0.11, 0.24, 0.3]} className="absolute inset-0 grid place-items-center px-5 text-center">
        <div>
          <div className={`${MONO} text-[#4cc9ff]`}>CH 05 · THE CARE TEAM&apos;S AI TEAMMATE</div>
          <div className="mt-3 text-[clamp(56px,12vw,180px)] font-semibold leading-none tracking-[-0.06em] text-[#eef2ff]">
            Care<span className="font-serif font-normal italic text-[#4cc9ff]">Thread</span>
          </div>
        </div>
      </Beat>
      {[
        { t: "It reads the whole case.", at: [0.32, 0.38, 0.47, 0.55], c: COLOR.concern },
        { t: "It finds what slipped.", at: [0.53, 0.59, 0.68, 0.76], c: COLOR.followup },
        { t: "It moves care forward, with proof.", at: [0.74, 0.8, 0.9, 0.99], c: COLOR.verified },
      ].map((b, i) => (
        <Beat key={i} ch="reveal" mode="scatter" at={b.at as [number, number, number, number]} className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-5 text-center">
          <div className={`${MONO}`} style={{ color: b.c }}>
            0{i + 1} / 03
          </div>
          <p className={`${H1} mt-3 text-[clamp(32px,5.6vw,84px)]`}>
            <Words text={b.t} />
          </p>
        </Beat>
      ))}
    </Cinema>
  );
}

/* ================= 06 · HOW IT WORKS (pinned dial) ================= */
const STEPS = [
  { k: "Bring it in", title: "Every record, one case.", body: "Notes, reports, referrals, portal messages, even the conversation in the exam room. You confirm the patient and the dates before anything joins, so an old report never looks like a new exam.", c: COLOR.test, icon: FolderInput, Scene: SceneIngest },
  { k: "Understand", title: "The original question, recovered.", body: "Why was each test ordered? Every result links back to its reason, and every sentence CareThread writes points to the passage it came from. “Evaluate for” never becomes a diagnosis.", c: COLOR.concern, icon: ScanSearch, Scene: SceneUnderstand },
  { k: "Find the gap", title: "What's unfinished, and why.", body: "The recommendation buried in paragraph three. The MRI promised out loud and never ordered. The visit that only looks like progress. The “no ride” in a portal message. Across one patient or a thousand.", c: COLOR.followup, icon: Sparkles, Scene: SceneGap },
  { k: "Move it", title: "It does the next step with you.", body: "Writes the patient a plain explanation in their language. Calls them. Sends a “no ride” to the coordinator who can fix it. Hands each person their five things for today. You approve; nothing is sent on its own.", c: COLOR.barrier, icon: Send, Scene: SceneAct },
  { k: "Prove it", title: "Closed with evidence.", body: "The follow-up only closes when a document proves it happened and a clinician signs off. Amend that document and the case reopens itself.", c: COLOR.verified, icon: BadgeCheck, Scene: SceneProve },
];

function How() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const s = Math.min(STEPS.length - 1, Math.floor(clamp(W.t.how) * STEPS.length * 0.999));
      setStep((p) => (p === s ? p : s));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const s = STEPS[step];
  const Scene = s.Scene;
  return (
    <section data-ch="how" data-dim="0.18" className="relative xl:h-[640vh]">
      {/* desktop: pinned, the 3D dial fills as you read */}
      <div className="sticky top-0 hidden h-[100svh] xl:block">
        <div className="absolute left-12 top-1/2 w-[300px] -translate-y-1/2 xl:left-16">
          <Kicker color={COLOR.concern}>CH 06 · HOW IT WORKS</Kicker>
          <div className="mt-6 space-y-1">
            {STEPS.map((x, i) => (
              <button
                key={x.k}
                onClick={() => {
                  const el = document.querySelector<HTMLElement>('[data-ch="how"]')!;
                  const span = el.offsetHeight - window.innerHeight;
                  const y = el.offsetTop + (span * (i + 0.5)) / STEPS.length;
                  (window as unknown as { __lenis?: { scrollTo: (y: number) => void } }).__lenis?.scrollTo(y);
                }}
                className="group pointer-events-auto flex w-full items-center gap-3 py-1.5 text-left"
              >
                <span className="font-mono text-[11px] transition-colors duration-500" style={{ color: i === step ? x.c : "#4a5679" }}>
                  0{i + 1}
                </span>
                <span className="h-px transition-all duration-500" style={{ width: i === step ? 28 : 10, background: i === step ? x.c : "#2a3350" }} />
                <span className={`text-[15px] font-medium transition-colors duration-500 ${i === step ? "text-[#eef2ff]" : "text-[#5d6a90] group-hover:text-[#9aa6c8]"}`}>{x.k}</span>
              </button>
            ))}
          </div>
          <div key={step} className="mt-8">
            <StepText s={s} />
          </div>
        </div>
        {/* inside the dial */}
        <DialCenter>
          <div key={step}>
            <Scene />
          </div>
        </DialCenter>
        {/* sits left of the chapter rail (which owns the right ~170px), so the two never collide */}
        <div className="absolute right-[184px] top-1/2 w-[200px] -translate-y-1/2 text-right xl:right-[210px]">
          <div className="text-[clamp(72px,7.5vw,120px)] font-semibold leading-none tracking-[-0.06em]" style={{ color: s.c, textShadow: `0 0 60px ${s.c}66` }}>
            0{step + 1}
          </div>
          <div className={`${MONO} mt-2 text-[#7c87b3]`}>OF 05 · THE DIAL FILLS AS YOU READ</div>
        </div>
      </div>

      {/* phones, tablets and small laptops: stacked (the dial needs ≥1280px of width) */}
      <div className="mx-auto max-w-[720px] px-5 py-[14vh] xl:hidden">
        <Kicker color={COLOR.concern}>CH 06 · HOW IT WORKS</Kicker>
        <div className="mt-10 space-y-16">
          {STEPS.map((x, i) => (
            <div key={x.k}>
              <div className="flex items-center gap-3">
                <span className="text-[44px] font-semibold leading-none tracking-[-0.05em]" style={{ color: x.c }}>
                  0{i + 1}
                </span>
                <span className={`${MONO}`} style={{ color: x.c }}>
                  {x.k.toUpperCase()}
                </span>
              </div>
              <div className="mt-2 text-[24px] font-semibold tracking-tight text-[#eef2ff]">{x.title}</div>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[#9aa6c8]">{x.body}</p>
              <div className="mt-5">
                <LazyScene Scene={x.Scene} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Sits inside the 3D dial, scaled to fit whatever the viewport height is. */
function DialCenter({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      if (ref.current) ref.current.style.transform = `translate(-50%, -50%) scale(${Math.min(0.92, window.innerHeight / 980)})`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div ref={ref} className="absolute left-1/2 top-1/2 w-[400px] origin-center" style={{ transform: "translate(-50%, -50%) scale(0.85)" }}>
      {children}
    </div>
  );
}

function StepText({ s }: { s: (typeof STEPS)[number] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) animate(ref.current.children, { opacity: [0, 1], translateY: [14, 0], filter: ["blur(8px)", "blur(0px)"], delay: stagger(80), duration: 700, ease: "outExpo" });
  }, []);
  return (
    <div ref={ref}>
      <div className="flex items-center gap-2" style={{ color: s.c }}>
        <s.icon size={15} />
        <span className={MONO}>{s.k.toUpperCase()}</span>
      </div>
      <div className="mt-2 text-[26px] font-semibold leading-tight tracking-tight text-[#eef2ff]">{s.title}</div>
      <p className="mt-3 text-[14px] leading-relaxed text-[#9aa6c8]">{s.body}</p>
    </div>
  );
}

function LazyScene({ Scene }: { Scene: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setOn(true), io.disconnect()), { threshold: 0.2 });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className="min-h-[280px]">{on && <Scene />}</div>;
}

/* ================= 07 · FEATURES (pinned horizontal gallery) ================= */
function Tile({ k, title, c, w = 420, children }: { k: string; title: string; c: string; w?: number; children: ReactNode }) {
  return (
    <div className="shrink-0" style={{ width: `min(${w}px, 88vw)` }}>
      <Panel c={c}>
        <div className={MONO} style={{ color: c }}>
          {k}
        </div>
        <div className="mt-1.5 text-[20px] font-semibold leading-snug tracking-tight text-[#eef2ff]">{title}</div>
        <div className="mt-4">{children}</div>
      </Panel>
    </div>
  );
}

function RolesTile() {
  const [role, setRole] = useState("clin");
  const V = { clin: Clinician, coord: Coordinator, sup: Supervisor, pat: Patient }[role as "clin"]!;
  return (
    <div className="shrink-0" style={{ width: "min(860px, 88vw)" }}>
      <Panel c={COLOR.concern} className="h-full">
        <div className={MONO} style={{ color: COLOR.concern }}>
          WHO IT&apos;S FOR · SAME CASE, FOUR VIEWS
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <button key={r.id} onClick={() => setRole(r.id)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-all duration-300" style={{ background: role === r.id ? `color-mix(in oklab, ${r.c} 18%, transparent)` : "rgba(255,255,255,.03)", color: role === r.id ? "#eef2ff" : "#7c87b3", boxShadow: role === r.id ? `inset 0 0 0 1px ${r.c}` : "none" }}>
              <r.icon size={13} style={{ color: r.c }} /> {r.label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1.15fr]">
          <div key={role}>
            <V />
          </div>
          <div className="-mt-6 md:mt-0">
            <Matrix role={role} />
          </div>
        </div>
      </Panel>
    </div>
  );
}

function Features() {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = track.current;
      if (el && window.innerWidth >= 1024) {
        const max = el.scrollWidth - window.innerWidth + 96;
        el.style.transform = `translate3d(${-clamp((W.t.features - 0.06) / 0.88) * max}px,0,0)`;
      } else if (el) el.style.transform = "none";
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <section data-ch="features" data-dim="0.8" className="relative lg:h-[560vh]">
      <div className="top-0 flex flex-col justify-center py-[12vh] lg:sticky lg:h-[100svh] lg:overflow-hidden lg:py-0">
        <div className="px-5 sm:px-12">
          <Kicker color={COLOR.result}>CH 07 · WHAT IT DOES · TRY EACH ONE</Kicker>
          <h2 className={`${H1} mt-3 text-[clamp(30px,3.8vw,52px)]`}>
            Flags the real misses. <span className="text-[#7c87b3]">Stays quiet when care is done.</span>
          </h2>
        </div>
        <div ref={track} className="mt-8 flex flex-col gap-4 px-5 sm:px-12 lg:flex-row lg:items-start" style={{ willChange: "transform" }}>
          <Tile k="CASE MAP" title="Every test, linked to its reason." c={COLOR.test} w={620}>
            <CaseMap />
          </Tile>
          <Tile k="HISTORY" title="What was known on any date." c={COLOR.concern} w={380}>
            <TimeTravel />
          </Tile>
          <Tile k="EVERY CLAIM CITED" title="Hover a sentence, see its source." c={COLOR.result} w={380}>
            <Cited />
          </Tile>
          <Tile k="FALSE COMPLETION" title="Progress that isn't, caught." c={COLOR.missed} w={360}>
            <FalseCompletion />
          </Tile>
          <Tile k="CONTRADICTIONS" title="When it spots records that disagree, you see both." c={COLOR.missed} w={420}>
            <Contradiction />
          </Tile>
          <Tile k="CHANGED RECORDS" title="Amended report? It reopens itself." c={COLOR.followup} w={360}>
            <Amended />
          </Tile>
          <Tile k="AI, INSPECTABLE" title="Every step it ran, on the record." c={COLOR.test} w={360}>
            <AIRuns />
          </Tile>
          <Tile k="NO FALSE ALARMS" title="Done on time? No alert." c={COLOR.verified} w={360}>
            <Restraint />
          </Tile>
          <RolesTile />
        </div>
        <FeaturesBand />
      </div>
    </section>
  );
}

/* ================= 08 · PROOF ================= */
function Proof() {
  return (
    <Cinema id="proof" vh={420}>
      <Beat ch="proof" at={[0.02, 0.08, 0.2, 0.26]} className="absolute inset-x-0 top-[14%] px-5 text-center">
        <Kicker color={COLOR.verified}>
          <span className="mx-auto">CH 08 · CLOSED WITH PROOF · OCT 20</span>
        </Kicker>
        <p className={`${H1} mt-4 text-[clamp(30px,4.6vw,64px)]`}>A new report arrives.</p>
        <p className="mt-2 text-[15px] text-[#9aa6c8]">The ride was arranged. The scan happened.</p>
      </Beat>
      <Beat ch="proof" at={[0.28, 0.34, 0.52, 0.58]} className="absolute bottom-[12%] left-1/2 w-[min(560px,90vw)] -translate-x-1/2 px-1">
        <Panel c={COLOR.verified}>
          <div className={`${MONO} text-[#3be48b]`}>COMPLETION CHECK · EVIDENCE MATCHED</div>
          <div className="mt-3 space-y-2 text-[13.5px]">
            {[
              ["Requested", "Follow-up chest CT, recommended Mar 9"],
              ["Matched", "Chest CT, Oct 20 · same test, same region"],
              ["Quote", "“Right upper lobe nodule measures 8 mm, unchanged.”"],
              ["Window", "Sep 9, 2026 → Mar 9, 2027 · inside"],
            ].map(([a, b]) => (
              <div key={a} className="flex gap-3">
                <span className="w-20 shrink-0 font-mono text-[11px] tracking-[0.12em] text-[#7c87b3]">{a.toUpperCase()}</span>
                <span className="text-[#eef2ff]">{b}</span>
              </div>
            ))}
          </div>
        </Panel>
      </Beat>
      <Beat ch="proof" at={[0.61, 0.64, 0.71, 0.75]} className="absolute inset-0 grid place-items-center px-5 text-center">
        <div>
          <div className={`${MONO} text-[#3be48b]`}>REVIEWED BY DR. A. CHEN · OCT 22</div>
          <p className={`${H1} mt-3 text-[clamp(36px,6vw,92px)] text-[#3be48b]`} style={{ textShadow: "0 0 50px rgba(59,228,139,.45)" }}>
            Completed and verified.
          </p>
        </div>
      </Beat>
      <Beat ch="proof" at={[0.76, 0.8, 0.96, 1.04]} className="absolute inset-0 grid place-items-center px-5 text-center">
        <div>
          <div className={`${MONO} text-[#7c87b3]`}>MEANWHILE · DANIEL O.</div>
          <p className={`${H1} mt-3 text-[clamp(30px,4.8vw,68px)]`}>
            His MRI was done on time.
            <br />
            <span className="text-[#7c87b3]">So CareThread stays silent.</span>
          </p>
          <p className="mt-4 font-mono text-[12px] tracking-[0.16em] text-[#3be48b]">NO ALERT · CORRECTLY</p>
        </div>
      </Beat>
    </Cinema>
  );
}

/* ================= 09 · BUILT HONEST ================= */
const HONEST = [
  { icon: FlaskConical, t: "Every fact cited", d: "Each finding links to the exact sentence it came from.", c: COLOR.concern },
  { icon: Send, t: "Every send tracked", d: "Drafted, approved, sent, delivered and read are five different states.", c: COLOR.test },
  { icon: Gauge, t: "Measured, not claimed", d: "Error rates on labeled cases, each with its sample size.", c: COLOR.result },
  { icon: Database, t: "Sandbox says sandbox", d: "A FHIR test server is never called a hospital connection.", c: COLOR.followup },
  { icon: UserCheck, t: "Humans sign off", d: "AI suggests, clinicians decide. Both are recorded separately.", c: COLOR.verified },
  { icon: Beaker, t: "Nothing is erased", d: "A correction is a new event. The old fact stays on the record.", c: COLOR.missed },
];

function Honest() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        animate(el.children, { opacity: [0, 1], translateY: [30, 0], rotateX: [20, 0], delay: stagger(90), duration: 1000, ease: "outExpo" });
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section data-ch="honest" data-dim="0.78" className="relative px-5 py-[18vh] sm:px-12">
      <div className="mx-auto max-w-[1240px]">
        <Kicker color="#eef2ff">CH 09 · BUILT HONEST</Kicker>
        <h2 className={`${H1} mt-4 max-w-[760px] text-[clamp(34px,4.6vw,64px)]`}>Built so a clinician can trust it.</h2>
        <div ref={ref} className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" style={{ perspective: 1200 }}>
          {HONEST.map((h) => (
            <div key={h.t} style={{ opacity: 0 }}>
              <Panel c={h.c} className="h-full transition-transform duration-500 hover:-translate-y-1">
                <h.icon size={18} style={{ color: h.c }} />
                <div className="mt-3 text-[17px] font-semibold tracking-tight text-[#eef2ff]">{h.t}</div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#9aa6c8]">{h.d}</p>
              </Panel>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ================= 10 · CTA ================= */
function Cta() {
  return (
    <Cinema id="cta" vh={240}>
      <Beat ch="cta" at={[0.45, 0.55, 9, 9]} className="absolute inset-x-0 bottom-[11%] px-5 text-center">
        <p className="mx-auto max-w-[620px] text-[16px] leading-relaxed text-[#c7d0ea]">Reads the whole case. Finds what slipped. Does the next step with your team. Closes it with proof.</p>
        <p className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full border border-[#3be48b]/30 bg-[#3be48b]/[0.08] px-3.5 py-1.5 text-[13px] text-[#c9f7dc]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#3be48b] shadow-[0_0_10px_#3be48b]" /> Tested on 100 real, de-identified hospital radiology reports
        </p>
        <div className="pointer-events-auto mt-6 flex flex-wrap justify-center gap-2.5">
          <a href="/app/upload" className="group flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-semibold text-[#04121a] shadow-[0_10px_34px_-10px_rgba(76,201,255,.9)] transition-transform duration-300 hover:scale-[1.04]" style={{ background: "linear-gradient(100deg,#2de2c3,#4cc9ff 45%,#a08cff)" }}>
            Open the workspace <ArrowUp size={15} className="rotate-45 transition-transform group-hover:translate-x-0.5" />
          </a>
          <button onClick={() => (window as unknown as { __lenis?: { scrollTo: (y: number, o?: object) => void } }).__lenis?.scrollTo(0, { duration: 4 })} className="group flex h-11 items-center gap-2 rounded-full border border-white/15 px-5 text-[14px] font-medium text-[#eef2ff] transition-colors hover:bg-white/5">
            <ArrowUp size={15} className="transition-transform group-hover:-translate-y-0.5" /> Replay Rosa&apos;s story
          </button>
          <a href="https://github.com/Sidd-solves/Health-Hacks" className="flex h-11 items-center rounded-full border border-white/15 px-5 text-[14px] font-medium text-[#eef2ff] transition-colors hover:bg-white/5">
            See the code
          </a>
        </div>
        <div className={`${MONO} mt-8 text-[#4a5679]`}>CARETHREAD · TESTED ON REAL DE-IDENTIFIED REPORTS</div>
      </Beat>
    </Cinema>
  );
}

export default function Story() {
  return (
    <main id="top" className="relative z-10">
      <Hook />
      <Scatter />
      <Gap />
      <Unravel />
      <Reveal />
      <Weave />
      <How />
      <Features />
      <Proof />
      <section className="relative px-5 py-[16vh] sm:px-12">
        <RealReports />
      </section>
      <Scale />
      <Honest />
      <Cta />
    </main>
  );
}
