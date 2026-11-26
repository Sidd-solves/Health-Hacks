"use client";
import { useEffect, useRef, useState } from "react";

/**
 * "Not a tracker": four meshing gears, driven by scroll. Each gear is one job CareThread does.
 * The gears are real gears: same module (tooth size), pitch radius = module × teeth / 2, centers
 * exactly one pitch-radius sum apart, and each gear turns at the inverse tooth ratio of its
 * neighbour, with the phase offset that keeps a tooth in a gap at the contact point.
 */

const M = 7; // module: every gear shares it, so the teeth fit
type G = { id: string; n: number; color: string; label: string; x: number; y: number; dir: number; ratio: number; phase: number };

const SPEC = [
  { id: "reads", n: 24, color: "#4cc9ff", label: "READS", angleFromPrev: 0 },
  { id: "finds", n: 15, color: "#ffb547", label: "FINDS", angleFromPrev: -35 },
  { id: "acts", n: 20, color: "#a08cff", label: "ACTS", angleFromPrev: 40 },
  { id: "proves", n: 12, color: "#3be48b", label: "PROVES", angleFromPrev: 110 },
];

function layout(): G[] {
  const out: G[] = [];
  SPEC.forEach((s, i) => {
    const r = (M * s.n) / 2;
    if (i === 0) {
      out.push({ ...s, x: 0, y: 0, dir: 1, ratio: 1, phase: 0 });
      return;
    }
    const p = out[i - 1];
    const pr = (M * p.n) / 2;
    const th = (s.angleFromPrev * Math.PI) / 180;
    const x = p.x + Math.cos(th) * (pr + r);
    const y = p.y + Math.sin(th) * (pr + r);
    const ratio = -p.ratio * (p.n / s.n);
    // phase so a tooth of the previous gear sits in a gap of this one at the contact angle
    const thDeg = s.angleFromPrev;
    const prevTooth = 360 / p.n;
    const prevAtContact = (((thDeg - p.phase) % prevTooth) + prevTooth) % prevTooth; // how far the nearest tooth is from contact
    const phase = thDeg + 180 - 180 / s.n - (prevAtContact * p.n) / s.n;
    out.push({ ...s, x, y, dir: -p.dir, ratio, phase });
  });
  return out;
}

function gearPath(n: number): string {
  const r = (M * n) / 2;
  const ra = r + M * 0.95;
  const rr = r - M * 1.15;
  const P = (Math.PI * 2) / n;
  const pt = (rad: number, a: number) => `${(rad * Math.cos(a)).toFixed(2)} ${(rad * Math.sin(a)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = i * P;
    d += `${i === 0 ? "M" : "L"} ${pt(rr, a - 0.3 * P)} L ${pt(r, a - 0.21 * P)} L ${pt(ra, a - 0.13 * P)} A ${ra} ${ra} 0 0 1 ${pt(ra, a + 0.13 * P)} L ${pt(r, a + 0.21 * P)} L ${pt(rr, a + 0.3 * P)} A ${rr} ${rr} 0 0 1 ${pt(rr, a + 0.7 * P)} `;
  }
  return d + "Z";
}

const GEARS = layout();

const JOBS: Record<string, { title: string; items: string[] }> = {
  reads: { title: "It reads every record.", items: ["Visit notes, imaging and lab reports, referrals, portal messages", "The conversation in the exam room, with consent", "Pulls out the one sentence that matters, and keeps a link to it"] },
  finds: { title: "It finds what slipped.", items: ["A follow-up buried in paragraph three of a report", "A test the doctor said out loud and never ordered", "A visit that only looks like the follow-up", "Every lost patient across a whole hospital, in seconds"] },
  acts: { title: "It moves the care forward.", items: ["Writes the patient a plain explanation, in their language", "Calls them, and hears “I don't have a ride”", "Sends that barrier to the coordinator who can fix it", "Gives each person their five things for today"] },
  proves: { title: "It proves it's done.", items: ["Closes only when a new record shows it happened", "Reopens itself if that report is amended", "A clinician signs off on every close", "Its own accuracy is measured, not claimed"] },
};

export function Gears() {
  const gears = GEARS;
  const sec = useRef<HTMLElement>(null);
  const refs = useRef<(SVGGElement | null)[]>([]);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    let raf = 0;
    let last = -1;
    let a = 0;
    const tick = () => {
      const el = sec.current;
      if (el) {
        const r = el.getBoundingClientRect();
        const span = Math.max(1, r.height - window.innerHeight);
        const p = Math.min(1, Math.max(0, -r.top / span));
        // ease the angle toward the scroll target, so it feels weighted, never jittery
        const target = p * 540;
        a += (target - a) * 0.12;
        gears.forEach((g, i) => {
          const el2 = refs.current[i];
          if (el2) el2.setAttribute("transform", `translate(${g.x.toFixed(2)} ${g.y.toFixed(2)}) rotate(${(g.phase + a * g.ratio).toFixed(3)})`);
        });
        const s = Math.min(3, Math.floor(p * 4.2));
        if (s !== last) {
          last = s;
          setStage(s);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gears]);

  const xs = gears.map((g) => g.x);
  const ys = gears.map((g) => g.y);
  const pad = M * 30;
  const vb = `${Math.min(...xs) - pad / 2.2} ${Math.min(...ys) - pad / 2.2} ${Math.max(...xs) - Math.min(...xs) + pad / 1.1} ${Math.max(...ys) - Math.min(...ys) + pad / 1.1}`;
  const job = JOBS[gears[stage].id];

  return (
    <section ref={sec} className="relative" style={{ height: "330vh", background: "linear-gradient(to bottom, transparent, rgba(5,8,18,0.95) 6%, rgba(5,8,18,0.95) 94%, transparent)" }}>
      <div className="sticky top-0 flex min-h-[100svh] items-center px-5 sm:px-12">
        <div className="mx-auto grid w-full max-w-[1240px] items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div>
            <div className="font-mono text-[10.5px] tracking-[0.16em] text-[#4cc9ff]">WHAT IT ACTUALLY DOES</div>
            <h2 className="mt-4 text-[clamp(34px,4.6vw,64px)] leading-[0.98] font-semibold tracking-[-0.04em] text-[#eef2ff]">
              Not a tracker. <span className="text-[#7c87b3]">A teammate.</span>
            </h2>
            <p className="mt-4 max-w-[520px] text-[16px] leading-relaxed text-[#9aa6c8]">A tracker waits for someone to type in a task. CareThread does four jobs on its own, and each one turns the next.</p>
            <div className="mt-8 flex gap-1.5" aria-hidden>
              {gears.map((g, i) => (
                <span key={g.id} className="h-1 flex-1 rounded-full transition-all duration-500" style={{ background: i <= stage ? g.color : "rgba(160,180,255,.14)", boxShadow: i === stage ? `0 0 14px ${g.color}` : "none" }} />
              ))}
            </div>
            <div key={stage} className="mt-6 min-h-[230px]" aria-live="polite">
              <div className="gear-in font-mono text-[11px] tracking-[0.16em]" style={{ color: gears[stage].color }}>
                0{stage + 1} · {gears[stage].label}
              </div>
              <div className="gear-in mt-2 text-[clamp(24px,2.6vw,34px)] leading-tight font-semibold tracking-tight text-[#eef2ff]" style={{ animationDelay: "60ms" }}>
                {job.title}
              </div>
              <ul className="mt-4 flex flex-col gap-2.5">
                {job.items.map((it, i) => (
                  <li key={it} className="gear-in flex gap-3 text-[15px] leading-snug text-[#c7d0ea]" style={{ animationDelay: `${120 + i * 70}ms` }}>
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: gears[stage].color }} />
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <svg viewBox={vb} className="mx-auto w-full max-w-[560px]" role="img" aria-label="Four meshing gears: reads, finds, acts, proves">
            <defs>
              {gears.map((g) => (
                <radialGradient key={g.id} id={`gg-${g.id}`} cx="35%" cy="30%" r="80%">
                  <stop offset="0%" stopColor={g.color} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={g.color} stopOpacity="0.06" />
                </radialGradient>
              ))}
            </defs>
            {gears.map((g, i) => {
              const on = i === stage;
              const lit = i <= stage;
              const r = (M * g.n) / 2;
              return (
                <g key={g.id} style={{ transition: "opacity .5s" }} opacity={lit ? 1 : 0.38}>
                  <g ref={(el) => void (refs.current[i] = el)} transform={`translate(${g.x} ${g.y})`}>
                    <path d={gearPath(g.n)} fill={`url(#gg-${g.id})`} stroke={g.color} strokeWidth={on ? 2.2 : 1.2} strokeLinejoin="round" style={{ filter: on ? `drop-shadow(0 0 10px ${g.color})` : "none", transition: "stroke-width .4s" }} />
                    <circle r={r * 0.52} fill="none" stroke={g.color} strokeOpacity={0.35} strokeWidth={1} />
                    {Array.from({ length: g.n > 16 ? 6 : 4 }, (_, k) => {
                      const ang = (k * 2 * Math.PI) / (g.n > 16 ? 6 : 4);
                      return <line key={k} x1={Math.cos(ang) * r * 0.16} y1={Math.sin(ang) * r * 0.16} x2={Math.cos(ang) * r * 0.5} y2={Math.sin(ang) * r * 0.5} stroke={g.color} strokeOpacity={0.35} strokeWidth={1.4} />;
                    })}
                    <circle r={r * 0.16} fill="#060914" stroke={g.color} strokeWidth={1.4} />
                    <circle r={2.4} fill={g.color} />
                  </g>
                  {/* the label stays upright: it sits outside the rotating group */}
                  <text x={g.x} y={g.y + 4} textAnchor="middle" className="font-mono" fontSize={M * 1.45} letterSpacing={1.5} fill={lit ? "#eef2ff" : "#5d6a90"} style={{ paintOrder: "stroke", stroke: "#060914", strokeWidth: 4 }}>
                    {g.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}
