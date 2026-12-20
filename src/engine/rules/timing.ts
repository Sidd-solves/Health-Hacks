/**
 * Timing rules (PURE). Turns a documented Timing into a window, a DueState and
 * a plain-words derivation. Never invents a date: missing anchors, missing
 * timing and unmet conditions all produce `needs_clarification`.
 *
 * All calendar math is done on UTC calendar dates. Adding months clamps to the
 * end of the month (Jan 31 + 1 month = Feb 28/29), which is how clinicians read
 * "in 1 month".
 */
import type { DueState, Duration, Timing } from "@/shared/types";
import { CONFIG } from "../config";

export interface TimingEvaluation {
  windowStart?: string; // YYYY-MM-DD
  windowEnd?: string; // YYYY-MM-DD
  /** Last day before the task counts as overdue (windowEnd, or windowEnd + grace for single dates). */
  overdueAfter?: string;
  dueState: DueState;
  /** Plain words: how the window was derived from the source wording. */
  derivation: string;
  /** Why the state is what it is, relative to "now". */
  why: string;
  /** Set when a human must supply something before a date can exist. */
  clarification?: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03-09" or a timestamp -> "2026-03-09" (UTC calendar date). */
export function toDate(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) throw new Error(`Invalid date: ${iso}`);
    return iso;
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new Error(`Invalid date: ${iso}`);
  return new Date(t).toISOString().slice(0, 10);
}

export function formatDate(iso: string): string {
  const d = toDate(iso);
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

function daysInMonth(y: number, m0: number): number {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
}

/** Calendar-aware addition on a UTC date. */
export function addDuration(isoDate: string, d: Duration): string {
  const [y, m, day] = toDate(isoDate).split("-").map(Number);
  const m0 = m - 1;
  if (d.unit === "days" || d.unit === "weeks") {
    const days = d.unit === "days" ? d.value : d.value * 7;
    const t = Date.UTC(y, m0, day) + Math.round(days * 86_400_000);
    return new Date(t).toISOString().slice(0, 10);
  }
  const months = d.unit === "months" ? d.value : d.value * 12;
  const whole = Math.trunc(months);
  const frac = months - whole;
  const totalM = m0 + whole;
  const ny = y + Math.floor(totalM / 12);
  const nm0 = ((totalM % 12) + 12) % 12;
  const nd = Math.min(day, daysInMonth(ny, nm0));
  let out = new Date(Date.UTC(ny, nm0, nd)).toISOString().slice(0, 10);
  // Fractional months ("1.5 months") -> add the remainder as days (30.44 d/month).
  if (frac > 0) out = addDuration(out, { value: Math.round(frac * 30.44), unit: "days" });
  return out;
}

export function describeDuration(d: Duration): string {
  const unit = d.value === 1 ? d.unit.replace(/s$/, "") : d.unit;
  return `${d.value} ${unit}`;
}

function describeSpan(min: Duration, max?: Duration): string {
  if (max && min.value === 0) return `within ${describeDuration(max)}`;
  if (!max || (max.value === min.value && max.unit === min.unit)) return describeDuration(min);
  if (max.unit === min.unit) return `${min.value}–${max.value} ${max.unit}`;
  return `${describeDuration(min)} to ${describeDuration(max)}`;
}

/** Compare UTC calendar dates. */
const cmp = (a: string, b: string) => toDate(a).localeCompare(toDate(b));

/**
 * A single target date ("in 3 months", "on Jul 6") is read as "around then":
 * it is due from that date and only flagged overdue after an administrative
 * grace period (CONFIG.singleDateGraceDays). The grace is a documented
 * CareThread reminder policy, never presented as clinical urgency.
 */
function stateFor(now: string, start: string, end: string): { dueState: DueState; why: string; overdueAfter: string } {
  const point = start === end;
  const overdueAfter = point ? addDuration(end, { value: CONFIG.singleDateGraceDays, unit: "days" }) : end;
  if (cmp(now, start) < 0) return { dueState: "upcoming", why: `Window opens ${formatDate(start)}.`, overdueAfter };
  if (cmp(now, overdueAfter) <= 0)
    return {
      dueState: "due",
      why: point
        ? `Target date ${formatDate(end)}; CareThread reminder policy flags it overdue after ${formatDate(overdueAfter)} (${CONFIG.singleDateGraceDays}-day grace, administrative only).`
        : `Inside the window (${formatDate(start)} to ${formatDate(end)}).`,
      overdueAfter,
    };
  return {
    dueState: "overdue",
    why: point
      ? `Target date ${formatDate(end)} passed; reminder grace ended ${formatDate(overdueAfter)}.`
      : `Window ended ${formatDate(end)}.`,
    overdueAfter,
  };
}

export interface EvaluateOptions {
  /** For `conditional` timing: the date the condition was documented as met, if any. */
  conditionMetAt?: string;
  /** For `conditional` timing: what follows once the condition is met (if documented). */
  thenTiming?: Timing;
}

const CAP: Record<Duration["unit"], number> = { days: 3650, weeks: 520, months: 120, years: 10 };
const implausible = (d?: Duration) => Boolean(d) && (!(d!.value > 0) || d!.value > CAP[d!.unit]);

/** Never throws: impossible timing becomes needs_clarification instead of crashing a case view. */
export function evaluateTiming(timing: Timing, now: string, opts: EvaluateOptions = {}): TimingEvaluation {
  try {
    // A deadline ("within 4 weeks") is stored as 0 to 4 weeks: a zero lower bound is fine only with an upper bound.
    if (timing.kind === "interval" && ((timing.min.value === 0 && timing.max ? false : implausible(timing.min)) || implausible(timing.max))) {
      return {
        dueState: "needs_clarification",
        derivation: "The documented interval is not a plausible duration.",
        why: "Timing needs clarification.",
        clarification: "The recommended interval looks wrong. When should this happen?",
      };
    }
    return evaluateTimingUnsafe(timing, now, opts);
  } catch {
    return { dueState: "needs_clarification", derivation: "The documented timing could not be read as a date.", why: "Timing needs clarification.", clarification: "When should this happen?" };
  }
}

function evaluateTimingUnsafe(timing: Timing, now: string, opts: EvaluateOptions): TimingEvaluation {
  switch (timing.kind) {
    case "date": {
      const d = toDate(timing.date);
      return { windowStart: d, windowEnd: d, derivation: timing.derivation || `Documented date ${formatDate(d)}.`, ...stateFor(now, d, d) };
    }
    case "range": {
      const from = toDate(timing.from);
      const to = toDate(timing.to);
      const [s, e] = cmp(from, to) <= 0 ? [from, to] : [to, from];
      return {
        windowStart: s,
        windowEnd: e,
        derivation: timing.derivation || `Documented range ${formatDate(s)} to ${formatDate(e)}.`,
        ...stateFor(now, s, e),
      };
    }
    case "interval": {
      const span = describeSpan(timing.min, timing.max);
      const after = timing.anchorDescription ? ` after ${timing.anchorDescription}` : " after the starting event";
      if (!timing.anchor) {
        return {
          dueState: "needs_clarification",
          derivation: `${span}${after}, but the starting date is not documented.`,
          why: "Starting date unclear, so no due date can be computed.",
          clarification: `What date should "${span}${after}" be counted from?`,
        };
      }
      const start = addDuration(timing.anchor, timing.min);
      const end = addDuration(timing.anchor, timing.max ?? timing.min);
      const on = ` on ${formatDate(timing.anchor)}`;
      const derivation =
        start === end
          ? `${span}${after}${on} = ${formatDate(start)}.`
          : `${span}${after}${on} = ${formatDate(start)} to ${formatDate(end)}.`;
      return { windowStart: start, windowEnd: end, derivation, ...stateFor(now, start, end) };
    }
    case "conditional": {
      if (opts.conditionMetAt && opts.thenTiming && opts.thenTiming.kind !== "conditional") {
        const inner = evaluateTiming(opts.thenTiming, now);
        return { ...inner, derivation: `After "${timing.condition}" (met ${formatDate(opts.conditionMetAt)}): ${inner.derivation}` };
      }
      return {
        dueState: "needs_clarification",
        derivation: `Depends on a condition: "${timing.condition}".`,
        why: opts.conditionMetAt ? "Condition met, but the follow-on timing is not documented." : "Waiting for the documented condition.",
        clarification: `Has this condition occurred: "${timing.condition}"? If so, when?`,
      };
    }
    case "unspecified":
      return {
        dueState: "needs_clarification",
        derivation: "The report does not state when this should happen.",
        why: "No timing documented. A clinician needs to set it; CareThread will not invent a deadline.",
        clarification: "The recommendation has no documented timing. When should it happen?",
      };
  }
}

/** Is `now` within `days` before the window start (worklist "due soon")? */
export function isDueSoon(ev: TimingEvaluation, now: string, days: number): boolean {
  if (ev.dueState !== "upcoming" || !ev.windowStart) return false;
  const diff = (Date.parse(ev.windowStart) - Date.parse(toDate(now))) / 86_400_000;
  return diff <= days;
}
