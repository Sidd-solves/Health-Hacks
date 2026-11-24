/**
 * Store selection. Supabase when its URL + service-role key are configured,
 * otherwise a local JSON-file store (dev) or pure memory (tests,
 * CARETHREAD_STORE=memory). One singleton per process (survives Next HMR).
 */
import path from "node:path";
import { MemoryStore } from "./memory";
import { SupabaseStore } from "./supabase";
import type { Store } from "./store";

const g = globalThis as unknown as { __carethreadStore?: Store };

export function createStoreFromEnv(): Store {
  const mode = process.env.CARETHREAD_STORE;
  if (mode === "memory") return new MemoryStore();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (mode !== "file" && url && key) return new SupabaseStore(url, key);
  return new MemoryStore(process.env.CARETHREAD_DATA_FILE || path.join(process.cwd(), ".data", "carethread.json"));
}

export function getStore(): Store {
  if (!g.__carethreadStore) g.__carethreadStore = createStoreFromEnv();
  return g.__carethreadStore;
}

/** Tests: swap in a fresh store. */
export function setStore(store: Store): void {
  g.__carethreadStore = store;
}

export type { Store } from "./store";
