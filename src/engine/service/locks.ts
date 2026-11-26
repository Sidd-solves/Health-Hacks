/**
 * Per-patient write lock (re-entrant within one async call chain). Serializes
 * commands and pipeline runs for the same patient inside a server instance, so
 * concurrent double-clicks cannot both pass a state check and both write.
 * Across instances, idempotency keys and state checks remain the guard.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const held = new AsyncLocalStorage<Set<string>>();
const tails = new Map<string, Promise<unknown>>();

export async function withPatientLock<T>(patientId: string, fn: () => Promise<T>): Promise<T> {
  const mine = held.getStore();
  if (mine?.has(patientId)) return fn(); // re-entrant
  const prev = tails.get(patientId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const tail = prev.then(() => gate);
  tails.set(patientId, tail);
  await prev.catch(() => undefined);
  try {
    const set = new Set(mine ?? []);
    set.add(patientId);
    return await held.run(set, fn);
  } finally {
    release();
    if (tails.get(patientId) === tail) tails.delete(patientId);
  }
}
