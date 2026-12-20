"use client";

import { animate, createDrawable, createTimeline, stagger, utils } from "animejs";
import { useEffect, useRef } from "react";
import { CHAPTERS, COLOR } from "./chapters";
import { W, band, clamp } from "./state";

/**
 * Side panels and a ticker that fill the empty edges of chapters 01 (the buried follow-up)
 * and 02 (the tunnel of records). Wide screens only; timed around the captions so nothing overlaps.
 */

const MONO = "font-mono text-[10px] tracking-[0.16em]";
const dayMs = 864e5;
const toMs = (d: string) => new Date(d + "T12:00:00Z").getTime();
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const short = (ms: number) => {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")} ${d.getUTCFullYear()}`;
};

/** The case clock, exactly as the HUD computes it. */
function caseMs() {
  const S = W.S;
  const i = Math.min(CHAPTERS.length - 1, Math.floor(S));
  const a = toMs(CHAPTERS[i].date);
  const b = toMs(CHAPTERS[Math.min(CHAPTERS.length - 1, i + 1)].date);
  return Math.round((a + (b - a) * (S - i)) / dayMs) * dayMs;
}

const REPORT = toMs("2026-03-09");
const OPENS = toMs("2026-09-09");
const CLOSES = toMs("2027-03-09");

const FILE = [
  { d: "MAR 02", t: "Visit note", s: "Primary care", c: COLOR.concern },
  { d: "MAR 02", t: "CT chest order", s: "Primary care", c: COLOR.test },
  { d: "MAR 04", t: "CBC", s: "Hospital lab", c: COLOR.result },
  { d: "MAR 09", t: "CT chest report", s: "Imaging center", c: COLOR.followup, hot: true },
  { d: "MAY 20", t: "Ortho visit", s: "Orthopedics", c: COLOR.barrier },
  { d: "SEP 15", t: "Portal message", s: "Patient portal", c: COLOR.ice },
];

const SOURCES = [
  { n: "Primary care", c: COLOR.concern, share: 0.27 },
  { n: "Radiology", c: COLOR.followup, share: 0.21 },
  { n: "Hospital lab", c: COLOR.result, share: 0.19 },
  { n: "Patient portal", c: COLOR.test, share: 0.15 },
  { n: "Orthopedics", c: COLOR.barrier, share: 0.11 },
  { n: "Pharmacy", c: COLOR.ice, share: 0.07 },
];

const TICK_A = [
  "CT CHEST · IMAGING CENTER · MAR 09",
  "CBC · HOSPITAL LAB · MAR 04",
  "VISIT NOTE · PRIMARY CARE · MAR 02",
  "REFILL · PHARMACY · APR 11",
  "KNEE X-RAY · ORTHOPEDICS · MAY 20",
  "PORTAL MESSAGE · SEP 15",
  "BMP · HOSPITAL LAB · JUN 03",
  "FAX · OUTSIDE RECORD · JUL 22",
];
const TICK_B = [
  "NO OWNER NAMED",
  "RECOMMENDATION NOT ORDERED",
  "RESULT READ · FOLLOW-UP NOT TRACKED",
  "APPOINTMENT ATTENDED · DIFFERENT PROBLEM",
  "BARRIER IN A MESSAGE · NOT ON A TASK",
  "3 SYSTEMS · 0 SHARED THREADS",
];
const TICK_COLORS = [COLOR.followup, COLOR.result, COLOR.concern, COLOR.ice, COLOR.barrier, COLOR.test, COLOR.result, COLOR.ice];

/** Shows/hides a panel by opacity, and plays its entrance once each time it appears. */
function show(el: HTMLElement | null, v: number, enter: (el: HTMLElement) => void) {
  if (!el) return;
  el.style.opacity = String(v);
  el.style.visibility = v < 0.01 ? "hidden" : "visible";
  const on = v > 0.05;
  if (on && el.dataset.on !== "1") {
    el.dataset.on = "1";
    enter(el);
  } else if (!on && el.dataset.on === "1") el.dataset.on = "0";
}

const rise = (el: HTMLElement) =>
  animate(el.querySelectorAll("[data-in]"), { opacity: [0, 1], translateX: [el.dataset.side === "r" ? 14 : -14, 0], delay: stagger(55), duration: 650, ease: "outExpo" });

export function SideHud() {
  const hookL = useRef<HTMLDivElement>(null);
  const hookR = useRef<HTMLDivElement>(null);
  const tunL = useRef<HTMLDivElement>(null);
  const tunR = useRef<HTMLDivElement>(null);
  const ticker = useRef<HTMLDivElement>(null);
  const days = useRef<HTMLSpanElement>(null);
  const windowTxt = useRef<HTMLSpanElement>(null);
  const windowBar = useRef<HTMLSpanElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const ringTxt = useRef<SVGTextElement>(null);
  const counts = useRef<(HTMLSpanElement | null)[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const rowA = useRef<HTMLDivElement>(null);
  const rowB = useRef<HTMLDivElement>(null);
  const graph = useRef<SVGSVGElement>(null);

  // frame loop: visibility from story time, live numbers, ticker speed from scroll velocity
  useEffect(() => {
    let raf = 0;
    let offA = 0;
    let offB = 0;
    let lastDays = "";
    const tick = () => {
      const h = W.t.hook;
      const s = W.t.scatter;
      // left: after the opening headline leaves; right: once the paragraph-three caption has gone
      show(hookL.current, band(h, 0.2, 0.28, 0.97, 1.04), rise);
      show(hookR.current, band(h, 0.66, 0.72, 0.97, 1.04), rise);
      show(tunL.current, band(s, 0.06, 0.14, 0.95, 1.02), rise);
      show(tunR.current, band(s, 0.06, 0.14, 0.95, 1.02), rise);
      show(ticker.current, band(s, 0.04, 0.12, 0.96, 1.03), () => undefined);

      const now = caseMs();
      const d = String(Math.max(0, Math.round((now - REPORT) / dayMs)));
      if (days.current && d !== lastDays) {
        lastDays = d;
        days.current.textContent = d.padStart(3, "0");
      }
      const p = clamp((now - OPENS) / (CLOSES - OPENS));
      if (windowBar.current) windowBar.current.style.transform = `scaleX(${p})`;
      if (windowTxt.current) windowTxt.current.textContent = now < OPENS ? `OPENS IN ${Math.round((OPENS - now) / dayMs)} DAYS` : `${Math.round((CLOSES - now) / dayMs)} DAYS LEFT`;
      // the ring counts down the time until the rescan window opens
      const q = clamp((now - REPORT) / (OPENS - REPORT));
      if (ring.current) ring.current.style.strokeDashoffset = String(188.5 * (1 - q));
      if (ringTxt.current) ringTxt.current.textContent = `${Math.round(q * 100)}%`;

      SOURCES.forEach((x, i) => {
        const n = Math.round(W.passed * x.share);
        const c = counts.current[i];
        if (c && c.textContent !== String(n)) c.textContent = String(n);
        const b = bars.current[i];
        if (b) b.style.transform = `scaleX(${clamp(n / 90)})`;
      });

      if (ticker.current?.style.visibility === "visible" && !W.calm) {
        const sp = 0.6 + Math.min(6, Math.abs(W.vel) * 0.25);
        offA -= sp;
        offB += sp * 0.7;
        for (const [row, off] of [
          [rowA.current, offA],
          [rowB.current, offB],
        ] as const) {
          if (!row) continue;
          const half = row.scrollWidth / 2;
          const x = ((off % half) + half) % half;
          row.style.transform = `translate3d(${-x}px,0,0)`;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // looping life inside the panels (anime.js): scan sweep, pulses, drifting record nodes whose links never hold
  useEffect(() => {
    if (W.calm) return;
    const anims: { pause: () => void }[] = [];
    const sweep = hookL.current?.querySelector<HTMLElement>("[data-sweep]");
    if (sweep) anims.push(animate(sweep, { translateY: ["0%", "620%"], opacity: [0, 0.9, 0], duration: 2600, ease: "inOutSine", loop: true, loopDelay: 500 }));
    const hot = hookL.current?.querySelectorAll<HTMLElement>("[data-hot]");
    if (hot?.length) anims.push(animate(hot, { boxShadow: ["0 0 0px 0 rgba(255,181,71,0)", "0 0 22px -2px rgba(255,181,71,.55)", "0 0 0px 0 rgba(255,181,71,0)"], duration: 2200, loop: true, ease: "inOutSine" }));
    const blink = document.querySelectorAll<HTMLElement>("[data-blink]");
    if (blink.length) anims.push(animate(blink, { opacity: [1, 0.25, 1], duration: 1400, loop: true, ease: "inOutSine", delay: stagger(300) }));

    const g = graph.current;
    if (g) {
      const nodes = Array.from(g.querySelectorAll<SVGGElement>("[data-node]"));
      nodes.forEach((n) => {
        const drift = () =>
          animate(n, { translateX: utils.random(-16, 16), translateY: utils.random(-14, 14), duration: utils.random(2200, 3600), ease: "inOutSine", onComplete: drift });
        anims.push(drift());
      });
      const lines = Array.from(g.querySelectorAll<SVGLineElement>("[data-link]"));
      const draw = createDrawable(lines);
      // a link starts to form between two records, then breaks: nothing ever joins them up
      const tl = createTimeline({ loop: true });
      draw.forEach((l, i) => {
        tl.add(l, { draw: ["0 0", "0 1"], duration: 700, ease: "outQuad" }, i * 450).add(l, { draw: ["0 1", "1 1"], opacity: [1, 0.2], duration: 500, ease: "inQuad" }, i * 450 + 900);
      });
      anims.push(tl);
    }
    return () => anims.forEach((a) => a.pause());
  }, []);

  const panel = "pointer-events-none fixed z-[35] hidden xl:block";
  const card = "rounded-[12px] border border-white/[0.07] bg-[#070b18]/60 backdrop-blur-xl";
  const NODES = [
    [40, 40, COLOR.concern],
    [150, 28, COLOR.test],
    [205, 92, COLOR.result],
    [118, 98, COLOR.followup],
    [30, 150, COLOR.barrier],
    [170, 176, COLOR.ice],
    [92, 200, COLOR.test],
  ] as const;
  const LINKS = [
    [0, 3],
    [3, 2],
    [1, 3],
    [4, 6],
    [3, 5],
    [6, 5],
  ];

  return (
    <>
      {/* ---------- CH 01 · left: Rosa's case file ---------- */}
      <div ref={hookL} data-side="l" className={`${panel} left-7 top-[33%] w-[min(19vw,262px)]`} style={{ opacity: 0, visibility: "hidden" }}>
        <div data-in className={`${MONO} flex items-center gap-2 text-[#ffb547]`}>
          <span className="h-px w-5 bg-[#ffb547]" /> ROSA D. · CASE FILE
        </div>
        <div className={`${card} relative mt-3 overflow-hidden p-2`}>
          <span data-sweep className="pointer-events-none absolute inset-x-0 top-0 h-[16%] bg-gradient-to-b from-transparent via-[#4cc9ff]/10 to-transparent" />
          {FILE.map((f) => (
            <div
              key={f.t}
              data-in
              data-hot={f.hot ? "" : undefined}
              className="relative flex items-center gap-2.5 rounded-[8px] px-2 py-[7px]"
              style={f.hot ? { background: "rgba(255,181,71,.08)", border: "1px solid rgba(255,181,71,.35)" } : { border: "1px solid transparent" }}
            >
              <span className="h-6 w-[2px] shrink-0 rounded-full" style={{ background: f.c, boxShadow: `0 0 8px ${f.c}` }} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-[#dfe5f7]">{f.t}</div>
                <div className={`${MONO} truncate !text-[9px] text-[#5d6a90]`}>{f.s.toUpperCase()}</div>
              </div>
              <span className={`${MONO} !text-[9px]`} style={{ color: f.hot ? "#ffb547" : "#5d6a90" }}>
                {f.d}
              </span>
            </div>
          ))}
        </div>
        <div data-in className={`${card} mt-2 flex items-center justify-between px-3 py-2.5`}>
          <div>
            <div className={`${MONO} !text-[9px] text-[#7c87b3]`}>DAYS SINCE THE REPORT</div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#ffb547]">
              <span data-blink className="h-1.5 w-1.5 rounded-full bg-[#ffb547]" /> rescan not ordered
            </div>
          </div>
          <span ref={days} className="text-[34px] font-semibold leading-none tracking-[-0.04em] text-[#eef2ff] tabular-nums">
            000
          </span>
        </div>
      </div>

      {/* ---------- CH 01 · right: what the report asked for ---------- */}
      <div ref={hookR} data-side="r" className={`${panel} right-[190px] top-[40%] w-[290px]`} style={{ opacity: 0, visibility: "hidden" }}>
        <div data-in className={`${MONO} flex items-center justify-end gap-2 text-[#ffb547]`}>
          WHAT THE REPORT ASKED FOR <span className="h-px w-5 bg-[#ffb547]" />
        </div>
        <div className={`${card} mt-3 p-3.5`}>
          <div data-in className="flex items-center gap-3">
            <svg width="70" height="70" viewBox="0 0 70 70" className="shrink-0 -rotate-90">
              <circle cx="35" cy="35" r="30" fill="none" stroke="rgba(160,180,255,.12)" strokeWidth="5" />
              <circle ref={ring} cx="35" cy="35" r="30" fill="none" stroke="#ffb547" strokeWidth="5" strokeLinecap="round" strokeDasharray="188.5" strokeDashoffset="188.5" style={{ filter: "drop-shadow(0 0 6px #ffb547)" }} />
              <text ref={ringTxt} x="35" y="39" textAnchor="middle" className="rotate-90 fill-[#eef2ff] text-[13px] font-semibold" style={{ transformOrigin: "35px 35px" }}>
                0%
              </text>
            </svg>
            <div>
              <div className={`${MONO} !text-[9px] text-[#7c87b3]`}>TO THE RESCAN WINDOW</div>
              <div className="mt-1 text-[13.5px] font-semibold leading-snug text-[#eef2ff]">Chest CT in 6–12 months</div>
            </div>
          </div>
          {[
            ["FINDING", "8 mm solid nodule, right upper lobe", "#dfe5f7"],
            ["SOURCE", "CT chest report, paragraph three", "#dfe5f7"],
            ["OWNER", "Not named", "#ffb547"],
            ["ORDERED", "No", "#ffb547"],
          ].map(([k, v, c]) => (
            <div key={k} data-in className="mt-2.5 flex items-baseline justify-between gap-3 border-t border-white/[0.05] pt-2.5">
              <span className={`${MONO} !text-[9px] text-[#5d6a90]`}>{k}</span>
              <span className="text-right text-[12px]" style={{ color: c }}>
                {k === "OWNER" || k === "ORDERED" ? <span data-blink>{v}</span> : v}
              </span>
            </div>
          ))}
          <div data-in className="mt-3 border-t border-white/[0.05] pt-2.5">
            <div className={`${MONO} flex justify-between !text-[9px] text-[#5d6a90]`}>
              <span>{short(OPENS)}</span>
              <span ref={windowTxt} className="text-[#ffb547]" />
              <span>{short(CLOSES)}</span>
            </div>
            <div className="mt-1.5 h-[5px] overflow-hidden rounded-full bg-white/[0.06]">
              <span ref={windowBar} className="block h-full origin-left rounded-full bg-gradient-to-r from-[#ffb547] to-[#ff8a3d]" style={{ transform: "scaleX(0)" }} />
            </div>
          </div>
        </div>
      </div>

      {/* ---------- CH 02 · left: where the records come from ---------- */}
      <div ref={tunL} data-side="l" className={`${panel} left-7 top-1/2 w-[250px] -translate-y-1/2`} style={{ opacity: 0, visibility: "hidden" }}>
        <div data-in className={`${MONO} flex items-center gap-2 text-[#9fb4d8]`}>
          <span className="h-px w-5 bg-[#9fb4d8]" /> RECORDS BY SOURCE
        </div>
        <div className={`${card} mt-3 space-y-2.5 p-3.5`}>
          {SOURCES.map((x, i) => (
            <div key={x.n} data-in>
              <div className="flex items-baseline justify-between text-[12px] text-[#dfe5f7]">
                <span className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: x.c, boxShadow: `0 0 8px ${x.c}` }} />
                  {x.n}
                </span>
                <span ref={(n) => void (counts.current[i] = n)} className="font-mono text-[11px] tabular-nums text-[#9aa6c8]">
                  0
                </span>
              </div>
              <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-white/[0.05]">
                <span ref={(n) => void (bars.current[i] = n)} className="block h-full origin-left rounded-full" style={{ background: `linear-gradient(90deg, ${x.c}55, ${x.c})`, transform: "scaleX(0)" }} />
              </div>
            </div>
          ))}
        </div>
        <div data-in className={`${card} mt-2 flex items-center justify-between px-3.5 py-2.5`}>
          <span className={`${MONO} !text-[9px] text-[#7c87b3]`}>LINKED TO HER CASE</span>
          <span data-blink className="text-[26px] font-semibold leading-none text-[#ffb547] tabular-nums">
            0
          </span>
        </div>
      </div>

      {/* ---------- CH 02 · right: records that never connect ---------- */}
      <div ref={tunR} data-side="r" className={`${panel} right-[190px] top-1/2 w-[250px] -translate-y-1/2`} style={{ opacity: 0, visibility: "hidden" }}>
        <div data-in className={`${MONO} flex items-center justify-end gap-2 text-[#9fb4d8]`}>
          CONNECTIONS FOUND <span className="h-px w-5 bg-[#9fb4d8]" />
        </div>
        <div data-in className={`${card} mt-3 p-3`}>
          <svg ref={graph} viewBox="0 0 240 230" className="h-[200px] w-full overflow-visible">
            {LINKS.map(([a, b], i) => (
              <line key={i} data-link x1={NODES[a][0]} y1={NODES[a][1]} x2={NODES[b][0]} y2={NODES[b][1]} stroke="#9fb4d8" strokeWidth="1.2" strokeDasharray="4 3" strokeLinecap="round" />
            ))}
            {NODES.map(([x, y, c], i) => (
              <g key={i} data-node>
                <circle cx={x} cy={y} r="13" fill={c} fillOpacity=".08" stroke={c} strokeOpacity=".35" />
                <rect x={x - 6} y={y - 7} width="12" height="14" rx="2" fill="none" stroke={c} strokeWidth="1.3" style={{ filter: `drop-shadow(0 0 4px ${c})` }} />
                <line x1={x - 3} y1={y - 2} x2={x + 3} y2={y - 2} stroke={c} strokeWidth="1" />
                <line x1={x - 3} y1={y + 2} x2={x + 2} y2={y + 2} stroke={c} strokeWidth="1" />
              </g>
            ))}
          </svg>
          <div className="mt-1 flex items-baseline justify-between border-t border-white/[0.05] pt-2.5">
            <span className="text-[12px] text-[#dfe5f7]">Links that held</span>
            <span className="text-[26px] font-semibold leading-none text-[#eef2ff] tabular-nums">0</span>
          </div>
        </div>
      </div>

      {/* ---------- CH 02 · bottom: the stream of records, faster as you scroll ---------- */}
      <div
        ref={ticker}
        className="pointer-events-none fixed inset-x-0 bottom-[68px] z-[35] hidden overflow-hidden sm:block"
        style={{ opacity: 0, visibility: "hidden", maskImage: "linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)", WebkitMaskImage: "linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)" }}
      >
        <div ref={rowA} className="flex w-max gap-2.5 will-change-transform">
          {[...TICK_A, ...TICK_A].map((t, i) => (
            <span key={i} className={`${MONO} flex shrink-0 items-center gap-2 rounded-full border border-white/[0.07] bg-[#070b18]/70 px-3 py-1.5 text-[#c7d0ea] backdrop-blur-md`}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: TICK_COLORS[i % TICK_COLORS.length] }} />
              {t}
            </span>
          ))}
        </div>
        <div ref={rowB} className="mt-2 flex w-max gap-6 will-change-transform">
          {[...TICK_B, ...TICK_B, ...TICK_B].map((t, i) => (
            <span key={i} className={`${MONO} shrink-0 text-[#ffb547]/80`}>
              {t} <span className="text-[#4a5679]">·</span>
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
