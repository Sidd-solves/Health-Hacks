/**
 * Supabase (Postgres) Store. Server-only: uses the service-role key, which
 * bypasses RLS. RLS is enabled with no anon policies, so the public anon key
 * reads nothing (tested in scripts/verify-db.ts).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Document, Patient } from "@/shared/types";
import {
  compareEvents,
  endOf,
  type AIRunRow,
  type DemoState,
  type DocumentRow,
  type EventQuery,
  type NewEvent,
  type Store,
  type StoredEvent,
} from "./store";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v == null ? undefined : new Date(String(v)).toISOString());

function eventFromRow(r: Row): StoredEvent {
  const e: StoredEvent = {
    id: String(r.id),
    seq: Number(r.seq),
    patientId: String(r.patient_id),
    type: r.type as StoredEvent["type"],
    recordedAt: iso(r.recorded_at)!,
    actor: r.actor as StoredEvent["actor"],
    payload: r.payload as Record<string, unknown>,
    meaningful: Boolean(r.meaningful),
  };
  if (r.effective_at) e.effectiveAt = iso(r.effective_at);
  if (r.supersedes) e.supersedes = String(r.supersedes);
  if (r.idempotency_key) e.idempotencyKey = String(r.idempotency_key);
  return e;
}

function runFromRow(r: Row): AIRunRow {
  const run: AIRunRow = {
    id: String(r.id),
    patientId: String(r.patient_id),
    step: r.step as AIRunRow["step"],
    model: String(r.model),
    promptVersion: String(r.prompt_version),
    trigger: String(r.trigger),
    status: r.status as AIRunRow["status"],
    startedAt: iso(r.started_at)!,
    inputDocumentIds: (r.input_document_ids as string[]) ?? [],
    output: r.output,
    needsHumanReview: Boolean(r.needs_human_review),
  };
  if (r.error) run.error = String(r.error);
  if (r.finished_at) run.finishedAt = iso(r.finished_at);
  if (r.wall_started_at) run.wallStartedAt = iso(r.wall_started_at);
  if (r.input_tokens != null) run.inputTokens = Number(r.input_tokens);
  if (r.output_tokens != null) run.outputTokens = Number(r.output_tokens);
  if (r.latency_ms != null) run.latencyMs = Number(r.latency_ms);
  if (r.cache_hit != null) run.cacheHit = Boolean(r.cache_hit);
  return run;
}

function runToRow(run: Partial<AIRunRow>): Row {
  const row: Row = {};
  const map: [keyof AIRunRow, string][] = [
    ["id", "id"],
    ["patientId", "patient_id"],
    ["step", "step"],
    ["model", "model"],
    ["promptVersion", "prompt_version"],
    ["trigger", "trigger"],
    ["status", "status"],
    ["error", "error"],
    ["startedAt", "started_at"],
    ["wallStartedAt", "wall_started_at"],
    ["finishedAt", "finished_at"],
    ["inputDocumentIds", "input_document_ids"],
    ["output", "output"],
    ["needsHumanReview", "needs_human_review"],
    ["inputTokens", "input_tokens"],
    ["outputTokens", "output_tokens"],
    ["latencyMs", "latency_ms"],
    ["cacheHit", "cache_hit"],
  ];
  for (const [k, col] of map) if (k in run) row[col] = run[k] ?? null;
  return row;
}

function docRowFromRow(r: Row): DocumentRow {
  const meta = (r.meta ?? {}) as { document?: Document };
  return {
    document: meta.document as Document,
    contentHash: String(r.content_hash),
    createdAt: iso(r.created_at)!,
    mimeType: r.mime_type ? String(r.mime_type) : undefined,
  };
}

function docToRow(d: Document): Row {
  return {
    id: d.id,
    patient_id: d.patientId,
    type: d.type,
    status: d.status,
    title: d.title,
    text: d.text,
    amends: d.amends ?? null,
    meta: {
      author: d.author ?? null,
      organization: d.organization ?? null,
      source: d.source,
      occurredAt: d.occurredAt ?? null,
      documentedAt: d.documentedAt ?? null,
      availableAt: d.availableAt ?? null,
      receivedAt: d.receivedAt,
      issues: d.issues,
      document: d,
    },
  };
}

/** Rows per request when paging (stays under PostgREST's default max_rows). */
const PAGE = 1000;

function check<T>(res: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) throw new Error(`Supabase ${what} failed: ${res.error.message}`);
  return res.data;
}

export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async listPatients() {
    const data = check(await this.db.from("patients").select("data"), "listPatients") as Row[];
    return data.map((r) => r.data as Patient).sort((a, b) => a.name.localeCompare(b.name));
  }
  async getPatient(id: string) {
    const data = check(await this.db.from("patients").select("data").eq("id", id).maybeSingle(), "getPatient") as Row | null;
    return data ? (data.data as Patient) : null;
  }
  async upsertPatient(patient: Patient) {
    check(await this.db.from("patients").upsert({ id: patient.id, data: patient, fictional: true }), "upsertPatient");
  }

  async insertDocument(row: DocumentRow) {
    const existing = check(
      await this.db.from("documents").select("id").eq("content_hash", row.contentHash).maybeSingle(),
      "findDocumentByHash",
    ) as Row | null;
    if (existing) return { inserted: false as const, existingId: String(existing.id) };
    const res = await this.db
      .from("documents")
      .insert({ ...docToRow(row.document), content_hash: row.contentHash, mime_type: row.mimeType ?? null, created_at: row.createdAt });
    if (res.error) {
      // Unique violation on content_hash = a concurrent duplicate upload.
      if (res.error.code === "23505") {
        const dup = check(
          await this.db.from("documents").select("id").eq("content_hash", row.contentHash).single(),
          "findDocumentByHash",
        ) as Row;
        return { inserted: false as const, existingId: String(dup.id) };
      }
      throw new Error(`Supabase insertDocument failed: ${res.error.message}`);
    }
    return { inserted: true as const };
  }
  async getDocument(id: string) {
    const data = check(await this.db.from("documents").select("*").eq("id", id).maybeSingle(), "getDocument") as Row | null;
    return data ? docRowFromRow(data) : null;
  }
  async updateDocument(id: string, document: Document) {
    check(await this.db.from("documents").update(docToRow(document)).eq("id", id), "updateDocument");
  }
  async listDocuments(filter?: { patientId?: string | null }) {
    let q = this.db.from("documents").select("*").order("created_at");
    if (filter?.patientId === null) q = q.is("patient_id", null);
    else if (filter?.patientId !== undefined) q = q.eq("patient_id", filter.patientId);
    return (check(await q, "listDocuments") as Row[]).map(docRowFromRow);
  }

  async appendEvents(events: NewEvent[]): Promise<{ events: StoredEvent[]; duplicates: number }> {
    const out: StoredEvent[] = [];
    let duplicates = 0;
    // Resolve idempotency first so a retried batch returns the original events.
    const keys = events.map((e) => e.idempotencyKey).filter((k): k is string => Boolean(k));
    const existing = new Map<string, StoredEvent>();
    if (keys.length) {
      const rows = check(await this.db.from("events").select("*").in("idempotency_key", keys), "findIdempotent") as Row[];
      for (const r of rows) existing.set(String(r.idempotency_key), eventFromRow(r));
    }
    const fresh = events.filter((e) => !(e.idempotencyKey && existing.has(e.idempotencyKey)));
    let inserted: StoredEvent[] = [];
    if (fresh.length) {
      const res = await this.db
        .from("events")
        .insert(
          fresh.map((e) => ({
            id: e.id,
            patient_id: e.patientId,
            type: e.type,
            recorded_at: e.recordedAt,
            effective_at: e.effectiveAt ?? null,
            actor: e.actor,
            payload: e.payload,
            meaningful: e.meaningful ?? false,
            supersedes: e.supersedes ?? null,
            idempotency_key: e.idempotencyKey ?? null,
          })),
        )
        .select("*");
      if (res.error) {
        if (res.error.code === "23505" && keys.length) {
          // Lost a race on an idempotency key: return what the winner wrote.
          return this.appendEvents(events);
        }
        throw new Error(`Supabase appendEvents failed: ${res.error.message}`);
      }
      inserted = (res.data as Row[]).map(eventFromRow);
    }
    const byId = new Map(inserted.map((e) => [e.id, e]));
    for (const e of events) {
      if (e.idempotencyKey && existing.has(e.idempotencyKey)) {
        out.push(existing.get(e.idempotencyKey)!);
        duplicates++;
      } else out.push(byId.get(e.id)!);
    }
    return { events: out, duplicates };
  }

  private async queryEvents(patientId: string | null, q?: EventQuery) {
    let query = this.db.from("events").select("*").order("recorded_at").order("seq");
    if (patientId) query = query.eq("patient_id", patientId);
    if (q?.until) query = query.lte("recorded_at", new Date(endOf(q.until)).toISOString());
    if (q?.since) query = query.gt("recorded_at", new Date(Date.parse(q.since)).toISOString());
    if (q?.types) query = query.in("type", q.types);
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = check(await query.range(from, from + PAGE - 1), "listEvents") as Row[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    return rows.map(eventFromRow).sort(compareEvents);
  }
  listEvents(patientId: string, q?: EventQuery) {
    return this.queryEvents(patientId, q);
  }
  listAllEvents(q?: EventQuery) {
    return this.queryEvents(null, q);
  }
  async getEvent(id: string) {
    const r = check(await this.db.from("events").select("*").eq("id", id).maybeSingle(), "getEvent") as Row | null;
    return r ? eventFromRow(r) : null;
  }

  async insertRun(run: AIRunRow) {
    check(await this.db.from("ai_runs").insert(runToRow(run)), "insertRun");
  }
  async updateRun(id: string, patch: Partial<AIRunRow>) {
    check(await this.db.from("ai_runs").update(runToRow(patch)).eq("id", id), "updateRun");
  }
  async listRuns(patientId: string, until?: string) {
    let q = this.db.from("ai_runs").select("*").eq("patient_id", patientId).order("started_at").order("id");
    if (until) q = q.lte("started_at", new Date(endOf(until)).toISOString());
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = check(await q.range(from, from + PAGE - 1), "listRuns") as Row[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    return rows.map(runFromRow);
  }
  async listAllRuns() {
    return (check(await this.db.from("ai_runs").select("*"), "listAllRuns") as Row[]).map(runFromRow);
  }

  async getCache(key: string) {
    const r = check(await this.db.from("ai_cache").select("response").eq("key", key).maybeSingle(), "getCache") as Row | null;
    return r ? r.response : null;
  }
  async putCache(key: string, value: unknown) {
    check(await this.db.from("ai_cache").upsert({ key, response: value }), "putCache");
  }

  async getDemoState(): Promise<DemoState> {
    const r = check(await this.db.from("demo_state").select("*").eq("id", 1).maybeSingle(), "getDemoState") as Row | null;
    return { clock: r?.clock ? iso(r.clock)! : null, scenario: r?.scenario ? String(r.scenario) : "none" };
  }
  async setDemoState(state: DemoState) {
    check(await this.db.from("demo_state").upsert({ id: 1, clock: state.clock, scenario: state.scenario }), "setDemoState");
  }

  async resetCaseData() {
    check(await this.db.rpc("carethread_demo_reset"), "resetCaseData");
  }
}
