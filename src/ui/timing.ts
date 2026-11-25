import type { Duration, Timing } from "@/shared/types";

function add(iso: string, d: Duration): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (d.unit === "days") dt.setUTCDate(dt.getUTCDate() + d.value);
  if (d.unit === "weeks") dt.setUTCDate(dt.getUTCDate() + d.value * 7);
  if (d.unit === "months") dt.setUTCMonth(dt.getUTCMonth() + d.value);
  if (d.unit === "years") dt.setUTCFullYear(dt.getUTCFullYear() + d.value);
  return dt.toISOString().slice(0, 10);
}

/** The documented window as dates (display only; the engine's due state is the source of truth). */
export function dueWindow(t: Timing): { start: string; end: string } | null {
  switch (t.kind) {
    case "date":
      return { start: t.date.slice(0, 10), end: t.date.slice(0, 10) };
    case "range":
      return { start: t.from.slice(0, 10), end: t.to.slice(0, 10) };
    case "interval":
      if (!t.anchor) return null;
      return { start: add(t.anchor, t.min), end: add(t.anchor, t.max ?? t.min) };
    default:
      return null;
  }
}

export function timingWords(t: Timing): string {
  switch (t.kind) {
    case "interval": {
      const u = (d: Duration) => `${d.value} ${d.value === 1 ? d.unit.replace(/s$/, "") : d.unit}`;
      return `${t.max ? `${t.min.value}–${u(t.max)}` : u(t.min)}${t.anchorDescription ? ` after ${t.anchorDescription}` : ""}`;
    }
    case "date":
      return "On a set date";
    case "range":
      return "Within a date range";
    case "conditional":
      return `If ${t.condition}`;
    default:
      return "Timing not documented";
  }
}
