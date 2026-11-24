"use client";

import { animate, stagger } from "animejs";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LogoMark } from "./Logo";
import { Magnetic } from "./motion";

const LINKS = [
  { id: "problem", label: "The gap", c: "var(--rose)" },
  { id: "how", label: "How it works", c: "var(--sky)" },
  { id: "features", label: "Features", c: "var(--teal)" },
  { id: "roles", label: "Who it's for", c: "var(--violet)" },
  { id: "honest", label: "Built honest", c: "var(--emerald)" },
];

export default function Header() {
  const nav = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  // entrance
  useEffect(() => {
    if (!shell.current) return;
    animate(shell.current, { translateY: [-40, 0], opacity: [0, 1], duration: 1200, delay: 200, ease: "outExpo" });
    animate(shell.current.querySelectorAll("[data-nav]"), { opacity: [0, 1], translateY: [-8, 0], delay: stagger(70, { start: 500 }), duration: 800, ease: "outExpo" });
  }, []);

  // scroll progress thread + active section spy
  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? window.scrollY / max : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${p})`;
      setScrolled(window.scrollY > 24);
      let cur: string | null = null;
      for (const l of LINKS) {
        const el = document.getElementById(l.id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.45) cur = l.id;
      }
      setActive(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // sliding pill follows hover, falls back to the active section
  useEffect(() => {
    const target = hover ?? active;
    const p = pill.current;
    if (!p || !nav.current) return;
    const el = target ? nav.current.querySelector<HTMLElement>(`[data-id="${target}"]`) : null;
    if (!el) {
      animate(p, { opacity: 0, duration: 300, ease: "outQuad" });
      return;
    }
    const link = LINKS.find((l) => l.id === target)!;
    p.style.setProperty("--c", link.c);
    animate(p, {
      translateX: el.offsetLeft,
      width: el.offsetWidth,
      opacity: 1,
      duration: 650,
      ease: "outElastic(1, .7)",
    });
  }, [hover, active]);

  return (
    <header ref={shell} className="fixed inset-x-0 top-3 z-50 px-3 opacity-0 sm:top-4 sm:px-4">
      <div
        className={`glass relative mx-auto flex h-12 max-w-6xl solid items-center gap-2 overflow-hidden rounded-2xl pl-3 pr-1.5 transition-shadow duration-500 ${
          scrolled ? "shadow-[0_12px_50px_-14px_rgba(76,201,255,0.35)]" : ""
        }`}
      >
        <a href="#top" data-nav className="flex items-center gap-2 pr-2">
          <LogoMark />
          <span className="text-[15px] font-semibold tracking-tight">
            Care<span className="text-brand">Thread</span>
          </span>
        </a>

        <nav ref={nav} className="relative ml-2 hidden items-center md:flex" onPointerLeave={() => setHover(null)}>
          <span
            ref={pill}
            className="tint pointer-events-none absolute left-0 top-1/2 h-8 -translate-y-1/2 rounded-xl opacity-0"
            style={{ width: 0 }}
          />
          {LINKS.map((l) => (
            <a
              key={l.id}
              href={`#${l.id}`}
              data-id={l.id}
              data-nav
              onPointerEnter={() => setHover(l.id)}
              className={`relative z-10 rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors duration-300 ${
                (hover ?? active) === l.id ? "text-ink" : "text-ink-3 hover:text-ink-2"
              }`}
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1.5" data-nav>
          <span className="hidden items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-ink-3 lg:flex">
            <span className="pulse-dot" style={{ ["--c" as string]: "var(--emerald)", width: 6, height: 6 }} />
            Fictional demo data
          </span>
          <Magnetic strength={0.25}>
            <a
              href="#how"
              className="group relative flex h-9 items-center gap-1.5 overflow-hidden rounded-xl px-3.5 text-[13px] font-semibold text-night"
              style={{ background: "var(--brand)" }}
            >
              <span className="absolute inset-0 -translate-x-full bg-white/40 blur-md transition-transform duration-700 group-hover:translate-x-full" />
              <span className="relative">See it work</span>
              <ArrowRight size={14} className="relative transition-transform duration-300 group-hover:translate-x-0.5" />
            </a>
          </Magnetic>
        </div>

        {/* scroll progress: a thread that fills as you read */}
        <div
          ref={bar}
          className="absolute bottom-0 left-0 h-[2px] w-full origin-left"
          style={{ background: "var(--brand)", transform: "scaleX(0)", boxShadow: "0 0 12px #4cc9ff" }}
        />
      </div>
    </header>
  );
}
