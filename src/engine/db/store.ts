/**
 * Storage interface. Two implementations:
 *  - SupabaseStore (production/demo deploy): Postgres with an append-only events table.
 *  - MemoryStore (tests, and local dev when Supabase keys are absent), optionally
 *    persisted to a JSON file so `npm run dev` survives restarts.
 * The engine only talks to this interface.
 */
import type { AIRun, CaseEvent, Document, Patient } from "@/shared/types";

/** An event as stored: the contract event plus the global ordering sequence. */
export interface StoredEvent extends CaseEvent {
  seq: number;
  idempotencyKey?: string;
}

/** What appendEvents() receives: seq is assigned by the store. */
export type NewEvent = CaseEvent & { idempotencyKey?: string };

/** Operational document row (the intake inbox). Case history lives in events. */
export interface DocumentRow {
  document: Document;
  contentHash: string;
  createdAt: string;
  /** Raw bytes are not stored; extracted text lives in document.text. */
  mimeType?: string;
}

/** Internal AI run row: the contract AIRun plus accounting fields. */
export interface AIRunRow extends AIRun {
  promptVersion: string;
  /** Real wall-clock start (the demo clock may be frozen). */
  wallStartedAt?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  cacheHit?: boolean;
}

export interface DemoState {
  /** Simulated "now". null = use real time. */
  clock: string | null;
  scenario: string;
}

export interface EventQuery {
  /** Inclusive upper bound on recordedAt (time travel). */
  until?: string;
  /** Exclusive lower bound on recordedAt ("what changed since"). */
  since?: string;
  types?: string[];
}

export interface Store {
  readonly kind: "memory" | "file" | "supabase" | "redis";

  // patients
  listPatients(): Promise<Patient[]>;
  getPatient(id: string): Promise<Patient | null>;
  upsertPatient(patient: Patient): Promise<void>;

  // documents (intake inbox + operational status)
  insertDocument(row: DocumentRow): Promise<{ inserted: true } | { inserted: false; existingId: string }>;
  getDocument(id: string): Promise<DocumentRow | null>;
  updateDocument(id: string, document: Document): Promise<void>;
  listDocuments(filter?: { patientId?: string | null }): Promise<DocumentRow[]>;

  // events (append-only)
  /**
   * Appends events atomically in order. If an event's idempotencyKey already
   * exists, that existing event is returned instead and nothing is written.
   */
  appendEvents(events: NewEvent[]): Promise<{ events: StoredEvent[]; duplicates: number }>;
  listEvents(patientId: string, query?: EventQuery): Promise<StoredEvent[]>;
  listAllEvents(query?: EventQuery): Promise<StoredEvent[]>;
  getEvent(id: string): Promise<StoredEvent | null>;

  // AI runs
  insertRun(run: AIRunRow): Promise<void>;
  updateRun(id: string, patch: Partial<AIRunRow>): Promise<void>;
  listRuns(patientId: string, until?: string): Promise<AIRunRow[]>;
  listAllRuns(): Promise<AIRunRow[]>;

  // model response cache
  getCache(key: string): Promise<unknown | null>;
  putCache(key: string, value: unknown): Promise<void>;

  // demo
  getDemoState(): Promise<DemoState>;
  setDemoState(state: DemoState): Promise<void>;

  /** Wipes patients, documents, events and runs (NOT the model cache). Demo reset only. */
  resetCaseData(): Promise<void>;
}

/** Order events by (recordedAt, seq): never by wall time alone (brief §4.2). */
export function compareEvents(a: StoredEvent, b: StoredEvent): number {
  const ta = Date.parse(a.recordedAt);
  const tb = Date.parse(b.recordedAt);
  if (ta !== tb) return ta - tb;
  return a.seq - b.seq;
}

/** Inclusive "known by" check that treats date-only strings as end-of-day UTC. */
export function recordedBy(recordedAt: string, until: string): boolean {
  return Date.parse(recordedAt) <= endOf(until);
}

export function recordedAfter(recordedAt: string, since: string): boolean {
  return Date.parse(recordedAt) > Date.parse(since);
}

/** A bare date ("2026-06-01") means "as of the end of that day". */
export function endOf(iso: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(`${iso}T23:59:59.999Z`) : Date.parse(iso);
}
