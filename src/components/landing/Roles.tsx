"use client";

import { animate, stagger } from "animejs";
import { AlertTriangle, ArrowRightLeft, Car, Check, ClipboardCheck, Minus, FileScan, HeartHandshake, MessageCircle, Phone, Shield, Stethoscope, Upload, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Reveal, SplitHeadline } from "./motion";

export const ROLES = [
  { id: "clin", label: "Clinician", icon: Stethoscope, c: "var(--violet)", line: "Read the result in context. Review, correct, override." },
  { id: "coord", label: "Coordinator", icon: ClipboardCheck, c: "var(--orange)", line: "Clear the practical blockers. Never sign off clinical calls." },
  { id: "sup", label: "Supervisor", icon: Shield, c: "var(--sky)", line: "Find stalled handoffs without opening every chart." },
  { id: "pat", label: "Patient", icon: HeartHandshake, c: "var(--emerald)", line: "Only approved next steps, in plain words. Calm by design." },
];

export function Clinician() {
  return (
    <div className="space-y-1.5">
      <div className="label">Results inbox</div>
      {[
        { t: "CT chest · Rosa D.", s: "1 incidental finding · follow-up recommended", c: "var(--amber)", tag: "Needs review" },
        { t: "CBC · Rosa D.", s: "Answers: evaluate for pneumonia", c: "var(--teal)", tag: "In context" },
        { t: "Echo · Ana M.", s: "Related result still missing: BNP", c: "var(--sky)", tag: "Waiting" },
      ].map((r) => (
        <div key={r.t} className="row flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-2">
          <FileScan size={14} style={{ color: r.c }} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium">{r.t}</div>
            <div className="truncate text-[10.5px] text-ink-3">{r.s}</div>
          </div>
          <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase" style={{ color: r.c, background: `color-mix(in oklab, ${r.c} 14%, transparent)` }}>
            {r.tag}
          </span>
        </div>
      ))}
      <div className="row text-[10.5px] text-ink-3">Reading a report never closes its follow-up. Those are separate steps.</div>
    </div>
  );
}

export function Coordinator() {
  return (
    <div className="space-y-1.5">
      <div className="label">Blocked work</div>
      {[
        { icon: Car, t: "No ride to imaging", p: "Rosa D. · follow-up CT", c: "var(--orange)" },
        { icon: Phone, t: "Can't reach the clinic", p: "Luis R. · cardiology referral", c: "var(--orange)" },
        { icon: Upload, t: "Outside report not received", p: "Mei W. · MRI done elsewhere?", c: "var(--pink)" },
      ].map((r) => (
        <div key={r.t} className="row flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-2">
          <r.icon size={14} style={{ color: r.c }} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium">{r.t}</div>
            <div className="text-[10.5px] text-ink-3">{r.p}</div>
          </div>
          <button className="rounded-md bg-white/5 px-2 py-1 text-[10.5px] font-semibold text-ink-2">Resolve</button>
        </div>
      ))}
      <div className="row text-[10.5px] text-ink-3">Fixing the ride clears the barrier. The scan itself stays open until it happens.</div>
    </div>
  );
}

export function Supervisor() {
  const days = Array.from({ length: 35 }, (_, i) => [0, 2, 1, 3, 0, 4, 1, 2, 5, 1, 0, 3, 2, 6, 1, 0, 2, 4, 1, 3, 7, 2, 1, 0, 3, 5, 2, 1, 4, 2, 0, 1, 3, 2, 1][i]);
  return (
    <div>
      <div className="label">Unaccepted handoffs · last 5 weeks</div>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {days.map((v, i) => (
          <span key={i} className="row aspect-square rounded" style={{ background: v === 0 ? "rgba(160,180,255,.06)" : `color-mix(in oklab, var(--sky) ${Math.min(90, v * 14)}%, transparent)` }} />
        ))}
      </div>
      <div className="row mt-2 flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2">
        <ArrowRightLeft size={14} className="text-sky" />
        <div className="text-[12px]">
          <b>4 transfers</b> waiting over 3 days <span className="text-ink-3">· Radiology → PCP</span>
        </div>
      </div>
    </div>
  );
}

export function Patient() {
  return (
    <div className="rounded-xl bg-white/[0.04] p-3.5">
      <div className="row text-[11px] text-ink-3">Your next step</div>
      <div className="row mt-1 text-[16px] font-semibold">A follow-up chest scan</div>
      <div className="row mt-1 text-[12px] leading-relaxed text-ink-2">Your care team wants to recheck a small spot seen on your March scan. Best done between September and March.</div>
      <div className="row mt-3 flex flex-wrap gap-1.5">
        {[
          { icon: Car, t: "I need a ride" },
          { icon: MessageCircle, t: "Ask a question" },
          { icon: Upload, t: "I had it done elsewhere" },
        ].map((b) => (
          <button key={b.t} className="flex items-center gap-1.5 rounded-lg bg-emerald/10 px-2.5 py-1.5 text-[11.5px] font-medium text-emerald">
            <b.icon size={12} /> {b.t}
          </button>
        ))}
      </div>
      <div className="row mt-2 flex items-center gap-1.5 text-[10.5px] text-ink-3">
        <Users size={11} /> Caregiver access only with your permission
      </div>
    </div>
  );
}

const VIEWS = { clin: Clinician, coord: Coordinator, sup: Supervisor, pat: Patient };

/** Who can do what. The selected role's column lights up; the server enforces every cell. */
const ACTIONS: { t: string; allow: string[] }[] = [
  { t: "Verify clinical completion", allow: ["clin"] },
  { t: "Record a clinical decision", allow: ["clin"] },
  { t: "Approve a coordination action", allow: ["clin", "coord", "sup"] },
  { t: "Assign or transfer ownership", allow: ["coord", "sup"] },
  { t: "Record a barrier", allow: ["clin", "coord", "pat"] },
  { t: "See AI drafts and interpretations", allow: ["clin", "coord", "sup"] },
  { t: "Upload an outside document", allow: ["clin", "coord", "pat"] },
];

export function Matrix({ role }: { role: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    animate(ref.current.querySelectorAll(`[data-col="${role}"]`), { scale: [0.4, 1], opacity: [0.3, 1], delay: stagger(45), duration: 600, ease: "outBack(2.5)" });
  }, [role]);
  return (
    <Reveal className="mt-6">
      <div data-reveal="blur" ref={ref} className="glass overflow-x-auto rounded-2xl p-1">
        <table className="w-full min-w-[560px] text-[12px]">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left font-medium text-ink-3">Server-enforced permissions</th>
              {ROLES.map((x) => (
                <th key={x.id} className="w-[13%] px-2 py-2 text-center font-semibold transition-colors duration-500" style={{ color: role === x.id ? x.c : "var(--ink-3)" }}>
                  {x.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ACTIONS.map((a) => (
              <tr key={a.t} className="border-t border-white/5">
                <td className="px-3 py-1.5 text-ink-2">{a.t}</td>
                {ROLES.map((x) => {
                  const ok = a.allow.includes(x.id);
                  const on = role === x.id;
                  return (
                    <td key={x.id} className="px-2 py-1.5 text-center transition-colors duration-500" style={{ background: on ? `color-mix(in oklab, ${x.c} 9%, transparent)` : undefined }}>
                      <span data-col={x.id} className="inline-grid h-5 w-5 place-items-center rounded-md" style={{ background: ok ? `color-mix(in oklab, ${on ? x.c : "var(--ink-3)"} 18%, transparent)` : "transparent", color: ok ? (on ? x.c : "var(--ink-2)") : "var(--ink-3)", opacity: on || ok ? 1 : 0.35 }}>
                        {ok ? <Check size={12} strokeWidth={3} /> : <Minus size={12} />}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Reveal>
  );
}

export default function Roles() {
  const [role, setRole] = useState("clin");
  const tabs = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const r = ROLES.find((x) => x.id === role)!;

  useEffect(() => {
    const el = tabs.current?.querySelector<HTMLElement>(`[data-r="${role}"]`);
    if (el && ind.current) {
      ind.current.style.setProperty("--c", r.c);
      animate(ind.current, { translateX: el.offsetLeft, width: el.offsetWidth, duration: 700, ease: "outElastic(1,.75)" });
    }
    if (view.current) {
      animate(view.current.querySelectorAll(".row"), { opacity: [0, 1], translateY: [12, 0], delay: stagger(60), duration: 600, ease: "outExpo" });
    }
  }, [role, r.c]);

  const View = VIEWS[role as keyof typeof VIEWS];

  return (
    <section id="roles" className="relative scroll-mt-20 px-4 py-20 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <div className="label flex items-center gap-2" style={{ color: "var(--violet)" }}>
          <span className="pulse-dot" style={{ ["--c" as string]: "var(--violet)", width: 6, height: 6 }} />
          Who it&apos;s for
        </div>
        <SplitHeadline className="mt-3 max-w-3xl text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[54px]">
          One case. Four people. Each sees exactly their part.
        </SplitHeadline>

        <Reveal className="mt-10 grid items-start gap-6 lg:grid-cols-[1fr_1.1fr]">
          <div data-reveal="left">
            <div ref={tabs} className="glass relative flex flex-wrap gap-1 rounded-2xl p-1">
              <span ref={ind} className="tint pointer-events-none absolute left-0 top-1 h-[calc(100%-8px)] rounded-xl" style={{ width: 0 }} />
              {ROLES.map((x) => (
                <button key={x.id} data-r={x.id} onClick={() => setRole(x.id)} className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-300 ${role === x.id ? "text-ink" : "text-ink-3 hover:text-ink-2"}`}>
                  <x.icon size={14} style={{ color: role === x.id ? x.c : undefined }} />
                  {x.label}
                </button>
              ))}
            </div>
            <p className="mt-5 text-[22px] font-semibold leading-snug tracking-tight">{r.line}</p>
            <div className="mt-4 flex items-start gap-2 rounded-xl bg-white/[0.03] p-3 text-[12.5px] text-ink-3">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber" />
              Same underlying case for everyone. Permissions are enforced by the server, so a patient never sees an unapproved draft and a coordinator can&apos;t verify clinical completion.
            </div>
          </div>
          <div data-reveal="right" ref={view} className="beam glass rounded-2xl p-4" style={{ ["--c" as string]: r.c }}>
            <View />
          </div>
        </Reveal>
        <Matrix role={role} />
      </div>
    </section>
  );
}
