/**
 * Demo-aware clock. NOTHING in the engine reads Date.now() directly: "now" is
 * the simulated demo clock when one is set, otherwise real time. Pure layers
 * (projector, rules) never read the clock; callers pass `now` in.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { getStore } from "./db";

/** "Now" for one piece of work only (a record imported from a packet is read as of its own date). */
const scoped = new AsyncLocalStorage<string>();
export function withClock<T>(iso: string, fn: () => Promise<T>): Promise<T> {
  return scoped.run(iso, fn);
}

export async function now(): Promise<string> {
  const at = scoped.getStore();
  if (at) return at;
  const demo = await getStore().getDemoState();
  return demo.clock ?? new Date().toISOString();
}

/** True when the simulated demo clock is active (UI labels it as a simulation). */
export async function isSimulated(): Promise<boolean> {
  return (await getStore().getDemoState()).clock !== null;
}

/**
 * A monotonic tick for ordering events written within one simulated instant:
 * the demo clock is frozen, so events would share a timestamp. Ordering is then
 * by seq (store), which is exactly what the brief requires, so this just
 * returns `now()`. Kept as a separate seam for clarity.
 */
export const recordTime = now;

export const DAY_MS = 86_400_000;

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

export function daysBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS;
}
