"use client";
import { animate, createTimeline, stagger } from "animejs";
import { ArrowUpRight, BadgeCheck, Mic, PhoneCall } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Reveal, SitePage } from "./SitePage";

/* =========================================================================
   Each feature gets a tiny live demo on the sticky stage. Demos remount
   when their feature becomes active, so their animation replays every time.
   ========================================================================= */

type Run = (root: HTMLElement) => { pause: () => void } | void;
function Stage({ run, children }: { run: Run; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const a = ref.current && !reduced ? run(ref.current) : undefined;
    return () => a?.pause();
  }, [run]);
  return (
    <div ref={ref} className="relative h-full w-full">
      {children}
    </div>
  );
}
const q = (r: HTMLElement, s: string) => r.querySelectorAll<HTMLElement>(s);

/* ---- FIND ---- */
const SCAN_COLORS = ["#3be48b", "#3be48b", "#ffb547", "#ff8a3d", "#ff5c7a", "#33405f"];
const runScan: Run = (r) => animate(q(r, ".c"), { opacity: [0, 1], scale: [0.3, 1], delay: stagger(9, { grid: [16, 9], from: "first" }), duration: 420, ease: "outExpo", loop: true, loopDelay: 1600 });
const ScanDemo = () => (
  <Stage run={runScan}>
    <div className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-[5px]">
      {Array.from({ length: 144 }, (_, i) => (
        <span key={i} className="c aspect-square rounded-[3px]" style={{ background: SCAN_COLORS[(i * 7) % 6], opacity: 0 }} />
      ))}
    </div>
    <div className="mt-5 text-[15px] text-[#c7d0ea]">
      <b className="text-[#ff8a3d]">41 of 144</b> patients have a follow-up nobody finished.
    </div>
  </Stage>
);

const runWorklist: Run = (r) => {
  const rows = q(r, ".row");
  const h = rows[0].offsetHeight + 8; // row + gap: the late one rises exactly three rows
  return createTimeline({ loop: true, loopDelay: 1400 })
    .add(rows, { opacity: [0, 1], translateX: [30, 0], translateY: 0, delay: stagger(90), duration: 500, ease: "outExpo" })
    .add(rows[3], { translateY: [0, -3 * h], duration: 700, ease: "inOutExpo" }, "+=500")
    .add([rows[0], rows[1], rows[2]], { translateY: [0, h], duration: 700, ease: "inOutExpo" }, "<<")
    .add(rows[3], { backgroundColor: ["rgba(255,92,122,.0)", "rgba(255,92,122,.16)"], duration: 400 });
};
const WorklistDemo = () => (
  <Stage run={runWorklist}>
    {[
      ["Lucia F.", "Mammogram", "Due now", "#ffb547"],
      ["Rafael M.", "Dermatology referral", "12 days late", "#ff8a3d"],
      ["Grace H.", "Aortic ultrasound", "Upcoming", "#4cc9ff"],
      ["Harold N.", "Echo review", "176 days late", "#ff5c7a"],
    ].map(([n, t, s, c]) => (
      <div key={n} className="row mb-2 flex items-center gap-3 rounded-xl border border-white/10 px-4 py-3">
        <span className="h-2 w-2 rounded-full" style={{ background: c }} />
        <span className="font-medium">{n}</span>
        <span className="text-[#9aa6c8]">{t}</span>
        <span className="ml-auto font-mono text-[12px]" style={{ color: c }}>
          {s}
        </span>
      </div>
    ))}
  </Stage>
);

const runVisit: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1500 })
    .add(q(r, ".bar"), { scaleY: [0.15, 1, 0.3, 0.8, 0.2], delay: stagger(40), duration: 1400, ease: "inOutSine" })
    .add(q(r, ".said"), { opacity: [0, 1], translateY: [10, 0], duration: 500, ease: "outExpo" }, "-=600")
    .add(q(r, ".note"), { opacity: [0, 1], translateY: [10, 0], duration: 500, ease: "outExpo" }, "+=300")
    .add(q(r, ".flag"), { opacity: [0, 1], scale: [0.8, 1], duration: 600, ease: "outBack(2.5)" }, "+=300");
const VisitDemo = () => (
  <Stage run={runVisit}>
    <div className="flex h-12 items-center gap-1">
      <Mic size={18} className="mr-2 text-[#a08cff]" />
      {Array.from({ length: 34 }, (_, i) => (
        <span key={i} className="bar h-full w-1.5 origin-center rounded-full bg-[#a08cff]" style={{ transform: "scaleY(.2)" }} />
      ))}
    </div>
    <div className="said mt-5 rounded-xl bg-white/[0.05] p-3 opacity-0">
      <span className="font-mono text-[10.5px] text-[#5d6a90]">03:05 · DOCTOR SAID</span>
      <br />“We&apos;ll get an MRI of that shoulder.”
    </div>
    <div className="note mt-2 rounded-xl bg-white/[0.05] p-3 opacity-0">
      <span className="font-mono text-[10.5px] text-[#5d6a90]">THE WRITTEN NOTE</span>
      <br />
      Physical therapy referral. <span className="text-[#5d6a90] line-through">MRI</span>
    </div>
    <div className="flag mt-3 inline-flex rounded-full bg-[#ff5c7a]/15 px-3 py-1.5 text-[13px] font-medium text-[#ff9aac] opacity-0">Said, never ordered: MRI shoulder</div>
  </Stage>
);

const runProof: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1500 })
    .add(q(r, ".pr"), { opacity: [0, 1], translateX: [-14, 0], delay: stagger(220), duration: 500, ease: "outExpo" })
    .add(q(r, ".mk"), { opacity: [0, 1], scale: [0, 1], delay: stagger(220), duration: 500, ease: "outBack(3)" }, "-=700")
    .add(q(r, ".verdict"), { opacity: [0, 1], translateY: [10, 0], duration: 600, ease: "outExpo" });
const ProofDemo = () => (
  <Stage run={runProof}>
    <div className="grid grid-cols-[90px_1fr_1fr_24px] gap-x-3 gap-y-3 text-[14.5px]">
      <span />
      <span className="font-mono text-[10.5px] text-[#5d6a90]">ASKED FOR</span>
      <span className="font-mono text-[10.5px] text-[#5d6a90]">LATER VISIT</span>
      <span />
      {[
        ["Test", "Chest CT", "X-ray", false],
        ["Body part", "Lung", "Right knee", false],
        ["Date", "Sep–Mar", "May 20", true],
      ].map(([k, a, b, ok]) => (
        <span key={k as string} className="contents">
          <span className="pr text-[#7c87b3] opacity-0">{k}</span>
          <span className="pr opacity-0">{a}</span>
          <span className="pr opacity-0">{b}</span>
          <span className={`mk opacity-0 ${ok ? "text-[#3be48b]" : "text-[#ff8a3d]"}`}>{ok ? "✓" : "✗"}</span>
        </span>
      ))}
    </div>
    <div className="verdict mt-6 rounded-xl border border-[#ff8a3d]/40 bg-[#ff8a3d]/10 p-3 text-[14px] text-[#ffc59b] opacity-0">A knee appointment does not close a lung scan. It stays open.</div>
  </Stage>
);

/* ---- UNDERSTAND ---- */
const runSources: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1600 })
    .add(q(r, ".ln"), { opacity: [0, 1], delay: stagger(60), duration: 300 })
    .add(q(r, ".hl"), { backgroundSize: ["0% 100%", "100% 100%"], duration: 900, ease: "inOutExpo" }, "+=200")
    .add(q(r, ".claim"), { opacity: [0, 1], translateY: [12, 0], duration: 600, ease: "outExpo" }, "-=200");
const SourcesDemo = () => (
  <Stage run={runSources}>
    <div className="rounded-xl bg-white/[0.04] p-4 font-mono text-[12px] leading-relaxed text-[#7c87b3]">
      <div className="ln opacity-0">EXAM: CT CHEST WITHOUT CONTRAST</div>
      <div className="ln opacity-0">FINDINGS: Mild bronchial wall thickening.</div>
      <div className="ln opacity-0">
        <span className="hl rounded bg-no-repeat px-0.5 text-[#ffcf85]" style={{ backgroundImage: "linear-gradient(#ffb54733,#ffb54733)", backgroundSize: "0% 100%" }}>
          Recommend follow-up chest CT in 6–12 months.
        </span>
      </div>
      <div className="ln opacity-0">IMPRESSION: No pneumonia.</div>
    </div>
    <div className="claim mt-4 rounded-xl border border-[#ffb547]/30 p-3 text-[14px] opacity-0">
      <span className="text-[#ffb547]">Follow-up chest CT, Sep 9 – Mar 9.</span> Click it and the exact sentence lights up.
    </div>
  </Stage>
);

const runAsk: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1800 })
    .add(q(r, ".qb"), { opacity: [0, 1], translateY: [10, 0], duration: 500, ease: "outExpo" })
    .add(q(r, ".dot"), { opacity: [0.2, 1, 0.2], delay: stagger(140), duration: 600, loop: 2 }, "+=100")
    .add(q(r, ".ab"), { opacity: [0, 1], translateY: [10, 0], duration: 600, ease: "outExpo" });
const AskDemo = () => (
  <Stage run={runAsk}>
    <div className="qb ml-auto w-fit rounded-2xl rounded-br-sm bg-[#4cc9ff] px-4 py-2 text-[14px] font-medium text-[#04121a] opacity-0">Is anything blocking her care?</div>
    <div className="mt-3 flex gap-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className="dot h-2 w-2 rounded-full bg-[#7c87b3] opacity-20" />
      ))}
    </div>
    <div className="ab mt-3 rounded-2xl rounded-bl-sm bg-white/[0.06] p-4 text-[14px] opacity-0">
      Yes: transportation. She wrote: <i className="text-[#ffcf85]">“my daughter used to drive me but she moved…”</i>
      <div className="mt-2 font-mono text-[10.5px] text-[#5d6a90]">FROM: PORTAL MESSAGE, SEP 15 · NO GUESSING</div>
    </div>
  </Stage>
);

const runTime: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1000, alternate: true })
    .add(q(r, ".knob"), { left: ["0%", "96%"], duration: 3200, ease: "inOutSine" })
    .add(q(r, ".fill"), { scaleX: [0, 1], duration: 3200, ease: "inOutSine" }, "<<")
    .add(q(r, ".m"), { opacity: [0.25, 1], delay: stagger(520), duration: 400 }, "<<");
const TimeDemo = () => (
  <Stage run={runTime}>
    <div className="relative mt-4 h-2 rounded-full bg-white/10">
      <div className="fill absolute inset-0 origin-left rounded-full bg-gradient-to-r from-[#4cc9ff] to-[#ff5c7a]" style={{ transform: "scaleX(0)" }} />
      <span className="knob absolute -top-1.5 h-5 w-5 rounded-full border-2 border-[#4cc9ff] bg-white" style={{ left: "0%" }} />
    </div>
    <div className="mt-6 grid grid-cols-2 gap-3 text-[14px]">
      <div className="rounded-xl border border-[#4cc9ff]/30 bg-[#4cc9ff]/[0.07] p-3">
        <div className="font-mono text-[10.5px] text-[#4cc9ff]">WITH CARETHREAD</div>
        <div className="m mt-1">Mar 9: flagged</div>
        <div className="m">May 20: not the follow-up</div>
        <div className="m">Sep 15: ride barrier routed</div>
      </div>
      <div className="rounded-xl border border-white/10 p-3 text-[#7c87b3]">
        <div className="font-mono text-[10.5px]">NORMAL INBOX</div>
        <div className="mt-1">Mar 9: report filed</div>
        <div>…</div>
        <div>…</div>
      </div>
    </div>
  </Stage>
);

/* ---- ACT ---- */
const runToday: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1400 })
    .add(q(r, ".t"), { opacity: [0, 1], translateX: [20, 0], delay: stagger(110), duration: 500, ease: "outExpo" })
    .add(q(r, ".ck"), { backgroundColor: ["rgba(0,0,0,0)", "#3be48b"], borderColor: ["#5d6a90", "#3be48b"], delay: stagger(380), duration: 300 }, "+=300")
    .add(q(r, ".ring"), { strokeDashoffset: [97.4, 0], duration: 1900, ease: "linear" }, "<<");
const TodayDemo = () => (
  <Stage run={runToday}>
    <div className="mb-4 flex items-center gap-3">
      <svg viewBox="0 0 36 36" className="h-12 w-12 -rotate-90">
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="3" />
        <circle className="ring" cx="18" cy="18" r="15.5" fill="none" stroke="#a08cff" strokeWidth="3" strokeLinecap="round" strokeDasharray="97.4" strokeDashoffset="97.4" />
      </svg>
      <div className="text-[18px] font-semibold">Good morning, Jordan.</div>
    </div>
    {["Rosa D.: arrange a ride", "Rafael M.: try another clinic", "Theodora K.: chase outside MRI", "Kwame B.: name an owner", "Dennis K.: book the MRI"].map((t) => (
      <div key={t} className="t mb-2 flex items-center gap-3 text-[14.5px] opacity-0">
        <span className="ck h-4 w-4 rounded-full border-2 border-[#5d6a90]" />
        {t}
      </div>
    ))}
  </Stage>
);

const EN = "Your care team noted a follow-up scan that still needs to happen.";
const ES = "Su equipo de atención anotó un estudio de seguimiento pendiente.";
const runExplain: Run = (r) => {
  const out = r.querySelector<HTMLElement>(".txt")!;
  const lang = r.querySelector<HTMLElement>(".lang")!;
  const o = { k: 0 };
  return createTimeline({ loop: true, loopDelay: 1500 })
    .add(o, { k: [0, 1], duration: 1600, ease: "linear", onUpdate: () => (out.textContent = EN.slice(0, Math.round(o.k * EN.length))) })
    .add(lang, { rotateX: [0, 360], duration: 700, ease: "inOutExpo", onComplete: () => (lang.textContent = lang.textContent === "English" ? "Español" : "English") }, "+=700")
    .add(o, { k: [0, 1], duration: 1600, ease: "linear", onUpdate: () => (out.textContent = ES.slice(0, Math.round(o.k * ES.length))) })
    .add(q(r, ".appr"), { opacity: [0, 1], scale: [0.85, 1], duration: 500, ease: "outBack(2)" }, "+=300");
};
const ExplainDemo = () => (
  <Stage run={runExplain}>
    <div className="lang inline-block rounded-full bg-[#a08cff]/20 px-3 py-1 font-mono text-[11px] text-[#c9bdff]">English</div>
    <p className="txt mt-4 min-h-[72px] text-[18px] leading-snug" />
    <div className="appr mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#3be48b]/15 px-3 py-1.5 text-[13px] text-[#3be48b] opacity-0">
      <BadgeCheck size={14} /> Approved by Dr. Chen. Only then does the patient see it.
    </div>
  </Stage>
);

const runCall: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1500 })
    .add(q(r, ".ph"), { rotate: [-12, 12, -8, 8, 0], duration: 800, ease: "inOutSine" })
    .add(q(r, ".wv"), { scaleY: [0.2, 1, 0.4, 0.9, 0.2], delay: stagger(30, { from: "center" }), duration: 1300 }, "+=100")
    .add(q(r, ".reply"), { opacity: [0, 1], translateY: [12, 0], duration: 500, ease: "outExpo" })
    .add(q(r, ".chip"), { opacity: [0, 1], translateX: [0, 60], translateY: [0, 26], duration: 900, ease: "inOutExpo" }, "+=400");
const CallDemo = () => (
  <Stage run={runCall}>
    <div className="flex items-center gap-4">
      <span className="ph grid h-14 w-14 place-items-center rounded-full bg-[#a08cff]/20 text-[#c9bdff]">
        <PhoneCall size={24} />
      </span>
      <div className="flex h-10 flex-1 items-center gap-1">
        {Array.from({ length: 28 }, (_, i) => (
          <span key={i} className="wv h-full w-1.5 rounded-full bg-[#a08cff]" style={{ transform: "scaleY(.2)" }} />
        ))}
      </div>
    </div>
    <div className="reply mt-5 rounded-2xl bg-white/[0.06] p-3 text-[15px] opacity-0">“Nobody from PT ever called me.”</div>
    <div className="chip mt-3 inline-flex rounded-full bg-[#ffb547]/15 px-3 py-1.5 text-[13px] text-[#ffcf85] opacity-0">→ Barrier for the coordinator: referral never received</div>
  </Stage>
);

const runReply: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1500 })
    .add(q(r, ".btnr"), { scale: [1, 0.92, 1], duration: 400 }, 500)
    .add(q(r, ".fly"), { opacity: [0, 1, 1], translateX: [0, 150], translateY: [0, 90], scale: [1, 0.8], duration: 1100, ease: "inOutExpo" })
    .add(q(r, ".land"), { backgroundColor: ["rgba(160,140,255,0)", "rgba(160,140,255,.2)"], duration: 400 });
const ReplyDemo = () => (
  <Stage run={runReply}>
    <div className="grid grid-cols-2 gap-4">
      <div className="rounded-2xl border border-white/10 bg-white p-3 text-[#0a0f1f]">
        <div className="text-[11px] text-slate-500">Patient portal</div>
        <div className="mt-1 text-[13px] font-semibold">Your next step: chest CT</div>
        <div className="btnr mt-3 w-fit rounded-full border border-slate-300 px-3 py-1 text-[12px]">I need a ride</div>
      </div>
      <div className="rounded-2xl border border-white/10 p-3">
        <div className="font-mono text-[10.5px] text-[#5d6a90]">STAFF WORKLIST</div>
        <div className="land mt-2 rounded-lg p-2 text-[13px]">Rosa D. · chest CT</div>
      </div>
    </div>
    <div className="fly pointer-events-none absolute top-16 left-6 rounded-full bg-[#a08cff] px-3 py-1 text-[12px] font-medium text-[#0a0f1f] opacity-0">Transportation</div>
  </Stage>
);

/* ---- PROVE ---- */
const runClose: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1600 })
    .add(q(r, ".doc"), { opacity: [0, 1], translateY: [-30, 0], duration: 600, ease: "outExpo" })
    .add(q(r, ".seal"), { opacity: [0, 1], scale: [2.2, 1], rotate: [-25, -8], duration: 600, ease: "outBack(1.6)" }, "+=500");
const CloseDemo = () => (
  <Stage run={runClose}>
    <div className="doc relative rounded-xl bg-white/[0.05] p-4 font-mono text-[12.5px] leading-relaxed text-[#9aa6c8] opacity-0">
      EXAM: CT CHEST · OCT 20
      <br />
      Right upper lobe nodule measures 8 mm, unchanged.
      <div className="seal absolute -right-2 -bottom-4 rounded-lg border-2 border-[#3be48b] px-3 py-1.5 text-[13px] font-bold text-[#3be48b] opacity-0">VERIFIED · DR. CHEN</div>
    </div>
    <div className="mt-10 text-[15px] text-[#c7d0ea]">Same test, same body part, inside the window. Only then does it close.</div>
  </Stage>
);

const runLoops: Run = (r) => {
  const tl = createTimeline({ loop: true, loopDelay: 1400 });
  q(r, ".arc").forEach((el, i) => tl.add(el, { strokeDashoffset: [113, i % 3 === 2 ? 40 : 0], duration: 1200, ease: "inOutExpo" }, i * 140));
  return tl;
};
const LoopsDemo = () => (
  <Stage run={runLoops}>
    <div className="grid grid-cols-4 gap-4">
      {Array.from({ length: 8 }, (_, i) => (
        <svg key={i} viewBox="0 0 40 40" className="w-full -rotate-90">
          <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="3" />
          <circle className="arc" cx="20" cy="20" r="18" fill="none" stroke={i % 3 === 2 ? "#ff8a3d" : "#3be48b"} strokeWidth="3" strokeLinecap="round" strokeDasharray="113" strokeDashoffset="113" />
        </svg>
      ))}
    </div>
    <div className="mt-5 text-[15px] text-[#c7d0ea]">
      Green loops closed with a reviewed result. <span className="text-[#ff8a3d]">Orange ones are still open.</span>
    </div>
  </Stage>
);

const runQuality: Run = (r) => {
  const tl = createTimeline({ loop: true, loopDelay: 1800 });
  q(r, ".qb2").forEach((el, i) => tl.add(el, { scaleX: [0, Number(el.dataset.v)], duration: 1100, ease: "outExpo" }, i * 120));
  return tl;
};
const QualityDemo = () => (
  <Stage run={runQuality}>
    {[
      ["Finds the recommendation", 1],
      ["Links result to order", 1],
      ["Follow-up outcome right", 0.96],
      ["Quotes match the record", 0.97],
    ].map(([k, v]) => (
      <div key={k as string} className="mb-3">
        <div className="mb-1 flex text-[13.5px]">
          {k}
          <span className="ml-auto font-mono text-[#3be48b]">{Math.round((v as number) * 100)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-white/10">
          <div className="qb2 h-full origin-left rounded-full bg-[#3be48b]" data-v={v as number} style={{ transform: "scaleX(0)" }} />
        </div>
      </div>
    ))}
    <div className="font-mono text-[10.5px] text-[#5d6a90]">25 FICTIONAL CASES · HAND-LABELED ANSWERS</div>
  </Stage>
);

const runConnect: Run = (r) =>
  createTimeline({ loop: true, loopDelay: 1500 })
    .add(q(r, ".wire"), { strokeDashoffset: [1, 0], delay: stagger(160), duration: 800, ease: "inOutExpo" })
    .add(q(r, ".node"), { scale: [0.6, 1], opacity: [0.3, 1], delay: stagger(120), duration: 500, ease: "outBack(2)" }, "-=600");
const ConnectDemo = () => (
  <Stage run={runConnect}>
    <svg viewBox="0 0 320 180" className="w-full">
      {[
        [60, 40, "MCP"],
        [60, 140, "FHIR"],
        [260, 40, "A2A"],
        [260, 140, "EHR"],
      ].map(([x, y]) => (
        <path key={`${x}${y}`} className="wire" d={`M 160 90 L ${x} ${y}`} stroke="#4cc9ff" strokeWidth="2" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
      ))}
      <circle cx="160" cy="90" r="22" fill="#4cc9ff" />
      <text x="160" y="95" textAnchor="middle" fontSize="11" fontWeight="700" fill="#04121a">
        CT
      </text>
      {[
        [60, 40, "MCP"],
        [60, 140, "FHIR"],
        [260, 40, "A2A"],
        [260, 140, "Agents"],
      ].map(([x, y, t]) => (
        <g key={t as string} className="node" style={{ transformOrigin: `${x}px ${y}px`, transformBox: "view-box" }}>
          <circle cx={x as number} cy={y as number} r="20" fill="#111a38" stroke="#4cc9ff" />
          <text x={x as number} y={(y as number) + 4} textAnchor="middle" fontSize="10" fill="#eef2ff">
            {t}
          </text>
        </g>
      ))}
    </svg>
  </Stage>
);

/* ========================================================================= */

type F = { id: string; name: string; line: string; href: string; Demo: () => React.JSX.Element };
const JOBS: { job: string; verb: string; c: string; items: F[] }[] = [
  {
    job: "Find",
    verb: "It finds what slipped.",
    c: "#ff8a3d",
    items: [
      { id: "scan", name: "Lost Patients scan", line: "A quick rule-based pass over a whole population ranks the unfinished follow-ups it detects. A deeper AI read checks the top ones.", href: "/app/scan", Demo: ScanDemo },
      { id: "worklist", name: "Worklist", line: "Every unfinished follow-up CareThread is tracking, across patients. The most overdue rises to the top.", href: "/app", Demo: WorklistDemo },
      { id: "visit", name: "Visit mode", line: "Listens to the visit. Catches the test that was promised and never ordered.", href: "/app/visit", Demo: VisitDemo },
      { id: "proof", name: "Proof check", line: "A visit only counts if it's the same test on the same body part.", href: "/app/scan", Demo: ProofDemo },
    ],
  },
  {
    job: "Understand",
    verb: "It understands the whole case.",
    c: "#4cc9ff",
    items: [
      { id: "sources", name: "Every claim cited", line: "Click any statement and the exact sentence in the record lights up.", href: "/app/cases/pat_rosa_delgado", Demo: SourcesDemo },
      { id: "ask", name: "Ask the case", line: "Ask in plain words. The answer quotes the record, or says it doesn't know.", href: "/app/cases/pat_rosa_delgado", Demo: AskDemo },
      { id: "time", name: "Time machine", line: "Drag through the case and see the day it would have been caught.", href: "/app/cases/pat_rosa_delgado", Demo: TimeDemo },
    ],
  },
  {
    job: "Act",
    verb: "It does the next step with you.",
    c: "#a08cff",
    items: [
      { id: "today", name: "Morning briefing", line: "Each person's five things for today, and why each one is first.", href: "/app/today", Demo: TodayDemo },
      { id: "explain", name: "Explain to patient", line: "A plain message in the patient's language. A clinician approves it first.", href: "/app/cases/pat_dennis_kowalski", Demo: ExplainDemo },
      { id: "call", name: "Call patient", line: "A simulated call: what the patient says becomes the next fix.", href: "/app/cases/pat_dennis_kowalski", Demo: CallDemo },
      { id: "reply", name: "Patient replies", line: "One tap on “I need a ride” lands on the staff worklist.", href: "/app/patient-view", Demo: ReplyDemo },
    ],
  },
  {
    job: "Prove",
    verb: "It proves it's done.",
    c: "#3be48b",
    items: [
      { id: "close", name: "Closed with evidence", line: "Closes only when a new record shows it happened, and a clinician signs.", href: "/app/cases/pat_rosa_delgado", Demo: CloseDemo },
      { id: "loops", name: "Open loops", line: "Every test ordered, and whether its result came back and was read.", href: "/app/loops", Demo: LoopsDemo },
      { id: "quality", name: "Measured quality", line: "Scored against hand-labeled answers. Every score shows its sample size.", href: "/app/quality", Demo: QualityDemo },
      { id: "connect", name: "Connects to your tools", line: "MCP tools for AI agents, FHIR R4 task export, an A2A agent card.", href: "/app/integrations", Demo: ConnectDemo },
    ],
  },
];
const ALL = JOBS.flatMap((j) => j.items.map((f) => ({ ...f, job: j.job, c: j.c })));

export function FeaturesPage() {
  const [active, setActive] = useState(ALL[0].id);
  const items = useRef<Map<string, HTMLElement>>(new Map());
  useEffect(() => {
    // the feature whose middle is closest to the middle of the screen is the one on stage
    let raf = 0;
    const pick = () => {
      raf = 0;
      const mid = window.innerHeight / 2;
      let best: string | null = null;
      let d = Infinity;
      items.current.forEach((el, id) => {
        const r = el.getBoundingClientRect();
        const dd = Math.abs(r.top + r.height / 2 - mid);
        if (dd < d) {
          d = dd;
          best = id;
        }
      });
      if (best) setActive(best);
    };
    const onScroll = () => void (raf ||= requestAnimationFrame(pick));
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    pick();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  const cur = ALL.find((f) => f.id === active)!;
  const idx = ALL.findIndex((f) => f.id === active);

  return (
    <SitePage>
      <section className="mx-auto max-w-[1180px] px-5 pt-[8vh] pb-[6vh] sm:px-8">
        <Reveal>
          <div className="font-mono text-[11px] tracking-[0.18em] text-[#4cc9ff]">FEATURES</div>
          <h1 className="mt-5 max-w-[900px] text-[clamp(38px,6vw,84px)] leading-[0.96] font-semibold tracking-[-0.05em]">
            Four jobs. <span className="text-[#7c87b3]">Fifteen ways it does them.</span>
          </h1>
        </Reveal>
        <Reveal delay={150}>
          <div className="mt-8 flex flex-wrap gap-2">
            {JOBS.map((j) => (
              <a key={j.job} href={`#${j.job.toLowerCase()}`} className="rounded-full border px-4 py-1.5 text-[14px] transition-colors hover:bg-white/5" style={{ borderColor: `${j.c}66`, color: j.c }}>
                {j.job}
              </a>
            ))}
          </div>
        </Reveal>
      </section>

      <section className="mx-auto grid max-w-[1180px] gap-10 px-5 pb-[20vh] sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          {JOBS.map((j) => (
            <div key={j.job} id={j.job.toLowerCase()} className="scroll-mt-24 pt-[10vh] first:pt-0">
              <div className="font-mono text-[11px] tracking-[0.18em]" style={{ color: j.c }}>
                {j.job.toUpperCase()}
              </div>
              <h2 className="mt-2 text-[clamp(28px,3.4vw,44px)] leading-[1.02] font-semibold tracking-[-0.035em]">{j.verb}</h2>
              <div className="mt-6">
                {j.items.map((f) => {
                  const on = f.id === active;
                  return (
                    <a
                      key={f.id}
                      href={f.href}
                      data-id={f.id}
                      ref={(el) => void (el && items.current.set(f.id, el))}
                      className="group relative block border-l-2 py-[7vh] pl-6 transition-all duration-500"
                      style={{ borderColor: on ? j.c : "rgba(160,180,255,.12)", opacity: on ? 1 : 0.4 }}
                    >
                      <div className="flex items-center gap-2 text-[clamp(22px,2.4vw,30px)] font-semibold tracking-tight">
                        {f.name}
                        <ArrowUpRight size={20} className="text-[#5d6a90] transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#eef2ff]" />
                      </div>
                      <p className="mt-2 max-w-[440px] text-[16px] leading-relaxed text-[#b9c2e6]">{f.line}</p>
                      {/* phones and tablets: the demo sits under its feature */}
                      <div className="mt-5 rounded-2xl border border-white/10 bg-[#0a1024] p-5 lg:hidden">{on && <f.Demo />}</div>
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden lg:block">
          <div className="sticky top-[14vh]">
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-[#0d1530] to-[#080d1d] p-7 shadow-[0_40px_120px_-40px_rgba(76,201,255,.25)]">
              <div className="mb-5 flex items-center gap-2 font-mono text-[11px] tracking-[0.14em]">
                <span className="h-2 w-2 animate-pulse rounded-full" style={{ background: cur.c }} />
                <span style={{ color: cur.c }}>{cur.job.toUpperCase()}</span>
                <span className="text-[#5d6a90]">· {cur.name.toUpperCase()}</span>
                <span className="ml-auto text-[#5d6a90] tabular-nums">
                  {String(idx + 1).padStart(2, "0")} / {ALL.length}
                </span>
              </div>
              <div key={cur.id} className="stage-in min-h-[330px] text-[#eef2ff]">
                <cur.Demo />
              </div>
              <div className="mt-6 flex gap-1">
                {ALL.map((f) => (
                  <span key={f.id} className="h-1 flex-1 rounded-full transition-all duration-500" style={{ background: f.id === active ? f.c : ALL.indexOf(f) < idx ? `${f.c}66` : "rgba(160,180,255,.1)" }} />
                ))}
              </div>
            </div>
            <a href={cur.href} className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-medium text-[#9aa6c8] transition-colors hover:text-[#eef2ff]">
              Open {cur.name} in the app <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      </section>

      <section className="px-5 pb-[14vh] text-center sm:px-8">
        <Reveal>
          <p className="mx-auto max-w-[760px] text-[clamp(28px,4vw,48px)] leading-[1.05] font-semibold tracking-[-0.035em]">AI reads. Rules decide. A clinician signs off.</p>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#9aa6c8]">All patients are fictional. Every message is simulated. CareThread supports clinical judgment; it is not a medical device.</p>
          <a href="/app/upload" className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-[#4cc9ff] px-6 text-[15px] font-semibold text-[#04121a] transition-transform hover:scale-[1.03]">
            Open the app <ArrowUpRight size={16} />
          </a>
        </Reveal>
      </section>
    </SitePage>
  );
}
