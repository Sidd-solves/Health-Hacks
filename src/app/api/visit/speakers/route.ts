import { z } from "zod";
import { handle, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { labelSpeakers } from "@/ai/visitSpeakers";

export const maxDuration = 300;

/** POST { actor, lines[] } -> { source: "model", turns[] } or { source: "unavailable" } (live AI off, no recording). */
export const POST = handle(async (req) => {
  const b = parse(withActor({ lines: z.array(z.string().max(2000)).min(1).max(200) }), await readJson(req), "body");
  assertAllowed(b.actor, "upload_document");
  try {
    const r = await labelSpeakers(b.lines);
    if (!r) return Response.json({ source: "unavailable" }, { headers: { "cache-control": "no-store" } });
    return Response.json({ source: "model", ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ source: "unavailable", reason: e instanceof Error ? e.message.slice(0, 200) : "error" }, { headers: { "cache-control": "no-store" } });
  }
});
