/**
 * Thin HTTP plumbing for route handlers: zod parsing, the actor, consistent
 * error shape { error: { code, message, details? } }, Idempotency-Key, and
 * response validation. Routes contain zero business logic.
 */
import "server-only";
import { z } from "zod";
import { createHash } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import type { Actor } from "@/shared/types";
import { EngineError, STATUS_FOR_CODE } from "./errors";
import * as S from "./schemas/contract";
import { getStore } from "./db";
import { loadCase } from "./service/caseStore";

/**
 * GET requests may send `x-carethread-actor` (JSON). Without it, reads default
 * to a labeled demo clinician (the hackathon build has no login; the demo
 * role switcher sends a real actor). POST requests MUST carry { actor }.
 */
export const DEMO_DEFAULT_ACTOR: Actor = { kind: "user", userId: "usr_demo_viewer", name: "Demo viewer (no login in hackathon build)", role: "clinician" };

export function actorFromHeader(req: Request): Actor {
  const raw = req.headers.get("x-carethread-actor");
  if (!raw) {
    if (process.env.CARETHREAD_REQUIRE_ACTOR === "1") throw new EngineError("forbidden", "This deployment requires the x-carethread-actor header.");
    return DEMO_DEFAULT_ACTOR;
  }
  try {
    return S.Actor.parse(JSON.parse(raw));
  } catch {
    throw new EngineError("validation_error", "x-carethread-actor header is not a valid actor");
  }
}

const bodyText = new WeakMap<Request, string>();

/**
 * Record what identifies this request's body for the Idempotency-Key fingerprint. readJson does it for
 * JSON bodies; routes that read the body another way (multipart uploads) must call this themselves,
 * otherwise two different uploads with the same key would look like the same request.
 */
export function rememberBody(req: Request, text: string) {
  bodyText.set(req, text);
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  bodyText.set(req, text);
  if (text.length > 2_000_000) throw new EngineError("validation_error", "Request body too large");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new EngineError("validation_error", "Request body is not valid JSON");
  }
}

export function parse<T>(schema: z.ZodType<T>, value: unknown, what = "request"): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new EngineError("validation_error", `Invalid ${what}`, r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

export function idempotencyKey(req: Request): string | undefined {
  const k = req.headers.get("idempotency-key");
  if (!k) return undefined;
  if (k.length > 200) throw new EngineError("validation_error", "Idempotency-Key too long");
  // Bind the key to this exact request: the same key with another route, entity, patient or body
  // is a different request (it applies normally instead of returning someone else's result).
  const fp = createHash("sha256").update(`${req.method} ${new URL(req.url).pathname}\n${bodyText.get(req) ?? ""}`).digest("hex").slice(0, 16);
  return `${k}#${fp}`;
}

export function ok<T>(data: T, schema?: z.ZodType<T>, status = 200): Response {
  if (schema) {
    const r = schema.safeParse(data);
    if (!r.success) {
      console.error("[api] response failed contract validation", JSON.stringify(r.error.issues.slice(0, 5)));
      return errorResponse(new EngineError("internal", "Response failed contract validation"));
    }
  }
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof EngineError) {
    const body: { error: { code: string; message: string; details?: unknown } } = { error: { code: e.code, message: e.message } };
    if (e.details !== undefined) body.error.details = e.details;
    return Response.json(body, { status: STATUS_FOR_CODE[e.code], headers: { "cache-control": "no-store" } });
  }
  console.error("[api] unexpected error", e);
  return Response.json({ error: { code: "internal", message: "Unexpected server error" } }, { status: 500 });
}

/** Wrap a handler so every thrown error becomes the consistent error shape. */
export function handle<C>(fn: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      // Let Next.js internal control-flow errors (prerender bailout, etc.) through.
      unstable_rethrow(e);
      return errorResponse(e);
    }
  };
}

/** The common POST body envelope: { actor, ...rest }. */
export function withActor<T extends z.ZodRawShape>(shape: T) {
  return z.object({ actor: S.Actor, ...shape });
}

/** Find which patient's case contains an entity id (results, tasks, actions, ...). */
export async function patientForEntity(id: string, hint?: string): Promise<string> {
  if (hint) return hint;
  for (const p of await getStore().listPatients()) {
    const { state } = await loadCase(p.id);
    const hit =
      state.results.some((x) => x.id === id) ||
      state.tasks.some((x) => x.id === id) ||
      state.actions.some((x) => x.id === id) ||
      state.edges.some((x) => x.id === id) ||
      state.conflicts.some((x) => x.id === id) ||
      state.questions.some((x) => x.id === id) ||
      state.barriers.some((x) => x.id === id) ||
      state.findings.some((x) => x.id === id) ||
      state.concerns.some((x) => x.id === id) ||
      state.orders.some((x) => x.id === id) ||
      state.appointments.some((x) => x.id === id);
    if (hit) return p.id;
  }
  throw new EngineError("not_found", `Nothing with id ${id} was found`);
}

export const PatientIdParam = z.string().regex(/^pat_[a-z0-9_]+$/i, "Invalid patient id");
export const EntityIdParam = z.string().regex(/^[a-z]+_[a-z0-9_]+$/i, "Invalid id");
