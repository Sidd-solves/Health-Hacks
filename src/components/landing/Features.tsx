"use client";

import { animate, createDraggable, createTimeline, stagger, utils } from "animejs";
import {
  BellOff,
  CalendarX2,
  Check,
  Clock3,
  Cpu,
  FilePlus2,
  GitCompareArrows,
  History,
  Network,
  Quote,
  RefreshCcw,
  RotateCcw,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Reveal, SplitHeadline, useInView, useSpotlight, useTilt } from "./motion";

function Tile({ c, className = "", icon: Icon, k, title, children }: { c: string; className?: string; icon: typeof Network; k: string; title: string; children: ReactNode }) {
  const spot = useSpotlight<HTMLDivElement>();
  const tilt = useTilt<HTMLDivElement>(4);
  return (
    <div data-reveal="scale" className={className} style={{ perspective: 1000 }}>
      <div ref={tilt} className="h-full" style={{ transformStyle: "preserve-3d" }}>
      <div
        ref={spot}
        className="spot glass group relative flex h-full flex-col overflow-hidden rounded-2xl p-4 transition-shadow duration-500 hover:shadow-[0_20px_60px_-20px_var(--c)]"
        style={{ ["--c" as string]: c }}
      >
        <div className="flex items-center gap-2">
          <span className="tint grid h-7 w-7 place-items-center rounded-lg transition-transform duration-500 group-hover:rotate-[-8deg] group-hover:scale-110">
            <Icon size={14} style={{ color: c }} />
          </span>
          <span className="label" style={{ color: c }}>
            {k}
          </span>
        </div>
        <div className="mt-2 text-[17px] font-semibold leading-snug tracking-tight">{title}</div>
        <div className="mt-3 flex-1">{children}</div>
      </div>
      </div>
    </div>
  );
}

/* ---------------- Living case map ---------------- */
type N = { id: string; x: number; y: number; t: string; c: string };
const NODES: N[] = [
  { id: "concern", x: 70, y: 60, t: "Concern · pneumonia?", c: "#a08cff" },
  { id: "order", x: 240, y: 40, t: "CT chest ordered", c: "#4cc9ff" },
  { id: "report", x: 400, y: 80, t: "CT report", c: "#2de2c3" },
  { id: "finding", x: 380, y: 190, t: "8 mm nodule", c: "#ffb547" },
  { id: "task", x: 210, y: 220, t: "Follow-up CT", c: "#ffb547" },
  { id: "barrier", x: 60, y: 190, t: "No ride", c: "#ff8a3d" },
  { id: "ortho", x: 70, y: 290, t: "Ortho visit", c: "#ff5c7a" },
  { id: "owner", x: 330, y: 300, t: "Owner: ?", c: "#a08cff" },
];
const EDGES: { a: string; b: string; t: string; uncertain?: boolean; bad?: boolean }[] = [
  { a: "concern", b: "order", t: "investigates" },
  { a: "order", b: "report", t: "result of" },
  { a: "report", b: "finding", t: "found in" },
  { a: "finding", b: "task", t: "recommended by" },
  { a: "barrier", b: "task", t: "blocked by" },
  { a: "ortho", b: "task", t: "not a match", bad: true },
  { a: "task", b: "owner", t: "assigned to?", uncertain: true },
];

export function CaseMap() {
  const ref = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<string>("task");
  const [evidence, setEvidence] = useState(false);
  const [ownerOk, setOwnerOk] = useState<boolean | null>(null);
  const [inView, seen] = useInView<HTMLDivElement>(0.3);

  useEffect(() => {
    if (!seen || !ref.current) return;
    const svg = ref.current;
    animate(svg.querySelectorAll(".n"), { opacity: [0, 1], scale: [0, 1], delay: stagger(90), duration: 700, ease: "outBack(2)" });
    animate(svg.querySelectorAll(".e"), { strokeDashoffset: [300, 0], opacity: [0, 1], delay: stagger(110, { start: 400 }), duration: 900, ease: "inOutQuart" });
  }, [seen]);

  const linked = new Set<string>([sel]);
  EDGES.forEach((e) => {
    if (e.a === sel) linked.add(e.b);
    if (e.b === sel) linked.add(e.a);
  });
  if (evidence && (sel === "task" || sel === "evidence")) linked.add("evidence").add("task");

  const addEvidence = () => {
    if (evidence) return;
    setEvidence(true);
    setSel("evidence");
    requestAnimationFrame(() => {
      const svg = ref.current!;
      animate(svg.querySelector(".ev-node")!, { opacity: [0, 1], scale: [0, 1.25, 1], duration: 1000, ease: "outElastic(1,.5)" });
      animate(svg.querySelector(".ev-edge")!, { strokeDashoffset: [300, 0], duration: 900, ease: "inOutQuart" });
      animate(svg.querySelector(".task-ring")!, { scale: [1, 2.4], opacity: [0.9, 0], duration: 1200, ease: "outExpo" });
    });
  };
  const reset = () => {
    setEvidence(false);
    setOwnerOk(null);
    setSel("task");
  };

  const pos = (id: string) => (id === "evidence" ? { x: 450, y: 270 } : NODES.find((n) => n.id === id)!);
  const taskColor = evidence ? "#3be48b" : "#ffb547";

  return (
    <div ref={inView}>
      <svg ref={ref} viewBox="0 0 520 340" className="w-full select-none">
        {EDGES.map((e) => {
          const A = pos(e.a);
          const B = pos(e.b);
          const on = linked.has(e.a) && linked.has(e.b);
          const col = e.bad ? "#ff5c7a" : e.uncertain ? (ownerOk === true ? "#3be48b" : "#a08cff") : on ? "#4cc9ff" : "#7c87b3";
          const mx = (A.x + B.x) / 2;
          const my = (A.y + B.y) / 2 - 18;
          if (e.uncertain && ownerOk === false) return null;
          return (
            <g key={e.a + e.b}>
              <path className="e" d={`M${A.x} ${A.y} Q ${mx} ${my} ${B.x} ${B.y}`} stroke={col} strokeOpacity={on ? 0.95 : 0.3} strokeWidth={on ? 2 : 1.2} fill="none" strokeDasharray={e.uncertain && ownerOk !== true ? "5 5" : "300"} style={{ transition: "stroke-opacity .4s, stroke-width .4s" }} />
              {on && (
                <text x={mx} y={my + 4} textAnchor="middle" className="fill-ink-2 text-[10px]" style={{ paintOrder: "stroke", stroke: "#0a1024", strokeWidth: 4 }}>
                  {e.t}
                </text>
              )}
            </g>
          );
        })}
        {evidence && (
          <path className="ev-edge" d={`M450 270 Q 330 260 210 220`} stroke="#3be48b" strokeWidth="2" fill="none" strokeDasharray="300" />
        )}
        {NODES.map((n) => {
          const on = linked.has(n.id);
          const c = n.id === "task" ? taskColor : n.id === "owner" && ownerOk ? "#3be48b" : n.c;
          const label = n.id === "task" && evidence ? "Follow-up CT · evidence found" : n.id === "owner" && ownerOk ? "Owner: Jordan P." : n.t;
          return (
            <g key={n.id} className="n cursor-pointer" style={{ transformOrigin: `${n.x}px ${n.y}px`, opacity: 0 }} onClick={() => setSel(n.id)}>
              {n.id === "task" && <circle className="task-ring" cx={n.x} cy={n.y} r={12} fill="none" stroke={taskColor} style={{ transformOrigin: `${n.x}px ${n.y}px` }} opacity="0" />}
              <circle cx={n.x} cy={n.y} r={on ? 11 : 8} fill={c} fillOpacity={on ? 1 : 0.5} style={{ filter: on ? `drop-shadow(0 0 8px ${c})` : "none", transition: "all .4s" }} />
              <text x={n.x} y={n.y + 26} textAnchor="middle" className="text-[11px] font-medium" fill={on ? "#eef2ff" : "#7c87b3"} style={{ transition: "fill .4s" }}>
                {label}
              </text>
            </g>
          );
        })}
        {evidence && (
          <g className="ev-node cursor-pointer" style={{ transformOrigin: "450px 270px" }} onClick={() => setSel("evidence")}>
            <circle cx={450} cy={270} r={11} fill="#3be48b" style={{ filter: "drop-shadow(0 0 10px #3be48b)" }} />
            <text x={450} y={296} textAnchor="middle" className="text-[11px] font-medium" fill="#eef2ff">
              CT Oct 20 · stable
            </text>
          </g>
        )}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <button onClick={addEvidence} disabled={evidence} className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-night transition-opacity disabled:opacity-40" style={{ background: "var(--brand)" }}>
          <FilePlus2 size={13} /> New document arrives
        </button>
        {ownerOk === null ? (
          <>
            <span className="text-[11px] text-ink-3">Uncertain link:</span>
            <button onClick={() => setOwnerOk(true)} className="h-8 rounded-lg bg-emerald/10 px-2.5 text-[11.5px] font-semibold text-emerald">
              Accept owner
            </button>
            <button onClick={() => setOwnerOk(false)} className="h-8 rounded-lg bg-white/5 px-2.5 text-[11.5px] text-ink-2">
              Reject
            </button>
          </>
        ) : (
          <span className="text-[11.5px] text-ink-3">{ownerOk ? "Owner accepted by you · recorded" : "Link rejected · recorded"}</span>
        )}
        <button onClick={reset} className="ml-auto grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-ink-3 hover:text-ink" aria-label="Reset map">
          <RotateCcw size={13} />
        </button>
      </div>
      <div className="mt-1 text-[11px] text-ink-3">Click any node to see what it connects to.</div>
    </div>
  );
}

/* ---------------- Time travel ---------------- */
const MONTHS = ["Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const KNOWN: { m: number; t: string; c: string }[] = [
  { m: 0, t: "Concern: evaluate for pneumonia", c: "var(--violet)" },
  { m: 0, t: "CT report: 8 mm nodule, follow-up 6–12 mo", c: "var(--amber)" },
  { m: 2, t: "Ortho visit (unrelated)", c: "var(--rose)" },
  { m: 6, t: "Follow-up window opens Sep 9", c: "var(--amber)" },
  { m: 6, t: "Patient: “no ride to the scan”", c: "var(--orange)" },
  { m: 7, t: "CT Oct 20: nodule stable", c: "var(--emerald)" },
];
export function TimeTravel() {
  const track = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const [m, setM] = useState(8);
  useEffect(() => {
    const tr = track.current!;
    const kn = knob.current!;
    const w = () => tr.clientWidth - kn.clientWidth;
    utils.set(kn, { x: w() });
    const d = createDraggable(kn, {
      container: tr,
      y: false,
      releaseEase: "outElastic(1,.6)",
      snap: () => w() / (MONTHS.length - 1),
      onUpdate: (dr) => setM(Math.round((dr.x / Math.max(1, w())) * (MONTHS.length - 1))),
    });
    return () => {
      d.revert();
    };
  }, []);
  const visible = KNOWN.filter((k) => k.m <= m);
  return (
    <div>
      <div ref={track} className="relative h-10">
        <div className="absolute inset-x-3 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/5" />
        <div className="absolute left-3 top-1/2 h-1 -translate-y-1/2 rounded-full transition-[width] duration-150" style={{ width: `calc(${(m / (MONTHS.length - 1)) * 100}% - ${(m / (MONTHS.length - 1)) * 24}px)`, background: "var(--brand)" }} />
        <div ref={knob} className="absolute top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-grab place-items-center rounded-full bg-ink shadow-[0_0_20px_rgba(76,201,255,.7)] active:cursor-grabbing">
          <History size={13} className="text-night" />
        </div>
      </div>
      <div className="flex justify-between px-1 text-[10px] text-ink-3">
        {MONTHS.map((x, i) => (
          <span key={x} className={i === m ? "font-bold text-ink" : ""}>
            {x}
          </span>
        ))}
      </div>
      <div className="mt-2.5 text-[11px] text-ink-3">
        What CareThread knew on <b className="text-ink">{MONTHS[m]} 2026</b>:
      </div>
      <div className="mt-1.5 space-y-1">
        {KNOWN.map((k) => {
          const on = k.m <= m;
          return (
            <div key={k.t} className="flex items-center gap-2 text-[12px] transition-all duration-500" style={{ opacity: on ? 1 : 0.15, transform: on ? "none" : "translateX(8px)" }}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: k.c }} />
              {k.t}
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-[10.5px] text-ink-3">{visible.length} of {KNOWN.length} facts known · history is never overwritten</div>
    </div>
  );
}

/* ---------------- Every claim cited ---------------- */
export function Cited() {
  const [hover, setHover] = useState<number | null>(null);
  const claims = [
    { t: "A follow-up chest CT was recommended.", q: "Recommend follow-up chest CT in 6–12 months.", src: "CT report · Mar 9 · ¶3" },
    { t: "The original concern was pneumonia.", q: "Will evaluate for community-acquired pneumonia.", src: "Visit note · Mar 2" },
    { t: "Transport is blocking the scan.", q: "no ride to the imaging center since my daughter moved", src: "Portal message · Sep 15" },
  ];
  return (
    <div className="space-y-1.5">
      {claims.map((c, i) => (
        <div key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} className="cursor-help rounded-lg px-2 py-1.5 transition-colors duration-300 hover:bg-white/[0.04]">
          <div className="flex items-center gap-1.5 text-[12.5px]">
            <span className="border-b border-dashed border-teal/60">{c.t}</span>
            <sup className="text-[9px] font-bold text-teal">[{i + 1}]</sup>
          </div>
          <div className={`grid transition-all duration-500 ${hover === i ? "mt-1.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
            <div className="overflow-hidden">
              <div className="tint rounded-md p-2" style={{ ["--c" as string]: "var(--teal)" }}>
                <div className="mono text-[11px] text-ink">
                  <Quote size={10} className="mr-1 inline text-teal" />
                  {c.q}
                </div>
                <div className="mt-0.5 text-[10px] text-ink-3">{c.src}</div>
              </div>
            </div>
          </div>
        </div>
      ))}
      <div className="px-2 text-[10.5px] text-ink-3">Hover a claim to see its source.</div>
    </div>
  );
}

/* ---------------- Contradiction ---------------- */
export function Contradiction() {
  const [ref, seen] = useInView<HTMLDivElement>(0.5);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const tl = createTimeline({ loop: true, loopDelay: 2500 });
    tl.add(ref.current.querySelectorAll(".side"), { opacity: [0.3, 1], translateY: [10, 0], delay: stagger(200), duration: 600 })
      .add(ref.current.querySelectorAll(".mark"), { backgroundSize: ["0% 100%", "100% 100%"], delay: stagger(250), duration: 700, ease: "inOutQuart" })
      .add(ref.current.querySelector(".vs")!, { scale: [0, 1.2, 1], rotate: [-90, 0], duration: 700, ease: "outBack(2)" }, "-=500")
      .add(ref.current.querySelectorAll(".mark"), { backgroundSize: "0% 100%", duration: 400, delay: 2400 })
      .add(ref.current.querySelector(".vs")!, { scale: 0, duration: 300 }, "<");
  }, [seen, ref]);
  const mark = "mark rounded px-0.5 text-ink";
  const bg = (c: string) => ({ backgroundImage: `linear-gradient(90deg, ${c}, ${c})`, backgroundRepeat: "no-repeat", backgroundSize: "0% 100%" });
  return (
    <div ref={ref} className="relative grid grid-cols-2 gap-2">
      <div className="side rounded-lg bg-white/[0.03] p-2">
        <div className="label mb-1">Referral log · Jun 3</div>
        <p className="mono text-[10.5px] leading-relaxed text-ink-3">
          Pulm referral <span className={mark} style={bg("rgba(45,226,195,.32)")}>completed</span>, pt seen.
        </p>
      </div>
      <div className="side rounded-lg bg-white/[0.03] p-2">
        <div className="label mb-1">Clinic note · Jun 10</div>
        <p className="mono text-[10.5px] leading-relaxed text-ink-3">
          Pulm appt <span className={mark} style={bg("rgba(255,92,122,.35)")}>canceled</span> by clinic.
        </p>
      </div>
      <span className="vs absolute left-1/2 top-1/2 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-rose/50 bg-night text-[10px] font-bold text-rose" style={{ transform: "scale(0)" }}>
        ≠
      </span>
      <div className="col-span-2 text-[11px] text-ink-3">Both shown, with dates and sources. Never silently merged.</div>
    </div>
  );
}

/* ---------------- False completion ---------------- */
export function FalseCompletion() {
  const [ref, seen] = useInView<HTMLDivElement>(0.5);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const tl = createTimeline({ loop: true, loopDelay: 2200 });
    tl.add(ref.current.querySelector(".appt")!, { translateX: [-30, 0], opacity: [0, 1], duration: 700, ease: "outExpo" })
      .add(ref.current.querySelector(".slot")!, { borderColor: ["rgba(160,180,255,.25)", "#ff5c7a"], duration: 300 })
      .add(ref.current.querySelector(".appt")!, { translateX: [0, -8, 8, -6, 6, 0], duration: 500 })
      .add(ref.current.querySelector(".why")!, { opacity: [0, 1], translateY: [6, 0], duration: 500 })
      .add([ref.current.querySelector(".appt")!, ref.current.querySelector(".why")!], { opacity: 0, duration: 400, delay: 2200 })
      .add(ref.current.querySelector(".slot")!, { borderColor: "rgba(160,180,255,.25)", duration: 300 }, "<");
  }, [seen, ref]);
  return (
    <div ref={ref}>
      <div className="slot flex items-center gap-2 rounded-lg border border-dashed p-2" style={{ borderColor: "rgba(160,180,255,.25)" }}>
        <span className="text-[11px] text-ink-3">Needs:</span>
        <span className="text-[12px] font-medium">Chest CT</span>
        <div className="appt ml-auto flex items-center gap-1 rounded-md bg-rose/10 px-2 py-1 text-[11px] text-rose opacity-0">
          <CalendarX2 size={11} /> Ortho visit
        </div>
      </div>
      <div className="why mt-1.5 text-[11px] text-ink-3 opacity-0">
        <b className="text-rose">Rejected:</b> wrong test, wrong body part. Task stays open.
      </div>
    </div>
  );
}

/* ---------------- Restraint ---------------- */
export function Restraint() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-emerald/10">
        <BellOff size={20} className="text-emerald" />
        <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-emerald text-night">
          <Check size={11} strokeWidth={3} />
        </span>
      </div>
      <div className="text-[12px] leading-relaxed text-ink-3">
        Daniel&apos;s MRI was done on time and reviewed. <b className="text-ink">Zero alerts.</b> A false alarm counts as a failure, same as a miss.
      </div>
    </div>
  );
}

/* ---------------- AI runs ---------------- */
const RUNS = ["Validate input", "Extract concerns", "Find incidental", "Check completeness", "Assess uncertainty", "Review completion"];
export function AIRuns() {
  const [i, setI] = useState(0);
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  useEffect(() => {
    if (!seen) return;
    const id = setInterval(() => setI((x) => (x + 1) % (RUNS.length + 3)), 700);
    return () => clearInterval(id);
  }, [seen]);
  return (
    <div ref={ref} className="space-y-1">
      {RUNS.map((r, k) => {
        const state = k < i ? "done" : k === i ? "run" : "wait";
        return (
          <div key={r} className="flex items-center gap-2 text-[11.5px]">
            <span className="grid h-4 w-4 place-items-center">
              {state === "done" ? <Check size={12} className="text-emerald" /> : state === "run" ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-sky border-t-transparent" /> : <span className="h-1.5 w-1.5 rounded-full bg-ink-3/50" />}
            </span>
            <span className={state === "wait" ? "text-ink-3" : "text-ink"}>{r}</span>
            {state === "done" && <span className="mono ml-auto text-[10px] text-ink-3">{(0.4 + k * 0.23).toFixed(1)}s</span>}
          </div>
        );
      })}
      <div className="pt-1 text-[10.5px] text-ink-3">Example run. In the app, this list mirrors real model calls.</div>
    </div>
  );
}

/* ---------------- Amended report ---------------- */
export function Amended() {
  const [amended, setAmended] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const flip = () => {
    setAmended((a) => !a);
    animate(ref.current!.querySelector(".state")!, { rotateX: [90, 0], opacity: [0, 1], duration: 600, ease: "outBack(2)" });
  };
  return (
    <div ref={ref}>
      <div className="state flex items-center gap-2 rounded-lg p-2" style={{ background: amended ? "rgba(255,181,71,.1)" : "rgba(59,228,139,.1)" }}>
        {amended ? <RefreshCcw size={13} className="text-amber" /> : <Check size={13} className="text-emerald" />}
        <span className={`text-[12px] font-semibold ${amended ? "text-amber" : "text-emerald"}`}>{amended ? "Reopened · evidence was amended" : "Verified · CT Oct 20"}</span>
      </div>
      <button onClick={flip} className="mt-2 h-8 rounded-lg bg-white/5 px-2.5 text-[11.5px] font-medium text-ink-2 hover:text-ink">
        {amended ? "Undo" : "Radiology amends the report"}
      </button>
      <div className="mt-1.5 text-[10.5px] text-ink-3">Corrections never erase history. They trigger a re-check.</div>
    </div>
  );
}

export default function Features() {
  return (
    <section id="features" className="relative scroll-mt-20 px-4 py-24 sm:px-6 sm:py-32">
      <div className="relative mx-auto max-w-6xl">
        <div className="label flex items-center gap-2" style={{ color: "var(--teal)" }}>
          <span className="pulse-dot" style={{ ["--c" as string]: "var(--teal)", width: 6, height: 6 }} />
          Features
        </div>
        <SplitHeadline className="mt-3 max-w-3xl text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[54px]">
          Detection when it matters. Restraint when it doesn&apos;t.
        </SplitHeadline>

        <Reveal className="mt-12 grid auto-rows-auto gap-3 md:grid-cols-6" gap={80}>
          <Tile c="var(--sky)" icon={Network} k="Living case map" title="See how everything connects." className="md:col-span-4 md:row-span-2">
            <CaseMap />
          </Tile>
          <Tile c="var(--violet)" icon={Clock3} k="Time travel" title="What did we know, and when?" className="md:col-span-2 md:row-span-2">
            <TimeTravel />
          </Tile>
          <Tile c="var(--teal)" icon={Quote} k="Every claim cited" title="Click a sentence, see the source." className="md:col-span-2">
            <Cited />
          </Tile>
          <Tile c="var(--rose)" icon={GitCompareArrows} k="Contradictions" title="When it spots records that disagree, you see both." className="md:col-span-2">
            <Contradiction />
          </Tile>
          <Tile c="var(--rose)" icon={CalendarX2} k="False completion" title="Progress that isn't, caught." className="md:col-span-2">
            <FalseCompletion />
          </Tile>
          <Tile c="var(--emerald)" icon={BellOff} k="Restraint" title="No alert. Correctly." className="md:col-span-2">
            <Restraint />
          </Tile>
          <Tile c="var(--sky)" icon={Cpu} k="AI, inspectable" title="Every step it ran, on the record." className="md:col-span-2">
            <AIRuns />
          </Tile>
          <Tile c="var(--amber)" icon={RefreshCcw} k="Changed records" title="Amended report? It reopens itself." className="md:col-span-2">
            <Amended />
          </Tile>
        </Reveal>
      </div>
    </section>
  );
}
