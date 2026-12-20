"use client";
import { useEffect, useRef, useState } from "react";

/**
 * "Not a tracker": the thread does the work. Scroll drives one precise sequence:
 * 1 READS  — a single thread weaves through six scattered records, lighting each as it passes.
 * 2 FINDS  — it snags where care slipped: a buried sentence, a spoken MRI.
 * 3 ACTS   — it branches to the people who can fix it; messages travel along each strand.
 * 4 PROVES — a new report arrives; the thread ties a closed loop around it. Verified.
 * Every value is computed from scroll progress each frame (no timers), so it scrubs both ways.
 */

const DOCS = [
  { x: 10, y: 40, label: "VISIT NOTE", c: "#a08cff" },
  { x: 230, y: 250, label: "CT REPORT", c: "#ffb547", snag: "“Follow-up CT in 6–12 months”" },
  { x: 20, y: 440, label: "LAB", c: "#4cc9ff" },
  { x: 340, y: 30, label: "REFERRAL", c: "#2de2c3" },
  { x: 420, y: 450, label: "PORTAL MSG", c: "#ff8a3d", snag: "“I have no way to get there”" },
  { x: 560, y: 230, label: "VISIT AUDIO", c: "#ff7ad9", snag: "“We'll get an MRI” · never ordered" },
];
const W = 172;
const H = 98;
const center = (d: (typeof DOCS)[number]) => [d.x + W / 2, d.y + H / 2] as const;

// one smooth thread through every record, in reading order
const MAIN = (() => {
  const pts = DOCS.map(center);
  let d = `M ${pts[0][0] - 90} ${pts[0][1] - 30} Q ${pts[0][0] - 40} ${pts[0][1] - 40} ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    d += ` C ${x0 + (x1 - x0) * 0.5} ${y0 + (i % 2 ? 80 : -80)}, ${x1 - (x1 - x0) * 0.5} ${y1 + (i % 2 ? -80 : 80)}, ${x1} ${y1}`;
  }
  return d;
})();
const END = center(DOCS[DOCS.length - 1]);
const PEOPLE = [
  { x: 930, y: 90, who: "Clinician", msg: "Approves the plan", c: "#4cc9ff" },
  { x: 950, y: 290, who: "Coordinator", msg: "Books the ride", c: "#a08cff" },
  { x: 930, y: 490, who: "Patient", msg: "Reads it in Spanish", c: "#3be48b" },
];
// branches leave from the record's right edge, so they never cross its own label
const OUT = [DOCS[DOCS.length - 1].x + W, END[1]] as const;
const BRANCH = PEOPLE.map((p) => `M ${OUT[0]} ${OUT[1]} C ${OUT[0] + 90} ${OUT[1]}, ${p.x - 150} ${p.y}, ${p.x - 34} ${p.y}`);
const PROOF = { x: 690, y: 520 };
// the closing loop: from the patient strand, around the new report, and back on itself
const LOOP = `M ${PROOF.x + 75} ${PROOF.y - 34} C ${PROOF.x + 200} ${PROOF.y - 34}, ${PROOF.x + 200} ${PROOF.y + 110}, ${PROOF.x + 75} ${PROOF.y + 110} C ${PROOF.x - 50} ${PROOF.y + 110}, ${PROOF.x - 50} ${PROOF.y - 34}, ${PROOF.x + 75} ${PROOF.y - 34}`;

const STAGES = [
  { k: "READS", c: "#4cc9ff", title: "It reads the whole case.", items: ["Notes, reports, referrals, portal messages", "Even the conversation in the exam room", "One thread through all of it, so nothing sits alone"] },
  { k: "FINDS", c: "#ffb547", title: "It finds where care slipped.", items: ["The follow-up buried in paragraph three", "The MRI promised out loud, never ordered", "The “no ride” nobody read", "Across one patient, or a thousand"] },
  { k: "ACTS", c: "#a08cff", title: "It does the next step with the team.", items: ["Drafts the patient's explanation, in their language", "Calls them and hears what's in the way", "Hands the coordinator the fix, the clinician the decision", "Gives each person their five things for today"] },
  { k: "PROVES", c: "#3be48b", title: "It closes the loop, with proof.", items: ["Only a new record that shows it happened can close it", "A clinician signs off", "Amend the report and it reopens itself"] },
];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function Weave() {
  const sec = useRef<HTMLElement>(null);
  const main = useRef<SVGPathElement>(null);
  const branches = useRef<(SVGPathElement | null)[]>([]);
  const loop = useRef<SVGPathElement>(null);
  const docs = useRef<(SVGGElement | null)[]>([]);
  const snags = useRef<(SVGGElement | null)[]>([]);
  const people = useRef<(SVGGElement | null)[]>([]);
  const pulses = useRef<(SVGCircleElement | null)[]>([]);
  const proof = useRef<SVGGElement>(null);
  const seal = useRef<SVGGElement>(null);
  const bead = useRef<SVGCircleElement>(null);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    let raf = 0;
    let last = -1;
    let sp = 0; // smoothed progress: weighted, never jittery
    const t0 = performance.now();
    const tick = () => {
      const el = sec.current;
      if (el && main.current) {
        const r = el.getBoundingClientRect();
        const target = clamp(-r.top / Math.max(1, r.height - window.innerHeight));
        sp += (target - sp) * 0.14;
        const p = sp;
        const now = (performance.now() - t0) / 1000;

        // 1 · READS: the thread draws through the records, lighting each as it arrives
        const read = ease(seg(p, 0.02, 0.26));
        main.current.style.strokeDashoffset = String(1 - read);
        const len = main.current.getTotalLength();
        const tip = main.current.getPointAtLength(len * read);
        if (bead.current) {
          bead.current.setAttribute("cx", tip.x.toFixed(1));
          bead.current.setAttribute("cy", tip.y.toFixed(1));
          bead.current.style.opacity = read > 0.001 && read < 0.999 ? "1" : "0";
        }
        docs.current.forEach((g, i) => {
          if (!g) return;
          const lit = read >= i / (DOCS.length - 1) - 0.02;
          g.style.opacity = lit ? "1" : "0.28";
          g.style.transform = lit ? "translateY(0)" : "translateY(6px)";
        });

        // 2 · FINDS: snags appear on the three records where care slipped
        const find = seg(p, 0.28, 0.48);
        snags.current.forEach((g, i) => {
          if (!g) return;
          const v = ease(seg(find, i * 0.25, i * 0.25 + 0.4));
          g.style.opacity = String(v);
          g.style.transform = `scale(${0.85 + v * 0.15})`;
        });

        // 3 · ACTS: the thread branches to people; messages travel the strands
        const act = seg(p, 0.5, 0.72);
        branches.current.forEach((b, i) => {
          if (!b) return;
          const v = ease(seg(act, i * 0.18, i * 0.18 + 0.55));
          b.style.strokeDashoffset = String(1 - v);
          const pe = people.current[i];
          if (pe) {
            pe.style.opacity = String(seg(v, 0.7, 1));
            pe.style.transform = `translateX(${(1 - seg(v, 0.7, 1)) * 14}px)`;
          }
          const dot = pulses.current[i];
          if (dot) {
            const L = b.getTotalLength();
            const t = (now * 0.45 + i * 0.33) % 1;
            const pt = b.getPointAtLength(L * t);
            dot.setAttribute("cx", pt.x.toFixed(1));
            dot.setAttribute("cy", pt.y.toFixed(1));
            dot.style.opacity = v > 0.98 && p < 0.97 ? String(Math.sin(t * Math.PI)) : "0";
          }
        });

        // 4 · PROVES: a new report arrives, the loop ties round it, the seal stamps
        const pr = seg(p, 0.74, 0.95);
        if (proof.current) {
          const v = ease(seg(pr, 0, 0.35));
          proof.current.style.opacity = String(v);
          proof.current.style.transform = `translateY(${(1 - v) * -40}px)`;
        }
        if (loop.current) loop.current.style.strokeDashoffset = String(1 - ease(seg(pr, 0.25, 0.8)));
        if (seal.current) {
          const v = seg(pr, 0.8, 1);
          seal.current.style.opacity = String(v);
          seal.current.style.transform = `rotate(-8deg) scale(${1.6 - 0.6 * ease(v)})`;
        }

        const s = p < 0.27 ? 0 : p < 0.49 ? 1 : p < 0.73 ? 2 : 3;
        if (s !== last) {
          last = s;
          setStage(s);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const st = STAGES[stage];
  return (
    <section ref={sec} className="relative" style={{ height: "420vh", background: "linear-gradient(to bottom, transparent, rgba(5,8,18,0.96) 5%, rgba(5,8,18,0.96) 95%, transparent)" }}>
      <div className="sticky top-0 flex min-h-[100svh] items-center px-5 sm:px-12">
        <div className="mx-auto grid w-full max-w-[1320px] items-center gap-8 lg:grid-cols-[minmax(0,0.62fr)_minmax(0,1.38fr)] lg:pr-16">
          <div>
            <div className="font-mono text-[10.5px] tracking-[0.16em] text-[#4cc9ff]">WHAT IT ACTUALLY DOES</div>
            <h2 className="mt-4 text-[clamp(34px,4.4vw,62px)] leading-[0.98] font-semibold tracking-[-0.04em] text-[#eef2ff]">
              Not a tracker. <span className="text-[#7c87b3]">A teammate.</span>
            </h2>
            <p className="mt-4 max-w-[440px] text-[15.5px] leading-relaxed text-[#9aa6c8]">A tracker waits for someone to type in a task. CareThread pulls one thread through everything, and follows it to the end.</p>
            <div className="mt-7 flex gap-1.5" aria-hidden>
              {STAGES.map((s, i) => (
                <span key={s.k} className="h-1 flex-1 rounded-full transition-all duration-500" style={{ background: i <= stage ? s.c : "rgba(160,180,255,.14)", boxShadow: i === stage ? `0 0 14px ${s.c}` : "none" }} />
              ))}
            </div>
            <div key={stage} className="mt-6 min-h-[220px]" aria-live="polite">
              <div className="gear-in font-mono text-[11px] tracking-[0.16em]" style={{ color: st.c }}>
                0{stage + 1} · {st.k}
              </div>
              <div className="gear-in mt-2 text-[clamp(22px,2.4vw,32px)] leading-tight font-semibold tracking-tight text-[#eef2ff]" style={{ animationDelay: "60ms" }}>
                {st.title}
              </div>
              <ul className="mt-4 flex flex-col gap-2.5">
                {st.items.map((it, i) => (
                  <li key={it} className="gear-in flex gap-3 text-[15px] leading-snug text-[#c7d0ea]" style={{ animationDelay: `${120 + i * 70}ms` }}>
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: st.c }} />
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <svg viewBox="-10 0 1030 680" className="w-full" role="img" aria-label="One thread reads six records, snags where care slipped, branches to the care team, and closes a loop around the proof">
            <defs>
              <linearGradient id="wv-main" x1="0" x2="1">
                <stop offset="0" stopColor="#4cc9ff" />
                <stop offset=".5" stopColor="#a08cff" />
                <stop offset="1" stopColor="#ffb547" />
              </linearGradient>
              <filter id="wv-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="4" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* faint guide so the path is legible before it draws */}
            <path d={MAIN} fill="none" stroke="rgba(160,180,255,.08)" strokeWidth="2" strokeDasharray="2 9" strokeLinecap="round" />

            {/* records */}
            {DOCS.map((d, i) => (
              <g key={d.label} ref={(el) => void (docs.current[i] = el)} style={{ transition: "opacity .45s, transform .45s", opacity: 0.28, transformBox: "fill-box" }}>
                <rect x={d.x} y={d.y} width={W} height={H} rx="12" fill="#0d1530" stroke={d.c} strokeOpacity=".55" />
                <text x={d.x + 16} y={d.y + 28} fontSize="15" fontFamily="var(--font-geist-mono)" letterSpacing="1.6" fill={d.c}>
                  {d.label}
                </text>
                {[0, 1, 2].map((k) => (
                  <rect key={k} x={d.x + 16} y={d.y + 46 + k * 15} width={W - 32 - k * 24} height="6" rx="3" fill="rgba(160,180,255,.16)" />
                ))}
              </g>
            ))}

            {/* the thread */}
            <path ref={main} d={MAIN} fill="none" stroke="url(#wv-main)" strokeWidth="3.2" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" filter="url(#wv-glow)" />
            <circle ref={bead} r="6" fill="#eef2ff" filter="url(#wv-glow)" style={{ opacity: 0 }} />

            {/* snags: where care slipped */}
            {DOCS.filter((d) => d.snag).map((d, i) => (
              <g key={d.label} ref={(el) => void (snags.current[i] = el)} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }}>
                <circle cx={d.x + W - 6} cy={d.y + 6} r="13" fill="#ff5c7a" />
                <text x={d.x + W - 6} y={d.y + 11} textAnchor="middle" fontSize="15" fontWeight="800" fill="#060914">
                  !
                </text>
                <circle cx={d.x + W - 6} cy={d.y + 6} r="13" fill="none" stroke="#ff5c7a" className="thread-ping" />
                <rect x={d.x - 8} y={d.y + H + 10} width={W + 96} height="34" rx="9" fill="#1a1020" stroke="#ff5c7a" strokeOpacity=".55" />
                <text x={d.x + 6} y={d.y + H + 32} fontSize="14.5" fill="#ffd1da">
                  {d.snag}
                </text>
              </g>
            ))}

            {/* branches to people */}
            {PEOPLE.map((p, i) => (
              <g key={p.who}>
                <path ref={(el) => void (branches.current[i] = el)} d={BRANCH[i]} fill="none" stroke={p.c} strokeWidth="2.6" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" filter="url(#wv-glow)" />
                <circle ref={(el) => void (pulses.current[i] = el)} r="5" fill="#fff" filter="url(#wv-glow)" style={{ opacity: 0 }} />
                <g ref={(el) => void (people.current[i] = el)} style={{ opacity: 0 }}>
                  <circle cx={p.x} cy={p.y} r="32" fill="#0d1530" stroke={p.c} strokeWidth="2" />
                  <circle cx={p.x} cy={p.y - 8} r="9" fill={p.c} />
                  <path d={`M ${p.x - 15} ${p.y + 17} Q ${p.x} ${p.y + 1} ${p.x + 15} ${p.y + 17}`} fill={p.c} />
                  <text x={p.x} y={p.y + 54} textAnchor="middle" fontSize="17" fontWeight="600" fill="#eef2ff">
                    {p.who}
                  </text>
                  <text x={p.x} y={p.y + 74} textAnchor="middle" fontSize="14" fill="#9aa6c8">
                    {p.msg}
                  </text>
                </g>
              </g>
            ))}

            {/* proof: the new report, tied into a closed loop */}
            <g ref={proof} style={{ opacity: 0 }}>
              <rect x={PROOF.x} y={PROOF.y} width={W} height={H - 10} rx="12" fill="#0b2018" stroke="#3be48b" />
              <text x={PROOF.x + 14} y={PROOF.y + 24} fontSize="12" fontFamily="var(--font-geist-mono)" letterSpacing="1.4" fill="#3be48b">
                CT · OCT 20
              </text>
              <text x={PROOF.x + 14} y={PROOF.y + 46} fontSize="12" fill="#c7d0ea">
                Nodule unchanged.
              </text>
              <text x={PROOF.x + 14} y={PROOF.y + 62} fontSize="11" fill="#7c87b3">
                Same test · same site
              </text>
            </g>
            <path ref={loop} d={LOOP} fill="none" stroke="#3be48b" strokeWidth="3" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" filter="url(#wv-glow)" />
            <g ref={seal} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }}>
              <rect x={PROOF.x + 40} y={PROOF.y + 86} width="120" height="30" rx="6" fill="#060914" stroke="#3be48b" strokeWidth="2" />
              <text x={PROOF.x + 100} y={PROOF.y + 106} textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="1.5" fill="#3be48b">
                ✓ VERIFIED
              </text>
            </g>
          </svg>
        </div>
      </div>
    </section>
  );
}
