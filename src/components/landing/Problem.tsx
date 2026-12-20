"use client";

import { animate, createTimeline, stagger } from "animejs";
import { BellRing, CheckCheck, ExternalLink, X } from "lucide-react";
import { useEffect } from "react";
import { CountUp, Reveal, SplitHeadline, useInView, useScrollProgress, useSpotlight } from "./motion";

const SOURCES = {
  blagev: { label: "Blagev et al., J Am Coll Radiol, 2014", url: "https://pubmed.ncbi.nlm.nih.gov/24316231/" },
  callen: { label: "Callen et al., J Gen Intern Med, systematic review", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3445672" },
  singh09: { label: "Singh et al., Arch Intern Med, 2009", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2919821" },
  singh14: { label: "Singh, Meyer & Thomas, BMJ Qual Saf, 2014", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4145460" },
};

export function Source({ s }: { s: keyof typeof SOURCES }) {
  return (
    <a href={SOURCES[s].url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[10.5px] text-ink-3 underline-offset-2 transition-colors hover:text-ink-2 hover:underline">
      <ExternalLink size={10} /> {SOURCES[s].label}
    </a>
  );
}

function Card({ children, className = "", c }: { children: React.ReactNode; className?: string; c: string }) {
  const ref = useSpotlight<HTMLDivElement>();
  return (
    <div ref={ref} data-reveal="tilt" className={`spot glass relative overflow-hidden rounded-2xl p-5 ${className}`} style={{ ["--c" as string]: c }}>
      {children}
    </div>
  );
}

/** 29%: a ring that draws itself to 29, with the missing 71% glowing rose. */
export function RingStat() {
  const [ref, seen] = useInView<SVGSVGElement>(0.4);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const svg = ref.current;
    // pathLength=100 makes every value a percentage of the ring
    animate(svg.querySelector(".got")!, { strokeDashoffset: [29, 0], duration: 1800, ease: "inOutQuart" });
    animate(svg.querySelector(".missed")!, { strokeDashoffset: [71, 0], opacity: [0, 1], duration: 1600, delay: 1500, ease: "inOutQuart" });
  }, [seen, ref]);
  const ring = { cx: 90, cy: 90, r: 76, fill: "none", strokeWidth: 12, pathLength: 100 } as const;
  return (
    <svg ref={ref} viewBox="0 0 180 180" className="h-[190px] w-[190px] -rotate-90">
      <circle {...ring} stroke="rgba(160,180,255,0.08)" />
      {/* the 71% who didn't get follow-up, starting where the 29% ends */}
      <circle className="missed" {...ring} stroke="var(--rose)" strokeOpacity=".5" strokeDasharray="71 100" strokeDashoffset="71" transform="rotate(104.4 90 90)" opacity="0" />
      <circle className="got" {...ring} stroke="var(--emerald)" strokeLinecap="round" strokeDasharray="29 100" strokeDashoffset="29" style={{ filter: "drop-shadow(0 0 8px #3be48b)" }} />
    </svg>
  );
}

/** The 65 patients from the study, one figure each. 19 light up green; the rest stay dim. */
export function PatientStrip() {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  const got = new Set([2, 5, 9, 12, 15, 19, 22, 27, 30, 33, 37, 40, 44, 48, 51, 55, 58, 61, 63]);
  useEffect(() => {
    if (!seen || !ref.current) return;
    animate(ref.current.querySelectorAll(".p"), { opacity: [0, 1], translateY: [10, 0], delay: stagger(16), duration: 500, ease: "outBack(2)" });
    animate(ref.current.querySelectorAll(".p.ok"), { backgroundColor: ["rgba(160,180,255,.14)", "#3be48b"], boxShadow: ["0 0 0 transparent", "0 0 10px #3be48b"], delay: stagger(70, { start: 1600 }), duration: 500 });
  }, [seen, ref]);
  return (
    <div ref={ref} className="mt-6 border-t border-white/5 pt-4">
      <div className="mb-2 flex items-center justify-between text-[10.5px] text-ink-3">
        <span>65 patients · one dot each</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald" /> followed up</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-white/15" /> not</span>
        </span>
      </div>
      <div className="grid grid-cols-[repeat(13,minmax(0,1fr))] gap-1.5">
        {Array.from({ length: 65 }, (_, i) => (
          <span key={i} className={`p h-3.5 rounded-full opacity-0 ${got.has(i) ? "ok" : ""}`} style={{ background: "rgba(160,180,255,.14)" }} />
        ))}
      </div>
    </div>
  );
}

/** 6.8% – 62%: a range bar that stretches across its spread. */
export function RangeBar() {
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const tl = createTimeline();
    tl.add(ref.current.querySelector(".fill")!, { scaleX: [0, 1], duration: 1600, ease: "outExpo" })
      .add(ref.current.querySelectorAll(".tick"), { opacity: [0, 1], translateY: [-6, 0], delay: stagger(150), duration: 600 }, "-=900");
  }, [seen, ref]);
  return (
    <div ref={ref} className="relative mt-4 h-14">
      <div className="absolute inset-x-0 top-3 h-2.5 rounded-full bg-white/5" />
      <div className="fill absolute top-3 h-2.5 origin-left rounded-full" style={{ left: "6.8%", width: "55.2%", background: "linear-gradient(90deg, var(--amber), var(--rose))", boxShadow: "0 0 18px rgba(255,92,122,.5)" }} />
      {[
        { at: 6.8, t: "6.8%" },
        { at: 62, t: "62%" },
      ].map((k) => (
        <div key={k.t} className="tick absolute top-7 -translate-x-1/2 text-center opacity-0" style={{ left: `${k.at}%` }}>
          <div className="mx-auto h-2 w-px bg-ink-3" />
          <div className="mono text-[11px] font-semibold text-ink-2">{k.t}</div>
        </div>
      ))}
    </div>
  );
}

/** Delivered, read, but no action: the alert sequence that ends in nothing. */
export function AlertSequence() {
  const [ref, seen] = useInView<HTMLDivElement>(0.5);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const steps = ref.current.querySelectorAll<HTMLElement>(".step");
    const lines = ref.current.querySelectorAll<HTMLElement>(".ln");
    const tl = createTimeline({ loop: true, loopDelay: 2200 });
    tl.add(steps, { opacity: [0.15, 1], scale: [0.8, 1], duration: 500, delay: stagger(650), ease: "outBack(2)" })
      .add(lines, { scaleX: [0, 1], duration: 450, delay: stagger(650) }, 200)
      .add(steps[2], { translateX: [0, -4, 4, -3, 3, 0], duration: 500 }, "+=100")
      .add([...steps, ...lines], { opacity: 0.15, duration: 600, delay: 1800 })
      .add(lines, { scaleX: 0, duration: 1 });
  }, [seen, ref]);
  const items = [
    { icon: BellRing, t: "Alert sent", c: "var(--sky)" },
    { icon: CheckCheck, t: "Acknowledged", c: "var(--teal)" },
    { icon: X, t: "No action", c: "var(--rose)" },
  ];
  return (
    <div ref={ref} className="mt-4 flex items-center">
      {items.map((it, i) => (
        <div key={it.t} className="flex flex-1 items-center last:flex-none">
          <div className="step flex flex-col items-center gap-1 opacity-15">
            <span className="tint grid h-9 w-9 place-items-center rounded-xl" style={{ ["--c" as string]: it.c }}>
              <it.icon size={15} style={{ color: it.c }} />
            </span>
            <span className="text-[10px] font-medium text-ink-3">{it.t}</span>
          </div>
          {i < 2 && <div className="ln mx-1.5 mb-4 h-px flex-1 origin-left scale-x-0" style={{ background: `linear-gradient(90deg, ${it.c}, ${items[i + 1].c})` }} />}
        </div>
      ))}
    </div>
  );
}

/** 100 dots, 5 light up rose: 5.08% of outpatient adults. */
export function DotGrid() {
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const dots = ref.current.querySelectorAll<HTMLElement>(".d");
    animate(dots, { opacity: [0, 1], scale: [0, 1], delay: stagger(14, { grid: [20, 5], from: "center" }), duration: 500, ease: "outBack(3)" });
    animate(ref.current.querySelectorAll(".hit"), {
      backgroundColor: ["rgba(160,180,255,0.18)", "#ff5c7a"],
      boxShadow: ["0 0 0 rgba(0,0,0,0)", "0 0 12px #ff5c7a"],
      delay: stagger(200, { start: 1500 }),
      duration: 600,
    });
  }, [seen, ref]);
  const hits = new Set([23, 47, 58, 76, 91]);
  return (
    <div ref={ref} className="ml-auto grid w-full max-w-[380px] grid-cols-[repeat(20,minmax(0,1fr))] gap-1">
      {Array.from({ length: 100 }, (_, i) => (
        <span key={i} className={`d aspect-square rounded-full opacity-0 ${hits.has(i) ? "hit" : ""}`} style={{ background: "rgba(160,180,255,0.18)" }} />
      ))}
    </div>
  );
}

const UNRAVEL = [
  { t: "Records arrive apart", d: "Notes, orders, reports and messages land weeks apart, in different systems.", c: "var(--sky)" },
  { t: "The answer looks complete", d: "“CT negative for pneumonia.” The original question is closed.", c: "var(--teal)" },
  { t: "The extra finding hides", d: "A follow-up recommendation sits in paragraph three of a report nobody re-reads.", c: "var(--amber)" },
  { t: "Progress is an illusion", d: "A later visit for knee pain looks like the patient was seen. It wasn't for this.", c: "var(--rose)" },
  { t: "The barrier is invisible", d: "“I have no ride” lives in a portal message, never on the task.", c: "var(--orange)" },
  { t: "Everyone assumes someone else", d: "No one ever accepted ownership. The item falls between teams.", c: "var(--violet)" },
];

/** Scroll-synced: a thread draws across the case as you scroll, then frays. */
function Unravel() {
  const ref = useScrollProgress<HTMLDivElement>((p, el) => {
    const path = el.querySelector<SVGPathElement>(".thread");
    if (path) path.style.strokeDashoffset = String(1 - p);
  }, 0.8, 0.55);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nodes = el.querySelectorAll<HTMLElement>(".node");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            animate(e.target, { opacity: [0, 1], translateY: [24, 0], duration: 900, ease: "outExpo" });
            animate(e.target.querySelector(".dot")!, { scale: [0, 1.4, 1], duration: 900, ease: "outElastic(1,.5)" });
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.6 },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [ref]);
  return (
    <div ref={ref} className="relative mt-16">
      <svg className="pointer-events-none absolute left-[11px] top-0 h-full w-6 md:left-1/2 md:-translate-x-1/2" viewBox="0 0 24 1000" preserveAspectRatio="none" aria-hidden>
        <path className="thread" d="M12 0 C 2 120, 22 240, 12 360 S 2 600, 12 720 S 22 880, 4 1000" stroke="url(#unr)" strokeWidth="2.5" fill="none" vectorEffect="non-scaling-stroke" pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" style={{ filter: "drop-shadow(0 0 6px rgba(255,181,71,.6))" }} />
        <defs>
          <linearGradient id="unr" x1="0" y1="0" x2="0" y2="1000" gradientUnits="userSpaceOnUse">
            <stop stopColor="#4cc9ff" />
            <stop offset=".4" stopColor="#ffb547" />
            <stop offset=".7" stopColor="#ff5c7a" />
            <stop offset="1" stopColor="#a08cff" stopOpacity=".2" />
          </linearGradient>
        </defs>
      </svg>
      <div className="space-y-6 md:space-y-2">
        {UNRAVEL.map((u, i) => (
          <div key={u.t} className={`node relative pl-10 opacity-0 md:w-1/2 md:pl-0 ${i % 2 ? "md:ml-auto md:pl-12" : "md:pr-12 md:text-right"}`}>
            <span className={`dot absolute left-[5px] top-1.5 h-3.5 w-3.5 rounded-full md:top-2 ${i % 2 ? "md:-left-[7px]" : "md:left-auto md:-right-[7px]"}`} style={{ background: u.c, boxShadow: `0 0 16px ${u.c}` }} />
            <div className="label" style={{ color: u.c }}>
              0{i + 1}
            </div>
            <div className="mt-1 text-[18px] font-semibold tracking-tight">{u.t}</div>
            <p className="mt-1 text-[13.5px] leading-relaxed text-ink-3">{u.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Problem() {
  return (
    <section id="problem" className="relative scroll-mt-20 px-4 py-24 sm:px-6 sm:py-32">
      <div className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative mx-auto max-w-6xl">
        <div className="label flex items-center gap-2" style={{ color: "var(--rose)" }}>
          <span className="pulse-dot" style={{ ["--c" as string]: "var(--rose)", width: 6, height: 6 }} />
          The follow-up gap
        </div>
        <SplitHeadline className="mt-3 max-w-3xl text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[54px]">
          Medicine rarely loses the patient. It loses the thread.
        </SplitHeadline>

        <Reveal className="mt-12 grid gap-3 md:grid-cols-6" gap={120}>
          <Card c="var(--emerald)" className="md:col-span-3 md:row-span-2">
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
              <div className="relative shrink-0">
                <RingStat />
                <div className="absolute inset-0 grid place-items-center">
                  <div className="text-center">
                    <CountUp to={29} suffix="%" className="text-[44px] font-semibold tracking-tight text-emerald" />
                    <div className="-mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-3">got follow-up</div>
                  </div>
                </div>
              </div>
              <div>
                <p className="text-[19px] font-semibold leading-snug tracking-tight">
                  Lung nodules that needed follow-up actually got it, <span className="text-rose">even when the report said exactly what to do.</span>
                </p>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-3">19 of 65 patients with incidental nodules on emergency CT scans received the recommended follow-up.</p>
                <Source s="blagev" />
              </div>
            </div>
            <PatientStrip />
          </Card>

          <Card c="var(--amber)" className="md:col-span-3">
            <div className="flex items-baseline gap-2">
              <span className="text-[13px] text-ink-3">up to</span>
              <CountUp to={62} suffix="%" className="text-[40px] font-semibold tracking-tight text-amber" />
            </div>
            <p className="text-[15px] font-medium leading-snug">of lab results weren&apos;t followed up, across 19 studies.</p>
            <RangeBar />
            <Source s="callen" />
          </Card>

          <Card c="var(--sky)" className="md:col-span-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <CountUp to={7.7} decimals={1} suffix="%" className="text-[40px] font-semibold tracking-tight text-sky" />
                <p className="text-[15px] font-medium leading-snug">
                  of critical imaging alerts had no timely follow-up. <span className="text-ink-3">Acknowledged alerts did no better.</span>
                </p>
              </div>
            </div>
            <AlertSequence />
            <Source s="singh09" />
          </Card>

          <Card c="var(--rose)" className="md:col-span-6">
            <div className="grid items-center gap-6 md:grid-cols-[1fr_1.3fr]">
              <div>
                <div className="flex items-baseline gap-2">
                  <CountUp to={12} suffix="M" className="text-[48px] font-semibold tracking-tight text-rose" />
                  <span className="text-[13px] text-ink-3">US adults a year</span>
                </div>
                <p className="text-[15px] font-medium leading-snug">
                  experience an outpatient diagnostic error: about 1 in 20. About half have the potential for severe harm.
                </p>
                <Source s="singh14" />
              </div>
              <DotGrid />
            </div>
          </Card>
        </Reveal>

        <Reveal className="mt-24 text-center">
          <div data-reveal className="label" style={{ color: "var(--amber)" }}>
            How one case comes apart
          </div>
          <p data-reveal="blur" className="mx-auto mt-3 max-w-2xl text-[26px] font-semibold leading-tight tracking-tight sm:text-[34px]">
            No one drops it on purpose. <span className="serif text-amber">It just unravels.</span>
          </p>
        </Reveal>
        <Unravel />
      </div>
    </section>
  );
}
