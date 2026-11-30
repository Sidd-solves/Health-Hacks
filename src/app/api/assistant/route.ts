import { z } from "zod";
import { getCaseState } from "@/engine";
import { handle, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { askClaude } from "@/ai/assistant";

export const maxDuration = 120;

/**
 * POST { actor, patientId, question } -> { source: "model", headline, answered, lines[{ text, cite }], model, cached }
 * or { source: "unavailable" } when live AI is off and no recorded answer exists (the UI then answers by rules).
 * Every line's quote was located in the record by code; unlocatable lines are dropped.
 */
export const POST = handle(async (req) => {
  const b = parse(withActor({ patientId: z.string().regex(/^pat_[a-z0-9_]+$/i), question: z.string().min(2).max(500) }), await readJson(req), "body");
  assertAllowed(b.actor, "read_case", { patientId: b.patientId });
  const state = await getCaseState(b.patientId);
  try {
    const a = await askClaude(state, b.question);
    if (!a) return Response.json({ source: "unavailable" }, { headers: { "cache-control": "no-store" } });
    return Response.json({ source: "model", ...a }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ source: "unavailable", reason: e instanceof Error ? e.message.slice(0, 200) : "error" }, { headers: { "cache-control": "no-store" } });
  }
});
