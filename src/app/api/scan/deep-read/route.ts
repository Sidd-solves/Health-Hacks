import { z } from "zod";
import { handle, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { deepRead } from "@/ai/deepRead";

export const maxDuration = 300;

const Doc = z.object({ id: z.string().max(80), type: z.string().max(40), title: z.string().max(200), date: z.string().max(20), text: z.string().max(8000) });

/**
 * POST { actor, patientName, today, test, scanStatus, docs[] } -> DeepResult, or { unavailable: true }.
 * The scan's population is generated, fictional data built in the browser; this re-reads one patient.
 */
export const POST = handle(async (req) => {
  const b = parse(
    withActor({ patientName: z.string().max(120), today: z.string().max(20), test: z.string().max(120), scanStatus: z.string().max(60), docs: z.array(Doc).min(1).max(14) }),
    await readJson(req),
    "body",
  );
  assertAllowed(b.actor, "read_case");
  try {
    const r = await deepRead(b);
    return Response.json(r ?? { unavailable: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ unavailable: true, reason: e instanceof Error ? e.message.slice(0, 200) : "error" }, { headers: { "cache-control": "no-store" } });
  }
});
