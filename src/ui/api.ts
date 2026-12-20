"use client";
/**
 * Client for the engine API. Every request carries the current actor (GET: x-carethread-actor
 * header, POST: { actor } in the body). The role switcher changes the actor; the engine still
 * enforces permissions, and its error message is shown to the user as is.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Actor } from "@/shared/types";

export const STAFF: { actor: Extract<Actor, { kind: "user" }>; tone: string }[] = [
  { actor: { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" }, tone: "var(--violet)" },
  { actor: { kind: "user", userId: "usr_jordan_pike", name: "Jordan Pike", role: "coordinator" }, tone: "var(--sky)" },
  { actor: { kind: "user", userId: "usr_lena_ortiz", name: "Dr. Lena Ortiz", role: "supervisor" }, tone: "var(--teal)" },
];

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function unwrap<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (body as { error?: { code: string; message: string } } | null)?.error;
    throw new ApiError(e?.code ?? "error", e?.message ?? `Request failed (${res.status})`, res.status);
  }
  return body as T;
}

export async function apiGet<T>(path: string, actor: Actor): Promise<T> {
  return unwrap<T>(await fetch(path, { headers: { "x-carethread-actor": JSON.stringify(actor) }, cache: "no-store" }));
}

export async function apiPost<T>(path: string, actor: Actor, body: Record<string, unknown> = {}, method = "POST"): Promise<T> {
  return unwrap<T>(
    await fetch(path, {
      method,
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ actor, ...body }),
    }),
  );
}

/** Call one MCP tool as the acting person (the same path an outside agent platform uses). */
export async function mcpCall<T>(actor: Actor, name: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", "x-carethread-actor": JSON.stringify(actor) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const j = await r.json();
  if (j.error) throw new ApiError("mcp_error", j.error.message, r.status);
  if (j.result?.isError) throw new ApiError("tool_error", String(j.result.content?.[0]?.text ?? "Tool failed").replace(/^Error:\s*/, ""), 400);
  return j.result.structuredContent as T;
}

// ---------------- session (who is acting) + global refresh ----------------

export interface Session {
  actor: Actor;
  setActor: (a: Actor) => void;
  /** Bumps after any write so every screen re-reads the case. */
  version: number;
  bump: () => void;
  toast: (t: { tone: "ok" | "error" | "info"; text: string }) => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside AppShell");
  return s;
}

/** Fetch JSON for the current actor; re-runs when the path, actor or global version changes. */
export function useApi<T>(path: string | null, opts: { poll?: number } = {}) {
  const { actor, version } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(actor);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const mine = ++seq.current;
    setLoading(true);
    try {
      const d = await apiGet<T>(path, JSON.parse(key));
      if (mine === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof ApiError ? e : new ApiError("error", String(e), 0));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [path, key]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0); // outside the effect body: no cascading render
    return () => clearTimeout(t);
  }, [load, version]);

  useEffect(() => {
    if (!opts.poll) return;
    const t = setInterval(() => void load(), opts.poll);
    return () => clearInterval(t);
  }, [load, opts.poll]);

  return { data, error, loading, reload: load };
}

/** Run a write, surface the engine's own message on failure, refresh everything on success. */
export function useAction() {
  const { actor, bump, toast } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(id: string, fn: (a: Actor) => Promise<T>, okText?: string): Promise<T | null> => {
      setBusy(id);
      try {
        const r = await fn(actor);
        if (okText) toast({ tone: "ok", text: okText });
        bump();
        return r;
      } catch (e) {
        toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
        return null;
      } finally {
        setBusy(null);
      }
    },
    [actor, bump, toast],
  );
  return { run, busy };
}
