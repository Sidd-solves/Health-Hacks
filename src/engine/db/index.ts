/**
 * Store selection. Supabase when its URL + service-role key are configured; on Vercel,
 * Upstash Redis when connected (one shared demo clinic); otherwise a local JSON-file store (dev) or pure memory (tests,
 * CARETHREAD_STORE=memory). One singleton per process (survives Next HMR).
 */
import fs from "node:fs";
import path from "node:path";
import { MemoryStore } from "./memory";
import { SupabaseStore } from "./supabase";
import { RedisStore, demoSeedFile, redisConfigFromEnv } from "./redis";
import type { Store } from "./store";

const g = globalThis as unknown as { __carethreadStore?: Store };

export function createStoreFromEnv(): Store {
  const mode = process.env.CARETHREAD_STORE;
  if (mode === "memory") return new MemoryStore();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (mode !== "file" && url && key) return new SupabaseStore(url, key);
  // Public demo on Vercel: one shared clinic in Redis when it is connected (every instance sees it).
  const redis = redisConfigFromEnv();
  if (mode !== "file" && redis && (process.env.VERCEL || mode === "redis")) return new RedisStore(redis.url, redis.token, demoSeedFile());
  if (process.env.VERCEL && !process.env.CARETHREAD_DATA_FILE) return new MemoryStore(seededTmpFile());
  return new MemoryStore(process.env.CARETHREAD_DATA_FILE || path.join(process.cwd(), ".data", "carethread.json"));
}

/**
 * Public demo on Vercel (no database): the deployment's files are read-only, so each server
 * instance works on a copy in /tmp, started from the committed demo seed (data/demo-seed.json,
 * built by `npm run db:reset` offline). A fresh instance starts from the clean demo again.
 */
function seededTmpFile(): string {
  const file = path.join("/tmp", "carethread-demo.json");
  const seed = path.join(process.cwd(), "data", "demo-seed.json");
  if (!fs.existsSync(file) && fs.existsSync(seed)) fs.copyFileSync(seed, file);
  return file;
}

export function getStore(): Store {
  if (!g.__carethreadStore) g.__carethreadStore = createStoreFromEnv();
  return g.__carethreadStore;
}

/**
 * Run one API request against the store. The shared Redis demo store saves the request's writes
 * once at the end; every other store just runs it.
 */
export function withStoreRequest<T>(fn: () => Promise<T>): Promise<T> {
  const store = getStore() as Store & { request?: <R>(f: () => Promise<R>) => Promise<R> };
  return store.request ? store.request(fn) : fn();
}

/** Tests: swap in a fresh store. */
export function setStore(store: Store): void {
  g.__carethreadStore = store;
}

export type { Store } from "./store";
