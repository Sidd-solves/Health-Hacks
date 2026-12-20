/**
 * Shared demo store for the public Vercel deploy: the whole demo clinic lives in one Upstash
 * Redis key, so every serverless instance sees the same patients (reset, batch import and
 * reads used to land on different instances, each with its own copy in /tmp).
 *
 * Each call works on an in-process MemoryStore. Reads pull the newest snapshot if another
 * instance saved since. Writes inside an API request are logged and saved once when the request
 * ends (one reset makes ~1,500 small writes), with a checkpoint every 1.5 s so long jobs show
 * progress; outside a request each write saves at once. A save
 * only lands if nobody else saved in between (checked inside Redis); otherwise the store re-reads
 * and replays its logged writes on top. Snapshots are gzipped. Demo data only: fictional patients.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { gunzipSync, gzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { MemoryStore } from "./memory";
import type { Store } from "./store";

const KEY = "carethread:demo:state";
const VER = "carethread:demo:ver";
/** Reads trust the last version check for this long; writes always re-check. */
const FRESH_MS = 200;

const WRITES = new Set([
  "upsertPatient", "insertDocument", "updateDocument", "appendEvents", "insertRun", "updateRun",
  "putCache", "setDemoState", "resetCaseData",
]);

// Saves the snapshot only if the version is still the one this instance read.
const SAVE = `if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return -1 end
redis.call('SET', KEYS[1], ARGV[2]) return redis.call('INCR', KEYS[2])`;

/** Open while an API handler runs: writes wait for the single save at the end of the request. */
const requestScope = new AsyncLocalStorage<{ open: boolean }>();
/** A long request (a reset, building 20 cases) still saves this often, so other servers see progress. */
const CHECKPOINT_MS = 1500;

export class RedisStore implements Store {
  readonly kind = "redis" as const;
  private mem = new MemoryStore();
  private ver = "";
  private checkedAt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** Writes applied in memory but not yet saved to Redis, replayable on a newer snapshot. */
  private pending: { method: string; args: unknown[] }[] = [];
  private savedAt = 0;

  constructor(private readonly url: string, private readonly token: string, private readonly seedFile?: string) {
    return new Proxy(this, {
      get: (t, prop, recv) => {
        const own = Reflect.get(t, prop, recv);
        if (typeof prop !== "string" || prop === "kind") return own;
        if (own !== undefined) return typeof own === "function" ? own.bind(t) : own;
        const fn = (t.mem as unknown as Record<string, unknown>)[prop];
        if (typeof fn !== "function") return fn;
        return (...args: unknown[]) => t.run(prop, args);
      },
    });
  }

  private async cmd<T>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args.map(String)),
      cache: "no-store",
    });
    const body = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || body.error) throw new Error(`Redis: ${body.error ?? res.status}`);
    return body.result as T;
  }

  /** Pull the newest snapshot if another instance saved since we last looked. */
  private async pull(force: boolean) {
    if (!force && this.ver && Date.now() - this.checkedAt < FRESH_MS) return;
    const ver = (await this.cmd<string | null>("GET", VER)) ?? "0";
    this.checkedAt = Date.now();
    if (ver === this.ver) return;
    if (ver === "0") {
      // First use ever: start from the committed demo seed, like the old /tmp copy did.
      const seed = this.seedFile && fs.existsSync(this.seedFile) ? fs.readFileSync(this.seedFile, "utf8") : null;
      this.mem.importState(seed);
    } else {
      const packed = await this.cmd<string | null>("GET", KEY);
      this.mem.importState(packed ? gunzipSync(Buffer.from(packed, "base64")).toString("utf8") : null);
    }
    this.ver = ver;
  }

  private async save(): Promise<boolean> {
    const packed = gzipSync(this.mem.exportState()).toString("base64");
    const next = await this.cmd<number>("EVAL", SAVE, 2, KEY, VER, this.ver || "0", packed);
    if (next === -1) return false;
    this.ver = String(next);
    this.checkedAt = Date.now();
    return true;
  }

  private call(method: string, args: unknown[]): Promise<unknown> {
    return (this.mem as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method](...args);
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const job = this.queue.then(work);
    this.queue = job.catch(() => undefined);
    return job;
  }

  /** One call at a time per instance, so a pull never lands in the middle of another call. */
  private run(method: string, args: unknown[]): Promise<unknown> {
    return this.enqueue(async () => {
      // Unsaved writes in memory are newer than anything we could pull: never overwrite them.
      if (!this.pending.length) await this.pull(WRITES.has(method));
      if (!WRITES.has(method)) return this.call(method, args);
      const result = await this.call(method, args);
      this.pending.push({ method, args: structuredClone(args) });
      if (!requestScope.getStore()?.open || Date.now() - this.savedAt > CHECKPOINT_MS) await this.saveNow();
      return result;
    });
  }

  private async saveNow() {
    // Many servers save at once when 20 cases build in parallel: wait a little, re-read, replay, retry.
    for (let attempt = 0; attempt < 60; attempt++) {
      if (!this.pending.length) return;
      if (await this.save()) {
        this.pending = [];
        this.savedAt = Date.now();
        return;
      }
      await new Promise((r) => setTimeout(r, 15 + Math.random() * Math.min(300, 30 * (attempt + 1))));
      // Someone else saved first: take their snapshot and replay our writes on top of it.
      this.ver = "";
      await this.pull(true);
      for (const w of this.pending) await this.call(w.method, structuredClone(w.args));
    }
    this.pending = [];
    this.ver = "";
    throw new Error("Redis: the demo is busy, try again");
  }

  /** Run one API request: its writes are saved together when it finishes. */
  async request<T>(fn: () => Promise<T>): Promise<T> {
    const scope = { open: true };
    try {
      return await requestScope.run(scope, fn);
    } finally {
      scope.open = false; // late writes (e.g. a stream still running) save on their own
      await this.enqueue(() => this.saveNow());
    }
  }
}

export interface RedisStore extends Store {}

export function redisConfigFromEnv(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export const demoSeedFile = () => path.join(process.cwd(), "data", "demo-seed.json");
