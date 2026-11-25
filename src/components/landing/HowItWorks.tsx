"use client";

import { animate, createDrawable, createTimeline, stagger } from "animejs";
import {
  BadgeCheck,
  CalendarX2,
  Car,
  CheckCircle2,
  FileScan,
  FileText,
  FolderInput,
  MessageSquareText,
  Pencil,
  Quote,
  ScanSearch,
  Send,
  ShieldCheck,
  Sparkles,
  Stamp,
  Upload,
  UserCheck,

} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

const STEPS = [
  {
    k: "Bring it in",
    title: "Every record, one case.",
    body: "Upload, paste, or pull from a connected system. Before anything joins the case, you confirm the patient, the type, the dates and the source. An old report uploaded today never looks like a new exam.",
    c: "var(--sky)",
    icon: FolderInput,
  },
  {
    k: "Understand",
    title: "The original question, recovered.",
    body: "CareThread finds why each test was ordered and links every result back to it. Every sentence it writes points to the exact passage it came from. “Evaluate for” never becomes a diagnosis.",
    c: "var(--violet)",
    icon: ScanSearch,
  },
  {
    k: "Find the gap",
    title: "What's still unfinished, and why.",
    body: "The buried follow-up recommendation. The appointment that only looks like progress. The “no ride” hiding in a portal message. The task nobody accepted.",
    c: "var(--amber)",
    icon: Sparkles,
  },
  {
    k: "Move it",
    title: "The right person, the right next step.",
    body: "A focused proposal: what needs doing, why, the evidence, who should do it. You edit, approve, defer or reject. A draft is never a sent message, and a sent message is never proof it was read.",
    c: "var(--orange)",
    icon: Send,
  },
  {
    k: "Prove it",
    title: "Closed with evidence, not a checkbox.",
    body: "When the follow-up really happens, CareThread shows the document that proves it, and a clinician signs off. If that report is later amended, the case reopens itself.",
    c: "var(--emerald)",
    icon: BadgeCheck,
  },
];

function Panel({ children, c }: { children: ReactNode; c: string }) {
  return (
    <div className="beam glass relative w-full rounded-2xl p-4" style={{ ["--c" as string]: c }}>
      {children}
    </div>
  );
}

/* ---------- Scene 1: documents fly in and get confirmed ---------- */
export function SceneIngest() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const tl = createTimeline();
    tl.add(el.querySelector(".drop")!, { opacity: [0, 1], scale: [0.9, 1], duration: 600, ease: "outExpo" })
      .add(el.querySelectorAll(".doc"), { opacity: [0, 1], translateY: [-60, 0], rotate: { from: stagger([-14, 14]), to: 0 }, delay: stagger(160), duration: 900, ease: "outBounce" }, "-=200")
      .add(el.querySelectorAll(".chk"), { opacity: [0, 1], scale: [0, 1], delay: stagger(140), duration: 500, ease: "outBack(3)" }, "-=300")
      .add(el.querySelector(".warn")!, { opacity: [0, 1], translateX: [20, 0], duration: 600, ease: "outExpo" });
    return () => {
      tl.revert();
    };
  }, []);
  const docs = [
    { t: "Visit note", d: "Mar 2 · Dr. Chen", icon: FileText, c: "var(--violet)" },
    { t: "CT chest report", d: "Mar 9 · Radiology", icon: FileScan, c: "var(--teal)" },
    { t: "Portal message", d: "Sep 15 · Patient", icon: MessageSquareText, c: "var(--orange)" },
  ];
  return (
    <div ref={ref}>
      <Panel c="var(--sky)">
        <div className="drop flex items-center gap-3 rounded-xl border border-dashed border-sky/40 bg-sky/5 px-3 py-3 opacity-0">
          <span className="tint grid h-9 w-9 place-items-center rounded-lg" style={{ ["--c" as string]: "var(--sky)" }}>
            <Upload size={15} className="text-sky" />
          </span>
          <div>
            <div className="text-[13px] font-semibold">Drop records here</div>
            <div className="text-[11px] text-ink-3">PDF, scans, text, or a connected FHIR source</div>
          </div>
        </div>
        <div className="mt-3 space-y-1.5">
          {docs.map((d) => (
            <div key={d.t} className="doc flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-2 opacity-0">
              <d.icon size={14} style={{ color: d.c }} />
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium">{d.t}</div>
                <div className="text-[10.5px] text-ink-3">{d.d}</div>
              </div>
              <div className="flex gap-1">
                {["Patient", "Type", "Dates", "Source"].map((x) => (
                  <span key={x} className="chk rounded bg-emerald/10 px-1 py-0.5 text-[9px] font-semibold text-emerald opacity-0">
                    {x}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="warn tint mt-2.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-[11.5px] opacity-0" style={{ ["--c" as string]: "var(--amber)" }}>
          <CalendarX2 size={13} className="text-amber" />
          <span>
            <b className="text-amber">Page 2 unreadable.</b> <span className="text-ink-3">Flagged for review, not guessed.</span>
          </span>
        </div>
      </Panel>
    </div>
  );
}

/* ---------- Scene 2: the AI cites the exact passage ---------- */
export function SceneUnderstand() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const [link] = createDrawable(el.querySelectorAll(".link"));
    const tl = createTimeline();
    tl.add(el.querySelector(".src")!, { opacity: [0, 1], translateY: [16, 0], duration: 700, ease: "outExpo" })
      .add(el.querySelector(".hl")!, { backgroundSize: ["0% 100%", "100% 100%"], duration: 900, ease: "inOutQuart" })
      .add(link, { draw: ["0 0", "0 1"], duration: 700, ease: "inOutQuart" }, "-=300")
      .add(el.querySelector(".claim")!, { opacity: [0, 1], scale: [0.92, 1], duration: 800, ease: "outElastic(1,.6)" }, "-=200")
      .add(el.querySelectorAll(".chip"), { opacity: [0, 1], translateY: [8, 0], delay: stagger(120), duration: 500 }, "-=400");
    return () => {
      tl.revert();
    };
  }, []);
  return (
    <div ref={ref} className="relative">
      <Panel c="var(--violet)">
        <div className="src opacity-0">
          <div className="label mb-1.5 flex items-center gap-1.5">
            <FileText size={11} /> Visit note · Mar 2 · Dr. Amara Chen
          </div>
          <p className="mono text-[11.5px] leading-relaxed text-ink-3">
            58F, 3 wks productive cough, low-grade fever. Lungs w/ scattered rhonchi R base.{" "}
            <span className="hl rounded px-0.5 text-ink" style={{ backgroundImage: "linear-gradient(90deg, rgba(160,140,255,.35), rgba(160,140,255,.35))", backgroundRepeat: "no-repeat", backgroundSize: "0% 100%" }}>
              Will evaluate for community-acquired pneumonia.
            </span>{" "}
            Order CT chest, CBC. RTC 1 wk.
          </p>
        </div>
        <svg className="my-1 h-8 w-full" viewBox="0 0 300 32" preserveAspectRatio="none" aria-hidden>
          <path className="link" d="M150 0 C 150 16, 60 12, 60 32" stroke="var(--violet)" strokeWidth="1.5" fill="none" strokeDasharray="4 3" />
        </svg>
        <div className="claim tint rounded-xl p-3 opacity-0" style={{ ["--c" as string]: "var(--violet)" }}>
          <div className="flex items-center gap-2">
            <Quote size={13} className="text-violet" />
            <span className="text-[13px] font-semibold">Concern: pneumonia</span>
            <span className="ml-auto rounded-full bg-violet/15 px-2 py-0.5 text-[10px] font-bold uppercase text-violet">Investigating</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="chip rounded-md bg-white/5 px-1.5 py-0.5 text-[10.5px] text-ink-2 opacity-0">Documented fact</span>
            <span className="chip rounded-md bg-sky/10 px-1.5 py-0.5 text-[10.5px] text-sky opacity-0">→ CT chest</span>
            <span className="chip rounded-md bg-teal/10 px-1.5 py-0.5 text-[10.5px] text-teal opacity-0">→ CBC</span>
            <span className="chip rounded-md bg-white/5 px-1.5 py-0.5 text-[10.5px] text-ink-3 opacity-0">Not a diagnosis</span>
          </div>
        </div>
      </Panel>
    </div>
  );
}

/* ---------- Scene 3: the gap lights up ---------- */
export function SceneGap() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const tl = createTimeline();
    tl.add(el.querySelectorAll(".row"), { opacity: [0, 1], translateX: [-24, 0], delay: stagger(220), duration: 700, ease: "outExpo" })
      .add(el.querySelector(".strike")!, { scaleX: [0, 1], duration: 500, ease: "inOutQuart" })
      .add(el.querySelector(".gap")!, { opacity: [0, 1], scale: [0.85, 1], duration: 800, ease: "outElastic(1,.55)" });
    const pulse = animate(el.querySelector(".ring")!, { scale: [1, 1.6], opacity: [0.7, 0], duration: 1600, loop: true, ease: "outQuad", delay: 1600 });
    return () => {
      tl.revert();
      pulse.revert();
    };
  }, []);
  return (
    <div ref={ref}>
      <Panel c="var(--amber)">
        <div className="row tint rounded-xl p-3 opacity-0" style={{ ["--c" as string]: "var(--amber)" }}>
          <div className="flex items-center gap-2">
            <span className="relative">
              <Sparkles size={14} className="text-amber" />
              <span className="ring absolute inset-0 rounded-full border border-amber" />
            </span>
            <span className="text-[13px] font-semibold">Incidental: 8 mm nodule, right upper lobe</span>
          </div>
          <p className="mono mt-1.5 text-[11px] text-ink-3">&ldquo;Recommend follow-up chest CT in 6–12 months.&rdquo;</p>
          <div className="mt-1.5 text-[11px] text-amber">Window: Sep 9, 2026 → Mar 9, 2027 · both ends kept</div>
        </div>
        <div className="row mt-2 rounded-xl bg-white/[0.03] p-3 opacity-0">
          <div className="relative flex items-center gap-2">
            <CalendarX2 size={14} className="text-rose" />
            <span className="text-[13px] font-medium">Ortho visit · May 20 · attended</span>
            <span className="strike absolute left-6 right-0 top-1/2 h-px origin-left scale-x-0 bg-rose" />
          </div>
          <p className="mt-1 text-[11px] text-ink-3">Knee pain. Not a chest CT, so it can&apos;t close this task.</p>
        </div>
        <div className="row mt-2 rounded-xl bg-white/[0.03] p-3 opacity-0">
          <div className="flex items-center gap-2">
            <Car size={14} className="text-orange" />
            <span className="text-[13px] font-medium">Barrier: transportation</span>
            <span className="ml-auto text-[10px] text-ink-3">patient-reported</span>
          </div>
          <p className="mono mt-1 text-[11px] text-ink-3">&ldquo;no ride to the imaging center since my daughter moved&rdquo;</p>
        </div>
        <div className="gap mt-2.5 flex items-center justify-between rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 opacity-0">
          <span className="text-[12px] font-semibold text-amber">Still open · owner not confirmed</span>
          <span className="text-[10.5px] text-ink-3">3 reasons, all cited</span>
        </div>
      </Panel>
    </div>
  );
}

/* ---------- Scene 4: edit and approve an action ---------- */
export function SceneAct() {
  const ref = useRef<HTMLDivElement>(null);
  const [approved, setApproved] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    const tl = createTimeline();
    tl.add(el.querySelector(".card")!, { opacity: [0, 1], translateY: [24, 0], duration: 800, ease: "outExpo" })
      .add(el.querySelectorAll(".field"), { opacity: [0, 1], translateX: [12, 0], delay: stagger(120), duration: 500 }, "-=400")
      .add(el.querySelector(".caret")!, { opacity: [0, 1, 0, 1, 0, 1], duration: 1400 });
    return () => {
      tl.revert();
    };
  }, []);
  const approve = () => {
    if (approved) return;
    setApproved(true);
    const el = ref.current!;
    animate(el.querySelector(".btn")!, { scale: [1, 0.92, 1.04, 1], duration: 600, ease: "outElastic(1,.5)" });
    animate(el.querySelector(".states")!, { opacity: [0, 1], translateY: [10, 0], duration: 700, delay: 200, ease: "outExpo" });
    animate(el.querySelectorAll(".st"), { opacity: [0.2, 1], scale: [0.9, 1], delay: stagger(300, { start: 400 }), duration: 500, ease: "outBack(2)" });
  };
  return (
    <div ref={ref}>
      <Panel c="var(--orange)">
        <div className="card opacity-0">
          <div className="flex items-center gap-2">
            <span className="tint grid h-7 w-7 place-items-center rounded-lg" style={{ ["--c" as string]: "var(--orange)" }}>
              <Car size={13} className="text-orange" />
            </span>
            <div>
              <div className="text-[13px] font-semibold">Arrange a ride to the follow-up CT</div>
              <div className="text-[10.5px] text-ink-3">Proposed by AI · needs approval</div>
            </div>
          </div>
          <div className="mt-3 space-y-1.5 text-[11.5px]">
            <div className="field flex gap-2 opacity-0">
              <span className="w-16 shrink-0 text-ink-3">Why</span>
              <span>Transport barrier blocks an open follow-up</span>
            </div>
            <div className="field flex gap-2 opacity-0">
              <span className="w-16 shrink-0 text-ink-3">Who</span>
              <span className="flex items-center gap-1">
                <UserCheck size={12} className="text-emerald" /> Jordan Pike, care coordination
              </span>
            </div>
            <div className="field flex gap-2 opacity-0">
              <span className="w-16 shrink-0 text-ink-3">Draft</span>
              <span className="rounded-md bg-white/5 px-2 py-1 text-ink-2">
                Hi Rosa, we can book a free ride for your chest scan. Which day works best?<span className="caret ml-0.5 inline-block h-3 w-px translate-y-0.5 bg-ink opacity-0" />
              </span>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-1.5">
            <button onClick={approve} className="btn flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-night" style={{ background: approved ? "var(--emerald)" : "var(--brand)" }}>
              {approved ? <CheckCircle2 size={13} /> : <Send size={12} />}
              {approved ? "Approved" : "Approve and send"}
            </button>
            <button className="flex h-8 items-center gap-1 rounded-lg bg-white/5 px-2.5 text-[12px] text-ink-2">
              <Pencil size={11} /> Edit
            </button>
            <button className="h-8 rounded-lg px-2.5 text-[12px] text-ink-3">Defer</button>
          </div>
          <div className="states mt-3 flex items-center gap-1 text-[10.5px] opacity-0">
            {[
              { t: "Draft", c: "var(--ink-3)" },
              { t: "Approved", c: "var(--emerald)" },
              { t: "Sent · simulated", c: "var(--sky)" },
              { t: "Not yet read", c: "var(--ink-3)" },
            ].map((s, i) => (
              <span key={s.t} className="flex items-center gap-1">
                <span className="st rounded-full px-1.5 py-0.5 font-semibold" style={{ color: s.c, background: `color-mix(in oklab, ${s.c} 14%, transparent)` }}>
                  {s.t}
                </span>
                {i < 3 && <span className="text-ink-3">›</span>}
              </span>
            ))}
          </div>
          {!approved && <div className="mt-2 text-[10.5px] text-ink-3">Try it: tap Approve.</div>}
        </div>
      </Panel>
    </div>
  );
}

/* ---------- Scene 5: completion sealed with evidence ---------- */
export function SceneProve() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const [check] = createDrawable(el.querySelectorAll(".check"));
    const tl = createTimeline();
    tl.add(el.querySelector(".ev")!, { opacity: [0, 1], translateY: [16, 0], duration: 700, ease: "outExpo" })
      .add(el.querySelector(".hl")!, { backgroundSize: ["0% 100%", "100% 100%"], duration: 800, ease: "inOutQuart" })
      .add(el.querySelector(".seal")!, { opacity: [0, 1], scale: [2.2, 1], rotate: [-25, -8], duration: 700, ease: "outBack(1.6)" })
      .add(check, { draw: ["0 0", "0 1"], duration: 500, ease: "inOutQuart" }, "-=200")
      .add(el.querySelectorAll(".ladder span"), { opacity: [0.2, 1], delay: stagger(110), duration: 400 }, "-=300");
    return () => {
      tl.revert();
    };
  }, []);
  const ladder = ["Requested", "Scheduled", "Attended", "Performed", "Resulted", "Reviewed"];
  return (
    <div ref={ref}>
      <Panel c="var(--emerald)">
        <div className="ev relative opacity-0">
          <div className="label mb-1.5 flex items-center gap-1.5">
            <FileScan size={11} /> Chest CT · Oct 20 · Radiology
          </div>
          <p className="mono text-[11.5px] leading-relaxed text-ink-3">
            Comparison: 03/09/2026.{" "}
            <span className="hl rounded px-0.5 text-ink" style={{ backgroundImage: "linear-gradient(90deg, rgba(59,228,139,.3), rgba(59,228,139,.3))", backgroundRepeat: "no-repeat", backgroundSize: "0% 100%" }}>
              Right upper lobe nodule measures 8 mm, unchanged.
            </span>
          </p>
          <div className="seal absolute -right-1 -top-2 grid h-16 w-16 place-items-center rounded-full border-2 border-emerald/70 bg-emerald/10 opacity-0 shadow-[0_0_30px_rgba(59,228,139,.35)]">
            <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden>
              <path className="check" d="M5 12.5l4.2 4.2L19 7" stroke="var(--emerald)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
        <div className="mt-3 rounded-xl bg-emerald/10 p-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald">
            <ShieldCheck size={14} /> Completed and verified
          </div>
          <div className="mt-1 text-[11px] text-ink-3">Evidence: CT Oct 20 · reviewed by Dr. Chen · Oct 22</div>
        </div>
        <div className="ladder mt-3 flex flex-wrap gap-1">
          {ladder.map((l) => (
            <span key={l} className="rounded-md bg-emerald/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald opacity-20">
              {l}
            </span>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[10.5px] text-ink-3">
          <Stamp size={11} /> If this report is amended, the task reopens automatically.
        </div>
      </Panel>
    </div>
  );
}

const SCENES = [SceneIngest, SceneUnderstand, SceneGap, SceneAct, SceneProve];

export default function HowItWorks() {
  const [step, setStep] = useState(0);
  const sec = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => {
      const el = sec.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, total)));
      if (bar.current) bar.current.style.transform = `scaleY(${p})`;
      setStep(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length * 0.999)));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const Scene = SCENES[step];
  const s = STEPS[step];

  return (
    <section id="how" ref={sec} className="relative scroll-mt-16 lg:h-[500vh]">
      {/* desktop: pinned story */}
      <div className="sticky top-0 hidden h-screen items-center lg:flex">
        <div className="pointer-events-none absolute inset-0 transition-[background] duration-1000" style={{ background: `radial-gradient(700px 500px at 75% 50%, color-mix(in oklab, ${s.c} 14%, transparent), transparent 70%)` }} />
        <div className="relative mx-auto grid w-full max-w-6xl grid-cols-[1fr_1.05fr] items-center gap-14 px-6">
          <div className="flex gap-6">
            <div className="relative w-[3px] shrink-0 rounded-full bg-white/5">
              <div ref={bar} className="absolute inset-0 origin-top rounded-full" style={{ background: "linear-gradient(180deg, var(--sky), var(--violet), var(--amber), var(--orange), var(--emerald))", transform: "scaleY(0)" }} />
            </div>
            <div>
              <div className="label" style={{ color: "var(--sky)" }}>
                How it works
              </div>
              <div className="mt-6 space-y-1">
                {STEPS.map((x, i) => (
                  <button
                    key={x.k}
                    onClick={() => {
                      const el = sec.current!;
                      const total = el.offsetHeight - window.innerHeight;
                      window.scrollTo({ top: el.offsetTop + (total * (i + 0.5)) / STEPS.length, behavior: "smooth" });
                    }}
                    className={`group flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-500 ${i === step ? "bg-white/[0.04]" : "opacity-40 hover:opacity-70"}`}
                  >
                    <span className="tint mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-transform duration-500" style={{ ["--c" as string]: x.c, transform: i === step ? "scale(1.1)" : "scale(1)" }}>
                      <x.icon size={15} style={{ color: x.c }} />
                    </span>
                    <span className="min-w-0">
                      <span className="label" style={{ color: i === step ? x.c : undefined }}>
                        0{i + 1} · {x.k}
                      </span>
                      <span className="mt-0.5 block text-[19px] font-semibold tracking-tight">{x.title}</span>
                      <span className={`grid transition-all duration-500 ${i === step ? "mt-1 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                        <span className="overflow-hidden text-[13.5px] leading-relaxed text-ink-3">{x.body}</span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="relative">
            <Scene key={step} />
          </div>
        </div>
      </div>

      {/* mobile + tablet: stacked story */}
      <div className="px-4 py-24 sm:px-6 lg:hidden">
        <div className="label" style={{ color: "var(--sky)" }}>
          How it works
        </div>
        <div className="mt-8 space-y-14">
          {STEPS.map((x, i) => {
            const S = SCENES[i];
            return (
              <MobileStep key={x.k} i={i} x={x}>
                <S />
              </MobileStep>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function MobileStep({ i, x, children }: { i: number; x: (typeof STEPS)[number]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setShow(true), io.disconnect()), { threshold: 0.25 });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref}>
      <div className="flex items-center gap-2.5">
        <span className="tint grid h-8 w-8 place-items-center rounded-lg" style={{ ["--c" as string]: x.c }}>
          <x.icon size={15} style={{ color: x.c }} />
        </span>
        <span className="label" style={{ color: x.c }}>
          0{i + 1} · {x.k}
        </span>
      </div>
      <div className="mt-2 text-[22px] font-semibold tracking-tight">{x.title}</div>
      <p className="mt-1.5 text-[14px] leading-relaxed text-ink-3">{x.body}</p>
      <div className="mt-4 min-h-[260px]">{show && children}</div>
    </div>
  );
}

