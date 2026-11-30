"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";

interface Step {
  href: string;
  target: string;
  title: string;
  body: string;
}

/** Ten stops, about 7 seconds each: the whole product in a little over a minute. */
const STEPS: Step[] = [
  { href: "/app/today", target: "today", title: "Start the day with five things", body: "Each person gets their own top five: what to do first, why it's first, and the next step. Switch role (top right) and the five change." },
  { href: "/app", target: "kpis", title: "Every unfinished follow-up, in one place", body: "CareThread reads each patient's records and lists what is still open across everyone: overdue, blocked, or waiting on a decision." },
  { href: "/app/cases/pat_rosa_delgado", target: "followups", title: "A recommendation buried in a report", body: "Rosa's CT report recommended a follow-up scan. Nobody ordered it. A later visit was for her knee, and CareThread says so instead of closing it." },
  { href: "/app/cases/pat_rosa_delgado", target: "timemachine", title: "The time machine", body: "Drag through Rosa's case. CareThread flagged the follow-up the day the report arrived; a normal inbox just filed it." },
  { href: "/app/cases/pat_rosa_delgado", target: "rightpane", title: "Every line points to its source", body: "Click any quote and the exact passage opens here. Use Ask to question the case; answers come only from the record." },
  { href: "/app/scan", target: "scan", title: "Find everyone who slipped through", body: "Run a scan across hundreds of fictional patients. In seconds it lists the documented follow-ups nobody finished, ranked, each with the sentence that proves it." },
  { href: "/app/visit", target: "visit", title: "Promises said out loud", body: "Play a short visit. The doctor promised an MRI, the written note never ordered it, and CareThread flags the gap." },
  { href: "/app/patient-view", target: "portal", title: "What the patient sees", body: "Only clinician-approved wording, in their language. The patient can tap “I need a ride” and it lands on the staff worklist." },
  { href: "/app/loops", target: "loops", title: "Did the loop close?", body: "Every order, and whether its result came back and was reviewed. A spoken promise shows as Never ordered." },
  { href: "/app/quality", target: "impact", title: "Measured, not claimed", body: "Counted live across 25 fictional patients, with accuracy scored against hand-labeled answers." },
];
const SECONDS = 7;
const KEY = "ct-tour";

export function startTour() {
  try {
    sessionStorage.setItem(KEY, "0");
  } catch {}
  window.dispatchEvent(new Event("ct-tour"));
}

export function Tour() {
  const router = useRouter();
  const path = usePathname();
  const [i, setI] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (i !== null) card.current?.focus({ preventScroll: true });
  }, [i]);

  useEffect(() => {
    const read = () => {
      try {
        const v = sessionStorage.getItem(KEY);
        setI(v === null ? null : Number(v));
        setPlaying(true);
      } catch {}
    };
    const t = setTimeout(read, 0);
    window.addEventListener("ct-tour", read);
    return () => {
      clearTimeout(t);
      window.removeEventListener("ct-tour", read);
    };
  }, []);

  const go = useCallback(
    (n: number | null) => {
      try {
        if (n === null) sessionStorage.removeItem(KEY);
        else sessionStorage.setItem(KEY, String(n));
      } catch {}
      setI(n);
      setRect(null);
      if (n !== null && STEPS[n].href !== path) router.push(STEPS[n].href);
    },
    [path, router],
  );

  const step = i === null ? null : STEPS[i];
  // Navigate to the step's page and find its target once it renders.
  useEffect(() => {
    if (!step) return;
    if (step.href !== path) {
      router.push(step.href);
      return;
    }
    let tries = 0;
    const find = setInterval(() => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el || ++tries > 40) {
        clearInterval(find);
        if (el) {
          const r = el.getBoundingClientRect();
          const tall = r.height > window.innerHeight * 0.55;
          window.scrollTo({ top: Math.max(0, window.scrollY + r.top - (tall ? 64 : (window.innerHeight - r.height) / 2 - 60)), behavior: "smooth" });
          setTimeout(() => setRect(el.getBoundingClientRect()), 350);
        }
      }
    }, 150);
    const onScroll = () => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      clearInterval(find);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [step, path, router]);

  // Auto-advance (pausable). Stops at the last step.
  useEffect(() => {
    if (i === null || !playing || i >= STEPS.length - 1) return;
    const t = setTimeout(() => go(i + 1), SECONDS * 1000);
    return () => clearTimeout(t);
  }, [i, playing, go]);

  useEffect(() => {
    if (i === null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") go(null);
      if (e.key === "ArrowRight" && i < STEPS.length - 1) go(i + 1);
      if (e.key === "ArrowLeft" && i > 0) go(i - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [i, go]);

  if (i === null || !step) return null;
  const pad = 6;
  return (
    <>
      {rect && (
        <div
          aria-hidden
          className="tour-ring pointer-events-none fixed z-[60] rounded-xl"
          style={(() => {
            const top = Math.max(54, rect.top - pad);
            const bottom = Math.min(window.innerHeight - 6, rect.bottom + pad);
            const left = Math.max(4, rect.left - pad);
            return { top, left, width: Math.min(rect.width + pad * 2, window.innerWidth - left - 4), height: Math.max(0, bottom - top) };
          })()}
        />
      )}
      <div ref={card} tabIndex={-1} aria-live="polite" role="dialog" aria-label={`Tour step ${i + 1} of ${STEPS.length}`} className="fade-up fixed right-3 bottom-3 left-3 z-[61] rounded-xl border border-[var(--line)] bg-white p-4 shadow-2xl sm:left-auto sm:w-[380px] outline-none" key={i}>
        <div className="mb-2 flex items-center gap-2">
          <span className="text-[11px] font-semibold tracking-wide text-[var(--accent)] uppercase">
            Tour · {i + 1} of {STEPS.length}
          </span>
          <button className="btn btn-ghost ml-auto h-6 w-6 justify-center p-0" onClick={() => go(null)} aria-label="End the tour">
            <X size={13} />
          </button>
        </div>
        <div className="mb-1 text-[15px] font-semibold tracking-tight">{step.title}</div>
        <p className="mb-3 text-[13px] leading-relaxed text-ink-2">{step.body}</p>
        <div className="mb-3 flex gap-1">
          {STEPS.map((_, j) => (
            <button key={j} onClick={() => go(j)} aria-label={`Go to step ${j + 1}`} className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]">
              <span
                className={`block h-full bg-[var(--accent)] ${j === i && playing && i < STEPS.length - 1 ? "tour-fill" : ""}`}
                style={{ width: j < i ? "100%" : j === i && (!playing || i === STEPS.length - 1) ? "100%" : j === i ? undefined : "0%", animationDuration: `${SECONDS}s` }}
              />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn h-8" onClick={() => go(i - 1)} disabled={i === 0}>
            <ChevronLeft size={14} /> Back
          </button>
          {i < STEPS.length - 1 && (
            <button className="btn h-8 w-8 justify-center p-0" onClick={() => setPlaying(!playing)} aria-label={playing ? "Pause the tour" : "Resume the tour"}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
            </button>
          )}
          {i < STEPS.length - 1 ? (
            <button className="btn btn-primary ml-auto h-8" onClick={() => go(i + 1)}>
              Next <ChevronRight size={14} />
            </button>
          ) : (
            <button className="btn btn-primary ml-auto h-8" onClick={() => go(null)}>
              Finish
            </button>
          )}
        </div>
      </div>
    </>
  );
}
