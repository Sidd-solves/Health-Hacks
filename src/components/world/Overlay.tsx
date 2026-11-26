"use client";

import { SiteNav } from "../site/SiteNav";
import { animate, createTimeline, stagger } from "animejs";
import { useEffect, useRef, useState } from "react";
import { CHAPTERS } from "./chapters";
import { W, band, clamp } from "./state";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const dayMs = 864e5;
const toMs = (d: string) => new Date(d + "T12:00:00Z").getTime();
const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%/+";

function fmt(ms: number) {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")} · ${d.getUTCFullYear()}`;
}

const LOAD_TILES = [
  { t: "VISIT NOTE", d: "MAR 02", c: "#a08cff" },
  { t: "CT ORDER", d: "MAR 02", c: "#4cc9ff" },
  { t: "CBC", d: "MAR 04", c: "#2de2c3" },
  { t: "CT REPORT", d: "MAR 09", c: "#ffb547" },
  { t: "ORTHO", d: "MAY 20", c: "#ff5c7a" },
  { t: "PORTAL MSG", d: "SEP 15", c: "#ff8a3d" },
];

/* ---------------- Loader: part of the story, not a spinner ---------------- */
export function Loader() {
  const root = useRef<HTMLDivElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const tiles = useRef<(HTMLDivElement | null)[]>([]);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const start = performance.now();
    const label = "ASSEMBLING ONE CASE FROM SIX RECORDS";
    let raf = 0;
    const tick = () => {
      const el = (performance.now() - start) / 1000;
      // real readiness gates the last stretch: the world must be built and fonts loaded
      // never hold people on the loader: after 2.2 s the page opens even if the 3D world is still warming up
      const ready = (W.ready && document.fonts.status === "loaded") || el > 2.2;
      const target = ready ? 100 : Math.min(88, el * 70);
      const cur = Number(num.current?.dataset.v || 0);
      const next = cur + (target - cur) * 0.14 + (ready ? 1.2 : 0);
      const v = Math.min(100, next);
      if (num.current) {
        num.current.dataset.v = String(v);
        num.current.textContent = String(Math.floor(v)).padStart(3, "0");
      }
      if (line.current) {
        const n = Math.floor((v / 100) * label.length);
        line.current.textContent = label
          .split("")
          .map((c, i) => (i < n || c === " " ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
          .join("");
      }
      // each record lights up in its meaning colour as the count passes it
      tiles.current.forEach((t, i) => {
        if (!t) return;
        const on = v >= (i + 1) * 15;
        if (t.dataset.on === String(on)) return;
        t.dataset.on = String(on);
        t.style.borderColor = on ? LOAD_TILES[i].c : "rgba(160,180,255,0.14)";
        t.style.color = on ? LOAD_TILES[i].c : "#4a5679";
        t.style.boxShadow = on ? `0 0 24px -6px ${LOAD_TILES[i].c}` : "none";
        if (on) animate(t, { scale: [0.92, 1], duration: 500, ease: "outBack(3)" });
      });
      if (v >= 99.9 && el > 1.0) {
        const r = root.current!;
        // the six records slide together into one case, then the curtain lifts
        const row = r.querySelector<HTMLElement>(".ld-row")!;
        const cx = row.getBoundingClientRect().width / 2;
        createTimeline()
          .add(tiles.current.filter(Boolean) as HTMLElement[], {
            translateX: (el: unknown) => {
              const b = (el as HTMLElement).offsetLeft + (el as HTMLElement).offsetWidth / 2;
              return cx - b;
            },
            rotate: stagger([-8, 8]),
            duration: 700,
            ease: "inOutQuart",
          })
          .add(r.querySelector(".ld-one")!, { opacity: [0, 1], scale: [0.6, 1], duration: 500, ease: "outBack(2)" }, "-=200")
          .add(r.querySelectorAll(".ld-fade"), { opacity: [1, 0], translateY: [0, -16], duration: 500, delay: stagger(60), ease: "inQuad" }, "+=250")
          .add(r, { clipPath: ["inset(0 0 0% 0)", "inset(0 0 100% 0)"], duration: 900, ease: "inOutQuart" }, "-=150")
          .then(() => setGone(true));
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (gone) return null;
  return (
    <div ref={root} className="fixed inset-0 z-[100] flex flex-col justify-between bg-[#04060c] p-6 sm:p-10" style={{ clipPath: "inset(0 0 0% 0)" }}>
      <div className="ld-fade flex justify-between font-mono text-[11px] tracking-[0.2em] text-[#7c87b3]">
        <span>CARETHREAD</span>
        <span className="flex items-center gap-5">
          <span className="hidden sm:inline">FICTIONAL CASE · ROSA D.</span>
          <a href="/app" className="text-[#4cc9ff] transition-colors hover:text-[#eef2ff]">
            SKIP TO THE WORKSPACE →
          </a>
        </span>
      </div>
      <div className="ld-fade relative mx-auto w-full max-w-[760px]">
        <div className="ld-row relative flex justify-between gap-2">
          {LOAD_TILES.map((t, i) => (
            <div
              key={t.t}
              ref={(n) => void (tiles.current[i] = n)}
              className="flex h-[58px] flex-1 flex-col justify-between rounded-[8px] border px-2 py-1.5 font-mono text-[8.5px] tracking-[0.12em] transition-colors duration-300 sm:h-[74px] sm:text-[9.5px]"
              style={{ borderColor: "rgba(160,180,255,0.14)", color: "#4a5679", background: "rgba(10,15,34,0.85)" }}
            >
              <span>{t.d}</span>
              <span className="font-sans text-[10px] font-semibold tracking-[0.04em] sm:text-[12px]">{t.t}</span>
            </div>
          ))}
          <div className="ld-one pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#4cc9ff] bg-[#04060c] px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-[#4cc9ff] opacity-0 shadow-[0_0_30px_rgba(76,201,255,.5)]">
            ONE CASE
          </div>
        </div>
      </div>
      <div className="ld-fade">
        <div className="font-mono text-[11px] tracking-[0.18em] text-[#9fb4d8]">
          <span ref={line} />
        </div>
        <div className="mt-3 flex items-end justify-between">
          <span ref={num} className="text-[96px] font-semibold leading-none tracking-[-0.05em] text-[#eef2ff] tabular-nums sm:text-[180px]">
            000
          </span>
          <span className="mb-4 hidden max-w-[260px] text-right text-[13px] leading-relaxed text-[#7c87b3] sm:block">
            Scroll is time. You are about to follow one case from March to October.
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------------- HUD: case clock, chapter chip, rail, ruler ---------------- */
export function Hud() {
  const date = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const counter = useRef<HTMLDivElement>(null);
  const counterNum = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const [ch, setCh] = useState(0);
  const chip = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = -1;
    let shown = "";
    const tick = () => {
      const S = W.S;
      const i = Math.min(CHAPTERS.length - 1, Math.floor(S));
      const f = S - i;
      const a = toMs(CHAPTERS[i].date);
      const b = toMs(CHAPTERS[Math.min(CHAPTERS.length - 1, i + 1)].date);
      const ms = Math.round((a + (b - a) * f) / dayMs) * dayMs;
      const txt = fmt(ms);
      if (txt !== shown && date.current) {
        shown = txt;
        date.current.textContent = txt;
        animate(date.current, { opacity: [0.4, 1], duration: 300 });
      }
      if (W.ch !== last) {
        last = W.ch;
        setCh(W.ch);
      }
      if (ruler.current) ruler.current.style.transform = `translateX(${clamp(S / CHAPTERS.length) * 100}%)`;
      // live tunnel counter
      const tv = band(W.t.scatter, 0.25, 0.32, 0.92, 1.0);
      if (counter.current) {
        counter.current.style.opacity = String(tv);
        counter.current.style.visibility = tv < 0.01 ? "hidden" : "visible";
      }
      if (counterNum.current) counterNum.current.textContent = String(W.passed).padStart(4, "0");
      if (hint.current) hint.current.style.opacity = String(1 - clamp(W.t.hook * 8 + 1));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!chip.current) return;
    animate(chip.current.querySelectorAll("span"), { opacity: [0, 1], translateY: [8, 0], delay: stagger(40), duration: 500, ease: "outExpo" });
    // the title resolves out of random glyphs, left to right
    const el = chip.current.querySelector<HTMLElement>("[data-title]");
    if (!el) return;
    const final = CHAPTERS[ch].title.toUpperCase();
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, (performance.now() - start) / 520);
      const n = Math.floor(p * final.length);
      el.textContent = final
        .split("")
        .map((c, i) => (i < n || c === " " ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
        .join("");
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ch]);

  const c = CHAPTERS[ch];
  return (
    <div className="pointer-events-none fixed inset-0 z-40 font-mono text-[10.5px] tracking-[0.16em] text-[#9aa6c8]">
      {/* top-left: brand + chapter */}
      <div className="absolute left-4 top-4 flex items-center gap-3 sm:left-7 sm:top-6">
        <a href="#top" className="pointer-events-auto flex items-center gap-2 text-[12px] font-semibold tracking-[0.22em] text-[#eef2ff]">
          <svg width="18" height="18" viewBox="0 0 32 32" fill="none" aria-hidden>
            <path d="M5 20c4-10 8-10 11-4s7 6 11-4" stroke="#4cc9ff" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M5 12c4 10 8 10 11 4s7-6 11 4" stroke="#eef2ff" strokeOpacity=".8" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          CARETHREAD
        </a>
        <span ref={chip} key={ch} className="hidden items-center gap-2 sm:flex">
          <span className="text-[#4a5679]">/</span>
          <span style={{ color: c.color }}>CH {c.n}</span>
          <span data-title className="text-[#c7d0ea]">{c.title.toUpperCase()}</span>
        </span>
      </div>
      {/* top-center: site pages (Home selected on arrival) */}
      <div className="absolute inset-x-0 top-14 flex justify-center sm:top-4">
        <SiteNav />
      </div>
      {/* top-right: the case clock */}
      <div className="absolute right-4 top-4 text-right sm:right-7 sm:top-6">
        <div className="text-[#5d6a90]">CASE CLOCK</div>
        <span ref={date} className="text-[12px] text-[#eef2ff]">
          MAR 09 · 2026
        </span>
        <a href="/app" className="pointer-events-auto mt-2 block text-[11px] font-semibold tracking-[0.2em] text-[#4cc9ff] transition-colors hover:text-[#eef2ff]">
          OPEN WORKSPACE →
        </a>
      </div>
      {/* right rail */}
      <div className="absolute right-5 top-1/2 hidden -translate-y-1/2 flex-col items-end gap-2.5 lg:flex">
        {CHAPTERS.map((x, i) => (
          <div key={x.id} className="flex items-center gap-2 transition-all duration-500" style={{ opacity: i === ch ? 1 : 0.35 }}>
            <span className="transition-all duration-500" style={{ color: i === ch ? x.color : undefined, opacity: i === ch ? 1 : 0, transform: i === ch ? "none" : "translateX(6px)" }}>
              {x.title.toUpperCase()}
            </span>
            <span className="block h-px transition-all duration-500" style={{ width: i === ch ? 26 : 12, background: i === ch ? x.color : "#5d6a90" }} />
          </div>
        ))}
      </div>
      {/* bottom: tick ruler */}
      <div className="absolute bottom-5 left-4 right-4 sm:left-7 sm:right-7">
        <div className="relative h-4 overflow-hidden">
          <div className="absolute inset-0 flex justify-between">
            {Array.from({ length: 61 }, (_, i) => (
              <span key={i} className="w-px bg-[#2a3350]" style={{ height: i % 6 === 0 ? 12 : 6, marginTop: i % 6 === 0 ? 0 : 6 }} />
            ))}
          </div>
          <div ref={ruler} className="absolute inset-y-0 left-0 w-full" style={{ transform: "translateX(0%)" }}>
            <span className="absolute -left-px top-0 h-4 w-[2px]" style={{ background: c.color, boxShadow: `0 0 10px ${c.color}` }} />
          </div>
        </div>
        <div className="mt-1.5 flex justify-between text-[#5d6a90]">
          <span>MAR 02</span>
          <span className="hidden sm:inline">ONE FICTIONAL CASE · SCROLL IS TIME</span>
          <span>OCT 22</span>
        </div>
      </div>
      {/* scroll hint */}
      <div ref={hint} className="absolute bottom-16 left-1/2 -translate-x-1/2 text-center text-[#9aa6c8]">
        <div>SCROLL TO BEGIN</div>
        <div className="mx-auto mt-2 h-8 w-px animate-pulse bg-gradient-to-b from-[#9aa6c8] to-transparent" />
      </div>
      {/* tunnel counter */}
      <div ref={counter} className="absolute left-1/2 top-[18%] -translate-x-1/2 text-center" style={{ opacity: 0 }}>
        <div className="text-[#7c87b3]">RECORDS PASSED</div>
        <span ref={counterNum} className="mt-1 block font-sans text-[64px] font-semibold tracking-[-0.04em] text-[#eef2ff] tabular-nums sm:text-[96px]">
          0000
        </span>
        <div className="text-[#7c87b3]">EACH PANEL IS A RECORD · NONE ARE CONNECTED</div>
      </div>
    </div>
  );
}

/* ---------------- Callouts: leader lines pinned to Rosa's records in 3D ---------------- */
const CALLOUTS = [
  { card: 0, at: [0.1, 0.14, 0.22, 0.26], k: "01 · RECORDS ARRIVE APART", t: "A visit note. An order. Weeks later, a report. Different systems, different days." },
  { card: 2, at: [0.18, 0.22, 0.32, 0.36], k: "LAB · IN CONTEXT", t: "The CBC answers part of the question. It still belongs to the case." },
  { card: 3, at: [0.3, 0.35, 0.5, 0.55], k: "02 · THE EXTRA FINDING HIDES", t: "8 mm nodule. Follow-up CT in 6–12 months. Paragraph three." },
  { card: 4, at: [0.46, 0.5, 0.62, 0.66], k: "03 · THE ANSWER LOOKS COMPLETE", t: "“CT negative for pneumonia.” The original question closes. The new one never opens." },
  { card: 5, at: [0.6, 0.64, 0.76, 0.8], k: "04 · PROGRESS IS AN ILLUSION", t: "An attended visit after the report. For knee pain. It can't close a chest CT." },
  { card: 6, at: [0.74, 0.78, 0.9, 0.95], k: "05 · THE BARRIER IS INVISIBLE", t: "“No ride to the imaging center.” It lives in a portal message, never on the task." },
];

export function Callouts() {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = W.t.unravel;
      // only the nearest record ahead gets a callout, so two never stack
      let best = -1;
      let bestD = Infinity;
      CALLOUTS.forEach((c, i) => {
        const a = W.anchors["c" + c.card];
        if (a?.visible && a.d !== undefined && a.d > 3.4 && a.d < 15 && a.d < bestD) {
          bestD = a.d;
          best = i;
        }
      });
      CALLOUTS.forEach((c, i) => {
        const el = refs.current[i];
        if (!el) return;
        const a = W.anchors["c" + c.card];
        // shown while its record is 4–15 units ahead of the camera, so it rides with the fly-by
        const d = a?.d ?? -1;
        const v = i === best && a?.visible && t > 0.02 && t < 1 ? band(d, 3.4, 5.2, 12, 15) : 0;
        el.style.opacity = String(v);
        el.style.visibility = v < 0.01 ? "hidden" : "visible";
        if (!a || v < 0.01) return;
        const right = a.x >= window.innerWidth / 2; // always point away from the centre, toward empty space
        const mob = window.innerWidth < 768;
        const lx = mob ? 0 : right ? 150 : -150;
        // the closer the record, the bigger it is on screen, so the label lifts further away from it
        const lift = Math.max(110, 820 / Math.max(1, a.d ?? 8));
        const ly = mob ? Math.max(120, lift * 0.8) : -lift;
        el.style.transform = `translate3d(${a.x}px, ${a.y}px, 0)`;
        const line = el.querySelector<SVGLineElement>("line")!;
        line.setAttribute("x2", String(lx * v));
        line.setAttribute("y2", String(ly * v));
        const box = el.querySelector<HTMLElement>(".box")!;
        const bw = Math.min(300, window.innerWidth * 0.8);
        let bx = a.x + lx + (mob ? -bw / 2 : right ? 0 : -bw);
        bx = Math.max(16, Math.min(window.innerWidth - bw - 16, bx));
        box.style.transform = `translate(${bx - a.x}px, ${ly}px) translate(0, ${mob ? "0" : "-100%"})`;
        box.style.textAlign = mob ? "center" : right ? "left" : "right";
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 z-30">
      {CALLOUTS.map((c, i) => (
        <div key={i} ref={(n) => void (refs.current[i] = n)} className="absolute left-0 top-0" style={{ opacity: 0 }}>
          <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
            <circle r="4" fill="#eef2ff" />
            <circle r="9" fill="none" stroke="#eef2ff" strokeOpacity=".4" />
            <line x1="0" y1="0" x2="0" y2="0" stroke="#eef2ff" strokeOpacity=".7" strokeWidth="1" />
          </svg>
          <div className="box absolute left-0 top-0 w-[min(300px,80vw)]">
            <div className="font-mono text-[10.5px] tracking-[0.16em] text-[#ffb547]">{c.k}</div>
            <div className="mt-1.5 text-[15px] leading-snug text-[#eef2ff]">{c.t}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
