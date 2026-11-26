"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SiteNav } from "./SiteNav";

/** Shell for the plain public pages (no 3D world): brand, the same top buttons, dark calm background. */
export function SitePage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#060914] font-sans text-[#eef2ff] antialiased">
      <header className="fixed inset-x-0 top-0 z-50 flex items-center gap-3 bg-gradient-to-b from-[#060914] via-[#060914]/85 to-transparent px-4 pt-3 pb-6 sm:px-7">
        <Link href="/" className="flex items-center gap-2 font-mono text-[12px] font-semibold tracking-[0.22em]">
          <svg width="18" height="18" viewBox="0 0 32 32" fill="none" aria-hidden>
            <path d="M5 20c4-10 8-10 11-4s7 6 11-4" stroke="#4cc9ff" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M5 12c4 10 8 10 11 4s7-6 11 4" stroke="#eef2ff" strokeOpacity=".8" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span className="hidden sm:inline">CARETHREAD</span>
        </Link>
        <div className="flex flex-1 justify-center">
          <SiteNav />
        </div>
        <span className="hidden w-[120px] sm:block" />
      </header>
      <main className="pt-20">{children}</main>
      <footer className="border-t border-white/10 px-5 py-8 text-center font-mono text-[10.5px] tracking-[0.16em] text-[#4a5679]">CARETHREAD · HACKATHON PROJECT · FICTIONAL DATA ONLY · NOT A MEDICAL DEVICE</footer>
    </div>
  );
}

/** Fades and lifts its children in once, when they scroll into view. */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setOn(true), io.disconnect()), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`transition-all duration-[900ms] ease-[cubic-bezier(.16,1,.3,1)] ${on ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** A number that counts up when seen. Shows the real value immediately if motion is reduced. */
export function Count({ to, decimals = 0, suffix = "", prefix = "" }: { to: number; decimals?: number; suffix?: string; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(to);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = ref.current!;
    const t = setTimeout(() => setV(0), 0);
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = () => {
          const k = Math.min(1, (performance.now() - t0) / 1600);
          setV(to * (1 - Math.pow(1 - k, 3)));
          if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      clearTimeout(t);
      io.disconnect();
    };
  }, [to]);
  return (
    <span ref={ref} className="tabular-nums">
      <span aria-hidden>
        {prefix}
        {v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
        {suffix}
      </span>
      <span className="sr-only">
        {prefix}
        {to.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
        {suffix}
      </span>
    </span>
  );
}
