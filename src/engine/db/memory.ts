/**
 * In-memory Store, optionally persisted to a JSON file. Used by tests (pure
 * memory) and by local dev without Supabase keys (file-backed). Labeled honestly
 * as local storage wherever the UI shows data sources.
 */
import fs from "node:fs";
import path from "node:path";
import type { Document, Patient } from "@/shared/types";
import {
  compareEvents,
  recordedAfter,
  recordedBy,
  type AIRunRow,
  type DemoState,
  type DocumentRow,
  type EventQuery,
  type NewEvent,
  type Store,
  type StoredEvent,
} from "./store";

interface State {
  patients: Record<string, Patient>;
  documents: Record<string, DocumentRow>;
  events: StoredEvent[];
  runs: Record<string, AIRunRow>;
  cache: Record<string, unknown>;
  demo: DemoState;
  seq: number;
}

const empty = (): State => ({
  patients: {},
  documents: {},
  events: [],
  runs: {},
  cache: {},
  demo: { clock: null, scenario: "none" },
  seq: 0,
});

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  readonly kind: "memory" | "file";
  protected state: State;

  constructor(private readonly filePath?: string) {
    this.kind = filePath ? "file" : "memory";
    this.state = empty();
    if (filePath && fs.existsSync(filePath)) {
      try {
        this.state = { ...empty(), ...JSON.parse(fs.readFileSync(filePath, "utf8")) };
      } catch {
        // A corrupt local file is replaced on next write rather than crashing dev.
        this.state = empty();
      }
    }
  }

  /** Redis store: snapshot / restore the whole demo state. */
  exportState(): string {
    return JSON.stringify(this.state);
  }
  importState(json: string | null): void {
    this.state = json ? { ...empty(), ...JSON.parse(json) } : empty();
  }

  private persist() {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.filePath);
  }

  async listPatients() {
    return Object.values(this.state.patients).map(clone).sort((a, b) => a.name.localeCompare(b.name));
  }
  async getPatient(id: string) {
    const p = this.state.patients[id];
    return p ? clone(p) : null;
  }
  async upsertPatient(patient: Patient) {
    this.state.patients[patient.id] = clone(patient);
    this.persist();
  }

  async insertDocument(row: DocumentRow) {
    const dup = Object.values(this.state.documents).find((d) => d.contentHash === row.contentHash);
    if (dup) return { inserted: false as const, existingId: dup.document.id };
    if (this.state.documents[row.document.id]) throw new Error(`document id collision ${row.document.id}`);
    this.state.documents[row.document.id] = clone(row);
    this.persist();
    return { inserted: true as const };
  }
  async getDocument(id: string) {
    const d = this.state.documents[id];
    return d ? clone(d) : null;
  }
  async updateDocument(id: string, document: Document) {
    const d = this.state.documents[id];
    if (!d) throw new Error(`document ${id} not found`);
    d.document = clone(document);
    this.persist();
  }
  async listDocuments(filter?: { patientId?: string | null }) {
    return Object.values(this.state.documents)
      .filter((d) => filter?.patientId === undefined || d.document.patientId === filter.patientId)
      .map(clone)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async appendEvents(events: NewEvent[]) {
    // Validate the whole batch before writing anything (atomic).
    const out: StoredEvent[] = [];
    let duplicates = 0;
    const toWrite: StoredEvent[] = [];
    const seenIds = new Set(this.state.events.map((e) => e.id));
    for (const e of events) {
      if (e.idempotencyKey) {
        const existing =
          this.state.events.find((x) => x.idempotencyKey === e.idempotencyKey) ??
          toWrite.find((x) => x.idempotencyKey === e.idempotencyKey);
        if (existing) {
          out.push(clone(existing));
          duplicates++;
          continue;
        }
      }
      if (seenIds.has(e.id)) throw new Error(`event id collision ${e.id}`);
      seenIds.add(e.id);
      const stored: StoredEvent = { ...clone(e), seq: ++this.state.seq };
      toWrite.push(stored);
      out.push(clone(stored));
    }
    this.state.events.push(...toWrite);
    if (toWrite.length) this.persist();
    return { events: out, duplicates };
  }

  private filter(events: StoredEvent[], q?: EventQuery) {
    return events
      .filter((e) => (q?.until ? recordedBy(e.recordedAt, q.until) : true))
      .filter((e) => (q?.since ? recordedAfter(e.recordedAt, q.since) : true))
      .filter((e) => (q?.types ? q.types.includes(e.type) : true))
      .sort(compareEvents)
      .map(clone);
  }
  async listEvents(patientId: string, q?: EventQuery) {
    return this.filter(
      this.state.events.filter((e) => e.patientId === patientId),
      q,
    );
  }
  async listAllEvents(q?: EventQuery) {
    return this.filter(this.state.events, q);
  }
  async getEvent(id: string) {
    const e = this.state.events.find((x) => x.id === id);
    return e ? clone(e) : null;
  }

  async insertRun(run: AIRunRow) {
    this.state.runs[run.id] = clone(run);
    this.persist();
  }
  async updateRun(id: string, patch: Partial<AIRunRow>) {
    const r = this.state.runs[id];
    if (!r) throw new Error(`run ${id} not found`);
    this.state.runs[id] = { ...r, ...clone(patch) };
    this.persist();
  }
  async listRuns(patientId: string, until?: string) {
    return Object.values(this.state.runs)
      .filter((r) => r.patientId === patientId)
      .filter((r) => (until ? recordedBy(r.startedAt, until) : true))
      .map(clone)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
  }
  async listAllRuns() {
    return Object.values(this.state.runs).map(clone);
  }

  async getCache(key: string) {
    return key in this.state.cache ? clone(this.state.cache[key]) : null;
  }
  async putCache(key: string, value: unknown) {
    this.state.cache[key] = clone(value);
    this.persist();
  }

  async getDemoState() {
    return clone(this.state.demo);
  }
  async setDemoState(state: DemoState) {
    this.state.demo = clone(state);
    this.persist();
  }

  async resetCaseData() {
    const cache = this.state.cache;
    this.state = { ...empty(), cache };
    this.persist();
  }
}
