"use client";

import { animate, createDrawable, createTimeline, splitText, stagger, utils } from "animejs";
import { ArrowDown, ArrowRight, Check, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import CasePreview from "./CasePreview";
import { Magnetic } from "./motion";

const HeroWorld = dynamic(() => import("./HeroWorld"), { ssr: false });

export default function Hero() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const l1 = splitText(el.querySelector<HTMLElement>("[data-h1a]")!, { words: { wrap: "clip" }, chars: true });
    const l2 = splitText(el.querySelector<HTMLElement>("[data-h1b]")!, { words: { wrap: "clip" }, chars: true });
    utils.set([...l1.chars, ...l2.chars] as HTMLElement[], { translateY: "115%" });
    el.querySelectorAll<HTMLElement>("[data-h1a],[data-h1b]").forEach((n) => (n.style.opacity = "1"));
    const underline = createDrawable(el.querySelectorAll("[data-underline]"));

    const tl = createTimeline({ delay: 400 });
    tl.add(el.querySelector("[data-eyebrow]")!, { opacity: [0, 1], translateY: [12, 0], duration: 800, ease: "outExpo" })
      .add(l1.chars as HTMLElement[], { translateY: ["115%", "0%"], rotate: [{ from: 10, to: 0 }], duration: 1100, delay: stagger(22), ease: "outExpo" }, "-=500")
      .add(underline, { draw: ["0 0", "0 1"], duration: 900, ease: "inOutQuart" }, "-=300")
      .add(el.querySelector("[data-gap]")!, { opacity: [0, 1], scale: [0, 1], duration: 700, ease: "outElastic(1, .5)" }, "-=200")
      .add(l2.chars as HTMLElement[], { translateY: ["115%", "0%"], duration: 1000, delay: stagger(40), ease: "outExpo" }, "-=500")
      .add(el.querySelectorAll("[data-fade]"), { opacity: [0, 1], translateY: [18, 0], filter: ["blur(8px)", "blur(0px)"], duration: 900, delay: stagger(110), ease: "outExpo" }, "-=600");

    // the broken gap in the underline keeps sparking
    const spark = animate(el.querySelector("[data-gap]")!, { scale: [1, 1.35, 1], opacity: [1, 0.6, 1], duration: 1400, loop: true, ease: "inOutSine", delay: 3200 });
    return () => {
      tl.revert();
      spark.revert();
      l1.revert();
      l2.revert();
    };
  }, []);

  return (
    <section ref={root} id="top" className="relative flex min-h-[100svh] items-center overflow-hidden pb-16 pt-28">
      <HeroWorld />
      {/* readability veil so text always sits on calm contrast */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_70%_at_25%_50%,rgba(6,9,20,0.85),rgba(6,9,20,0.35)_60%,transparent)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-night" />

      <div className="relative mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div>
          <div data-eyebrow className="tint mb-5 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11.5px] font-medium text-ink-2 opacity-0" style={{ ["--c" as string]: "var(--teal)" }}>
            <span className="pulse-dot" style={{ ["--c" as string]: "var(--teal)", width: 6, height: 6 }} />
            AI for unfinished follow-up care
          </div>

          <h1 className="text-[clamp(34px,10.5vw,44px)] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[64px] lg:text-[76px]">
            <span data-h1a className="block opacity-0">
              The scan said{" "}
              <span className="relative block w-fit">
                <span className="serif text-amber">follow&nbsp;up.</span>
                <svg className="absolute -bottom-2 left-0 h-3 w-full overflow-visible" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden>
                  <path data-underline d="M2 8 C 40 2, 70 12, 92 6" stroke="var(--amber)" strokeWidth="3" fill="none" strokeLinecap="round" />
                  <path data-underline d="M112 6 C 140 1, 170 11, 198 5" stroke="var(--amber)" strokeWidth="3" fill="none" strokeLinecap="round" />
                </svg>
                <span data-gap className="absolute -bottom-[7px] left-[51%] h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-rose opacity-0 shadow-[0_0_16px_4px_rgba(255,92,122,0.8)]" />
              </span>
            </span>
            <span data-h1b className="mt-1 block text-rose opacity-0">
              Nobody did.
            </span>
          </h1>

          <p data-fade className="mt-6 max-w-[520px] text-[15.5px] leading-relaxed text-ink-2 opacity-0">
            CareThread connects every note, test, report and message into one case. It finds the follow-up that slipped
            through, shows exactly why it&apos;s still open, and moves it to the right person, with proof.
          </p>

          <div data-fade className="mt-7 flex flex-wrap items-center gap-2.5 opacity-0">
            <Magnetic>
              <a href="#how" className="group relative flex h-11 items-center gap-2 overflow-hidden rounded-xl px-5 text-[14px] font-semibold text-night shadow-[0_10px_40px_-10px_rgba(76,201,255,0.7)]" style={{ background: "var(--brand)" }}>
                <span className="absolute inset-0 -translate-x-full bg-white/40 blur-md transition-transform duration-700 group-hover:translate-x-full" />
                <Play size={14} className="relative" fill="currentColor" />
                <span className="relative">Watch a case come together</span>
              </a>
            </Magnetic>
            <a href="#problem" className="glass group flex h-11 items-center gap-2 rounded-xl px-4 text-[14px] font-medium text-ink-2 transition-colors hover:text-ink">
              Why this matters
              <ArrowRight size={14} className="transition-transform duration-300 group-hover:translate-x-1" />
            </a>
          </div>

          <div data-fade className="mt-6 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-ink-3 opacity-0">
            {["Every claim cites its source", "Never invents a deadline", "Knows when to stay quiet"].map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <Check size={13} className="text-emerald" /> {t}
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-center lg:justify-end">
          <CasePreview />
        </div>
      </div>

      <a href="#problem" className="absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 text-ink-3 transition-colors hover:text-ink" aria-label="Scroll to the problem">
        <span className="label">Scroll</span>
        <ArrowDown size={14} className="animate-bounce" />
      </a>
    </section>
  );
}
