import { z } from "zod";
import { advanceClock } from "@/engine/demo/scenario";
import { handle, ok, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

export const maxDuration = 300;

/** SIMULATION: moves the demo clock forward and runs the REAL rules (due states, escalation proposals). */
export const POST = handle(async (req) => {
  const b = parse(withActor({ days: z.number().int().min(1).max(3650) }), await readJson(req), "body");
  assertAllowed(b.actor, "demo_control");
  return ok(await advanceClock(b.days, b.actor));
});
