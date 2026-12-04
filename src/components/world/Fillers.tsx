"use client";

import { animate, createTimeline, stagger } from "animejs";
import { BellOff, BellRing, Check, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { COLOR } from "./chapters";
import { W, clamp } from "./state";

const MONO = "font-mono text-[10px] tracking-[0.16em]";
const card = "relative rounded-[14px] border border-white/[0.07] bg-[#070b18]/70 p-4 backdrop-blur-xl";

/** Runs `start` once when the element first scrolls into view. Returns cleanup for loops. */
function useInView(ref: React.RefObject<HTMLElement | null>, start: (el: HTMLElement) => (() => void) | void) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let stop: (() => void) | void;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !stop) {
          stop = start(el) ?? (() => undefined);
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (stop) stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/* ================= CH 03 · right column: where it breaks + the studies side by side ================= */
const STEPS = [
  { t: "Recommended", d: "CT report, Mar 9", state: "done" },
  { t: "Ordered", d: "never placed", state: "stop" },
  { t: "Scheduled", d: "", state: "wait" },
  { t: "Performed", d: "", state: "wait" },
  { t: "Reviewed", d: "", state: "wait" },
] as const;

const BARS = [
  { k: "Lung nodules", v: 29, label: "got the follow-up", c: COLOR.verified },
  { k: "Lab results", v: 62, label: "not followed up (up to)", c: COLOR.followup },
  { k: "Critical imaging alerts", v: 7.7, label: "no timely follow-up", c: COLOR.test },
];

export function GapAside() {
  const root = useRef<HTMLDivElement>(null);
  useInView(root, (el) => {
    const anims: { pause: () => void }[] = [];
    animate(el.querySelectorAll("[data-in]"), { opacity: [0, 1], translateY: [18, 0], delay: stagger(90), duration: 800, ease: "outExpo" });
    el.querySelectorAll<HTMLElement>("[data-bar]").forEach((b, i) => {
      animate(b, { scaleX: [0, Number(b.dataset.bar) / 100], duration: 1400, delay: 400 + i * 180, ease: "outQuart" });
    });
    el.querySelectorAll<HTMLElement>("[data-num]").forEach((n, i) => {
      const o = { v: 0 };
      const to = Number(n.dataset.num);
      animate(o, { v: to, duration: 1400, delay: 400 + i * 180, ease: "outQuart", onUpdate: () => (n.textContent = (to % 1 ? o.v.toFixed(1) : Math.round(o.v)) + "%") });
    });
    if (W.calm) return;
    // a pulse runs down Rosa's chain and dies at "Ordered", again and again
    const pulse = el.querySelector<HTMLElement>("[data-pulse]");
    const stop = el.querySelector<HTMLElement>("[data-stop]");
    if (pulse && stop) {
      const tl = createTimeline({ loop: true, loopDelay: 700 })
        .add(pulse, { translateY: [0, 46], opacity: [0, 1, 1], duration: 1100, ease: "inOutSine" })
        .add(pulse, { scale: [1, 2.6], opacity: [1, 0], duration: 500, ease: "outQuad" })
        .add(stop, { scale: [1, 1.18, 1], duration: 500, ease: "outBack(3)" }, "-=500");
      anims.push(tl);
    }
    const waits = el.querySelectorAll<HTMLElement>("[data-wait]");
    if (waits.length) anims.push(animate(waits, { opacity: [0.35, 0.8, 0.35], duration: 1800, delay: stagger(220), loop: true, ease: "inOutSine" }));
    return () => anims.forEach((a) => a.pause());
  });

  return (
    <div ref={root} className="hidden min-w-0 flex-1 xl:block">
      <div className="sticky top-[13vh] flex h-[76vh] flex-col justify-between">
        <div data-in className={card} style={{ opacity: 0 }}>
          <div className={`${MONO} flex items-center gap-2 text-[#ff5c7a]`}>
            <span className="h-px w-5 bg-[#ff5c7a]" /> WHERE IT BREAKS · ROSA&apos;S CASE
          </div>
          <div className="relative mt-3">
            <span className="absolute left-[9px] top-2 h-[calc(100%-16px)] w-px bg-gradient-to-b from-[#ffb547] via-[#ff5c7a]/60 to-white/10" />
            <span data-pulse className="absolute left-[5px] top-[6px] h-[9px] w-[9px] rounded-full bg-[#ffb547] shadow-[0_0_14px_#ffb547]" style={{ opacity: 0 }} />
            {STEPS.map((s) => (
              <div key={s.t} className="relative flex items-center gap-3 py-[5px]" data-wait={s.state === "wait" ? "" : undefined}>
                <span
                  data-stop={s.state === "stop" ? "" : undefined}
                  className="relative z-10 grid h-[19px] w-[19px] shrink-0 place-items-center rounded-full border"
                  style={
                    s.state === "done"
                      ? { borderColor: COLOR.followup, background: "rgba(255,181,71,.15)", color: COLOR.followup }
                      : s.state === "stop"
                        ? { borderColor: COLOR.missed, background: "rgba(255,92,122,.15)", color: COLOR.missed, boxShadow: "0 0 16px -2px #ff5c7a" }
                        : { borderColor: "rgba(160,180,255,.18)", background: "#070b18", color: "#4a5679" }
                  }
                >
                  {s.state === "done" ? <Check size={11} /> : s.state === "stop" ? <X size={11} /> : <span className="h-1 w-1 rounded-full bg-current" />}
                </span>
                <span className="text-[13px] font-medium" style={{ color: s.state === "wait" ? "#5d6a90" : "#eef2ff" }}>
                  {s.t}
                </span>
                {s.d && (
                  <span className={`${MONO} ml-auto !text-[9px]`} style={{ color: s.state === "stop" ? COLOR.missed : "#7c87b3" }}>
                    {s.d.toUpperCase()}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div data-in className={card} style={{ opacity: 0 }}>
          <div className={`${MONO} flex items-center gap-2 text-[#9fb4d8]`}>
            <span className="h-px w-5 bg-[#9fb4d8]" /> THE THREE STUDIES, SIDE BY SIDE
          </div>
          <div className="mt-3 space-y-3">
            {BARS.map((b) => (
              <div key={b.k}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[12.5px] text-[#dfe5f7]">{b.k}</span>
                  <span data-num={b.v} className="text-[18px] font-semibold tabular-nums tracking-tight" style={{ color: b.c }}>
                    0%
                  </span>
                </div>
                <div className="mt-1 h-[6px] overflow-hidden rounded-full bg-white/[0.05]">
                  <span data-bar={b.v} className="block h-full origin-left rounded-full" style={{ background: `linear-gradient(90deg, ${b.c}40, ${b.c})`, boxShadow: `0 0 12px ${b.c}`, transform: "scaleX(0)" }} />
                </div>
                <div className={`${MONO} mt-1 !text-[9px] text-[#5d6a90]`}>{b.label.toUpperCase()}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= CH 07 · bottom band: which feature, and the two cases it handled ================= */
const TILES = ["Case map", "History", "Every claim cited", "False completion", "Contradictions", "Changed records", "AI, inspectable", "No false alarms", "Every role"];
const LANES = [
  { who: "Rosa D.", ev: ["Visit", "CT order", "CT report", "Ortho visit", "Portal msg"], end: "Alert: rescan not ordered", c: COLOR.followup, alert: true },
  { who: "Daniel O.", ev: ["Visit", "MRI order", "MRI done", "Result read", "Reviewed"], end: "Done on time · no alert", c: COLOR.verified, alert: false },
];

export function FeaturesBand() {
  const root = useRef<HTMLDivElement>(null);
  const idx = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  const fill = useRef<HTMLSpanElement>(null);

  // follows the horizontal track: which feature is in front
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const tick = () => {
      const p = clamp((W.t.features - 0.06) / 0.88);
      const i = Math.round(p * (TILES.length - 1));
      if (fill.current) fill.current.style.transform = `scaleX(${p})`;
      if (i !== last) {
        last = i;
        if (idx.current) idx.current.textContent = String(i + 1).padStart(2, "0");
        if (name.current) {
          name.current.textContent = TILES[i];
          animate(name.current, { opacity: [0, 1], translateY: [8, 0], duration: 450, ease: "outExpo" });
        }
        dots.current.forEach((d, k) => {
          if (!d) return;
          d.style.background = k === i ? COLOR.result : k < i ? "rgba(45,226,195,.45)" : "rgba(160,180,255,.15)";
          d.style.transform = k === i ? "scale(1.6)" : "scale(1)";
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // the two cases replay: events light up in order, then Rosa raises one alert and Daniel stays quiet
  useInView(root, (el) => {
    if (W.calm) {
      el.querySelectorAll<HTMLElement>("[data-ev],[data-end]").forEach((n) => (n.style.opacity = "1"));
      return;
    }
    const tl = createTimeline({ loop: true, loopDelay: 1600 });
    el.querySelectorAll<HTMLElement>("[data-lane]").forEach((lane, li) => {
      const at = li * 250;
      tl.add(lane.querySelector("[data-track]")!, { scaleX: [0, 1], duration: 2200, ease: "inOutSine" }, at)
        .add(lane.querySelectorAll("[data-ev]"), { opacity: [0.2, 1], scale: [0.6, 1], delay: stagger(420), duration: 400, ease: "outBack(2)" }, at)
        .add(lane.querySelector("[data-end]")!, { opacity: [0, 1], translateX: [-10, 0], duration: 500, ease: "outExpo" }, at + 2300);
    });
    tl.add(el.querySelectorAll("[data-ring]"), { scale: [1, 1.25, 1], duration: 700, ease: "inOutSine" }, 2900);
    tl.add(el.querySelectorAll("[data-ev],[data-end]"), { opacity: 0.2, duration: 400 }, 6200);
    return () => tl.pause();
  });

  return (
    <div
      ref={root}
      className="pointer-events-none absolute inset-x-5 bottom-[74px] hidden gap-3 sm:inset-x-12 lg:[@media(min-height:860px)]:grid"
      style={{ gridTemplateColumns: "minmax(0,0.8fr) minmax(0,2fr)" }}
    >
      <div className={card}>
        <div className={`${MONO} text-[#2de2c3]`}>FEATURE</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span ref={idx} className="text-[34px] font-semibold leading-none tracking-[-0.04em] text-[#eef2ff] tabular-nums">
            01
          </span>
          <span className="text-[13px] text-[#7c87b3]">/ {String(TILES.length).padStart(2, "0")}</span>
          <span ref={name} className="ml-1 truncate text-[14px] font-medium text-[#2de2c3]">
            {TILES[0]}
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2">
          {TILES.map((t, k) => (
            <span key={t} ref={(n) => void (dots.current[k] = n)} className="h-1.5 w-1.5 rounded-full transition-all duration-300" style={{ background: "rgba(160,180,255,.15)" }} />
          ))}
        </div>
        <div className="mt-2.5 h-[3px] overflow-hidden rounded-full bg-white/[0.05]">
          <span ref={fill} className="block h-full origin-left rounded-full bg-gradient-to-r from-[#2de2c3] to-[#4cc9ff]" style={{ transform: "scaleX(0)" }} />
        </div>
      </div>

      <div className={card}>
        <div className={`${MONO} flex items-center justify-between text-[#7c87b3]`}>
          <span>TWO CASES, ONE ENGINE</span>
          <span className="text-[#5d6a90]">ONE ALERT · ONE QUIET</span>
        </div>
        <div className="mt-2.5 space-y-3">
          {LANES.map((l) => (
            <div key={l.who} data-lane className="flex items-center gap-3">
              <span className="w-[74px] shrink-0 text-[12.5px] font-medium text-[#dfe5f7]">{l.who}</span>
              <div className="relative flex flex-1 items-center justify-between">
                <span className="absolute inset-x-0 top-1/2 h-px bg-white/[0.07]" />
                <span data-track className="absolute inset-x-0 top-1/2 h-px origin-left" style={{ background: `linear-gradient(90deg, ${l.c}22, ${l.c})`, transform: "scaleX(0)" }} />
                {l.ev.map((e) => (
                  <span key={e} data-ev className="relative z-10 flex flex-col items-center" style={{ opacity: 0.2 }}>
                    <span className="h-2 w-2 rounded-full" style={{ background: l.c, boxShadow: `0 0 10px ${l.c}` }} />
                    <span className={`${MONO} mt-1 !text-[8.5px] text-[#9aa6c8]`}>{e.toUpperCase()}</span>
                  </span>
                ))}
              </div>
              <span data-end className="flex w-[190px] shrink-0 items-center gap-2 text-[12px]" style={{ opacity: 0, color: l.c }}>
                <span data-ring className="grid h-7 w-7 shrink-0 place-items-center rounded-full border" style={{ borderColor: `${l.c}66`, background: `${l.c}18` }}>
                  {l.alert ? <BellRing size={13} /> : <BellOff size={13} />}
                </span>
                {l.end}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
