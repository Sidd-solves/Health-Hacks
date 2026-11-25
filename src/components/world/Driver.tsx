"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import { CHAPTERS } from "./chapters";
import { W, clamp, smooth } from "./state";

/**
 * One frame loop for the whole DOM side of the world:
 *  - Lenis smooth scroll
 *  - per-chapter sticky progress → story time S
 *  - dim / flash targets
 *  - every [data-beat] caption fades, lifts and unblurs inside its slice of its chapter
 */
export default function Driver() {
  useEffect(() => {
    W.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    W.mobile = window.innerWidth < 768;
    const lenis = new Lenis({ lerp: W.calm ? 0.2 : 0.085, wheelMultiplier: 0.9, smoothWheel: true });
    (window as unknown as { __lenis: Lenis }).__lenis = lenis;

    const els = CHAPTERS.map((c) => document.querySelector<HTMLElement>(`[data-ch="${c.id}"]`));
    let beats: HTMLElement[] = [];
    const collect = () => {
      beats = Array.from(document.querySelectorAll<HTMLElement>("[data-beat]"));
    };
    collect();
    const mo = new MutationObserver(collect);
    mo.observe(document.body, { childList: true, subtree: true });

    const onMove = (e: PointerEvent) => {
      W.mx = (e.clientX / window.innerWidth) * 2 - 1;
      W.my = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    const onResize = () => (W.mobile = window.innerWidth < 768);
    window.addEventListener("resize", onResize);

    let raf = 0;
    const frame = (time: number) => {
      lenis.raf(time);
      W.vel += ((W.calm ? 0 : lenis.velocity) - W.vel) * 0.12;
      const vh = window.innerHeight;

      // chapter progress
      let S = 0;
      let dimTarget = 0;
      els.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const span = Math.max(1, r.height - vh);
        const t = -r.top / span;
        W.t[CHAPTERS[i].id] = t;
        if (r.top <= vh * 0.5) {
          S = i + clamp(t);
          W.ch = i;
        }
        // content chapters dim the scene while they're on screen
        if (CHAPTERS[i].content) {
          const vis = clamp(Math.min(vh - r.top, r.bottom) / (vh * 0.55));
          // phones stack text over the world, so they need a darker scene behind it
          const base = Number(el.dataset.dim) || 0.72;
          const stacked = W.mobile || (CHAPTERS[i].id === "how" && window.innerWidth < 1280);
          dimTarget = Math.max(dimTarget, vis * (stacked ? Math.max(base, 0.62) : base));
        }
      });
      // before the first chapter reaches the top, S counts up from 0 smoothly
      const first = els[0]?.getBoundingClientRect();
      if (first && first.top > 0) S = 0;
      W.S = S;
      W.Ss += (S - W.Ss) * (W.calm ? 0.25 : 0.12);
      // the restraint beat: the world quiets down so the words carry it
      const tq = W.t.proof;
      if (tq > 0.7 && tq < 1.1) dimTarget = Math.max(dimTarget, 0.42 * Math.min(1, (tq - 0.7) / 0.06));
      W.dim += (dimTarget - W.dim) * 0.08;

      // flash: a burst at the start of the reveal and at the proof seal
      const tr = W.t.reveal;
      const tp = W.t.proof;
      const f = Math.max(Math.exp(-Math.pow((tr - 0.05) * 30, 2)), Math.exp(-Math.pow((tp - 0.585) * 34, 2)) * 0.75);
      W.flash = W.calm ? f * 0.25 : f;

      // beats
      for (const b of beats) {
        const ch = b.dataset.beat as keyof typeof W.t;
        const t = W.t[ch];
        if (t === undefined) continue;
        const [a, bIn, cOut, d] = (b.dataset.at || "0,0.1,0.9,1").split(",").map(Number);
        const vin = smooth(a, bIn, t);
        const vout = d >= 9 ? 0 : smooth(cOut, d, t);
        const v = vin * (1 - vout);
        const mode = b.dataset.mode || "rise";
        const k = W.calm ? 0.3 : 1;
        if (mode === "scatter") {
          // words fly apart on the way out
          b.style.opacity = String(v);
          const words = b.querySelectorAll<HTMLElement>("[data-w]");
          words.forEach((w, i) => {
            const seed = Number(w.dataset.w);
            const dx = (seed - 0.5) * 900 * vout * k;
            const dy = (((i * 37) % 11) / 11 - 0.5) * 500 * vout * k;
            const dz = 1 + vout * (0.4 + seed);
            w.style.transform = `translate3d(${dx}px, ${dy + (1 - vin) * 40}px, 0) scale(${dz})`;
            w.style.filter = `blur(${(1 - vin) * 10 + vout * 6}px)`;
          });
        } else {
          b.style.opacity = String(v);
          const y = (1 - vin) * 36 * k - vout * 36 * k;
          b.style.transform = `translate3d(0, ${y}px, 0)`;
          b.style.filter = v < 0.999 ? `blur(${(1 - v) * 12 * k}px)` : "none";
        }
        b.style.visibility = v <= 0.001 ? "hidden" : "visible";
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      lenis.destroy();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return null;
}
