import { z } from "zod";
import { injectFixture, listInjectableFixtures } from "@/engine/demo/scenario";
import { actorFromHeader, handle, ok, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

export const maxDuration = 300;

/** SIMULATION: drops a fictional fixture document in "now" and runs the REAL ingest + pipeline on it. */
export const POST = handle(async (req) => {
  const b = parse(withActor({ fixtureId: z.string().regex(/^[a-z0-9-]+$/) }), await readJson(req), "body");
  assertAllowed(b.actor, "demo_control");
  return ok(await injectFixture(b.fixtureId));
});

/** Lists fixtures that can be injected. */
export const GET = handle(async (req) => {
  assertAllowed((await actorFromHeader(req)), "demo_control");
  return ok(listInjectableFixtures());
});
