"use client";

import { ArrowRight, Beaker, Database, FlaskConical, Gauge, Send, UserCheck } from "lucide-react";

import { LogoMark } from "./Logo";
import { Magnetic, Reveal, SplitHeadline, useScrollProgress, useSpotlight } from "./motion";

const HONEST = [
  { icon: FlaskConical, t: "Fictional patients only", d: "Every record in the demo is synthetic and labeled as such.", c: "var(--violet)" },
  { icon: Send, t: "Sends are simulated", d: "Drafted, approved, sent, delivered and read are shown as different states.", c: "var(--sky)" },
  { icon: Gauge, t: "Measured, not claimed", d: "Error rates on labeled cases, each with its sample size.", c: "var(--teal)" },
  { icon: Database, t: "Sandbox says sandbox", d: "A FHIR test server is never called a hospital connection.", c: "var(--amber)" },
  { icon: UserCheck, t: "Humans sign off", d: "AI suggests. Clinicians decide. Both are recorded separately.", c: "var(--emerald)" },
  { icon: Beaker, t: "No clinical claims", d: "Not validated or approved for real care. It supports judgment.", c: "var(--rose)" },
];

function HonestCard({ h }: { h: (typeof HONEST)[number] }) {
  const ref = useSpotlight<HTMLDivElement>();
  return (
    <div ref={ref} data-reveal="blur" className="spot glass group rounded-2xl p-4 transition-transform duration-500 hover:-translate-y-1" style={{ ["--c" as string]: h.c }}>
      <span className="tint grid h-8 w-8 place-items-center rounded-lg transition-transform duration-500 group-hover:scale-110">
        <h.icon size={15} style={{ color: h.c }} />
      </span>
      <div className="mt-3 text-[15px] font-semibold tracking-tight">{h.t}</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">{h.d}</p>
    </div>
  );
}

export function Honest() {
  return (
    <section id="honest" className="relative scroll-mt-20 px-4 py-16 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-6xl">
        <div className="label flex items-center gap-2" style={{ color: "var(--emerald)" }}>
          <span className="pulse-dot" style={{ ["--c" as string]: "var(--emerald)", width: 6, height: 6 }} />
          Built honest
        </div>
        <SplitHeadline className="mt-3 max-w-3xl text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[54px]">
          In healthcare, trust is the feature.
        </SplitHeadline>
        <Reveal className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" gap={90}>
          {HONEST.map((h) => (
            <HonestCard key={h.t} h={h} />
          ))}
        </Reveal>
      </div>
    </section>
  );
}

export function FinalCta() {
  // the six colored threads weave across the screen as you arrive
  const ref = useScrollProgress<HTMLElement>((p, el) => {
    el.querySelectorAll<SVGPathElement>(".t").forEach((t, i) => {
      const local = Math.min(1, Math.max(0, p * 1.4 - i * 0.07));
      t.style.strokeDashoffset = String(1 - local);
    });
  }, 1, 0.9);
  const colors = ["#a08cff", "#4cc9ff", "#2de2c3", "#ffb547", "#ff8a3d", "#3be48b"];
  return (
    <section ref={ref} className="relative overflow-hidden px-4 py-28 sm:px-6 sm:py-36">
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1200 600" preserveAspectRatio="none" aria-hidden>
        {colors.map((c, i) => (
          <path key={c} className="t" d={`M -20 ${80 + i * 80} C 300 ${40 + i * 90}, 450 ${560 - i * 60}, 600 300 S 900 ${60 + i * 70}, 1220 ${520 - i * 80}`} stroke={c} strokeOpacity=".55" strokeWidth="1.6" fill="none" pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" style={{ filter: `drop-shadow(0 0 6px ${c})` }} />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_45%_40%_at_50%_52%,rgba(6,9,20,0.92),rgba(6,9,20,0.55)_60%,transparent)]" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(76,201,255,.22),transparent_70%)] blur-2xl" />
      <Reveal className="relative mx-auto max-w-3xl text-center">
        <div data-reveal="scale" className="mx-auto grid h-14 w-14 place-items-center rounded-2xl glass">
          <LogoMark size={34} />
        </div>
        <h2 data-reveal="blur" className="mt-6 text-[44px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[72px]">
          Pick up <span className="serif text-brand">the thread.</span>
        </h2>
        <p data-reveal className="mx-auto mt-4 max-w-xl text-[15.5px] leading-relaxed text-ink-2">
          Understand the whole case. Find what remains unfinished. Help the right person move it forward.
        </p>
        <div data-reveal className="mt-8 flex flex-wrap justify-center gap-2.5">
          <Magnetic>
            <a href="#how" className="group relative flex h-12 items-center gap-2 overflow-hidden rounded-xl px-6 text-[14.5px] font-semibold text-night shadow-[0_14px_50px_-12px_rgba(76,201,255,.8)]" style={{ background: "var(--brand)" }}>
              <span className="absolute inset-0 -translate-x-full bg-white/40 blur-md transition-transform duration-700 group-hover:translate-x-full" />
              <span className="relative">Walk through Rosa&apos;s case</span>
              <ArrowRight size={15} className="relative transition-transform group-hover:translate-x-1" />
            </a>
          </Magnetic>
          <a href="#features" className="glass flex h-12 items-center rounded-xl px-5 text-[14.5px] font-medium text-ink-2 transition-colors hover:text-ink">
            Explore features
          </a>
        </div>
      </Reveal>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-white/5 px-4 py-8 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 text-[12px] text-ink-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <LogoMark size={22} animated={false} />
          <span className="font-semibold text-ink-2">CareThread</span>
          <span>· Hackathon project · fictional data only</span>
        </div>
        <div>Not a medical device. Not validated for clinical use.</div>
      </div>
    </footer>
  );
}
