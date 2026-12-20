/**
 * The ONLY writer of events. Validates each payload against its event-type
 * schema, stamps recordedAt from the demo clock, assigns ids, honors
 * idempotency keys, and computes `meaningful`.
 */
import type { Actor, CaseEvent, CaseEventType } from "@/shared/types";
import { getStore } from "../db";
import type { StoredEvent } from "../db/store";
import { now } from "../clock";
import { newId } from "../ids";
import { EngineError } from "../errors";
import { CaseEvent as CaseEventSchema } from "../schemas/contract";
import { PAYLOADS, isMeaningful, type PayloadOf } from "./payloads";

export interface EventInput<K extends CaseEventType = CaseEventType> {
  patientId: string;
  type: K;
  actor: Actor;
  payload: PayloadOf<K>;
  effectiveAt?: string;
  supersedes?: string;
  idempotencyKey?: string;
  /** Override (tests / hand-authored fixtures only). Defaults to the demo clock. */
  recordedAt?: string;
  /** Override (hand-authored fixtures only). */
  id?: string;
}

/** Build a validated event without writing it (used by fixtures and tests). */
export function buildEvent<K extends CaseEventType>(input: EventInput<K>, recordedAt: string): CaseEvent & { idempotencyKey?: string } {
  const schema = PAYLOADS[input.type];
  const parsed = schema.safeParse(input.payload);
  if (!parsed.success) {
    throw new EngineError("validation_error", `Invalid payload for ${input.type}`, parsed.error.issues);
  }
  const payload = parsed.data as Record<string, unknown>;
  const event: CaseEvent & { idempotencyKey?: string } = {
    id: input.id ?? newId("event"),
    patientId: input.patientId,
    type: input.type,
    recordedAt: input.recordedAt ?? recordedAt,
    actor: input.actor,
    payload,
    meaningful: isMeaningful(input.type, payload),
  };
  if (input.effectiveAt) event.effectiveAt = input.effectiveAt;
  if (input.supersedes) event.supersedes = input.supersedes;
  if (input.idempotencyKey) event.idempotencyKey = input.idempotencyKey;
  const { idempotencyKey: _k, ...contractShape } = event;
  void _k;
  const check = CaseEventSchema.safeParse(contractShape);
  if (!check.success) throw new EngineError("internal", `Event failed contract validation`, check.error.issues);
  return event;
}

/** Append one or more events atomically. Returns the stored events (or the originals for duplicate idempotency keys). */
export async function appendEvents(inputs: EventInput[]): Promise<{ events: StoredEvent[]; duplicates: number }> {
  if (!inputs.length) return { events: [], duplicates: 0 };
  const t = await now();
  const built = inputs.map((i) => buildEvent(i, t));
  return getStore().appendEvents(built);
}

export async function appendEvent<K extends CaseEventType>(input: EventInput<K>): Promise<StoredEvent> {
  const { events } = await appendEvents([input as EventInput]);
  return events[0];
}

/** Strip storage-only fields before an event leaves the engine. */
export function toContractEvent(e: StoredEvent): CaseEvent {
  const { seq: _s, idempotencyKey: _k, ...rest } = e;
  void _s;
  void _k;
  return rest;
}
