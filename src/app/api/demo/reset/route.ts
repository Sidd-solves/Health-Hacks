import { z } from "zod";
import { MAIN_CASES, resetDemo } from "@/engine/demo/scenario";
import { listCaseIds } from "@/engine/demo/fixtures";
import { handle, ok, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

export const maxDuration = 300; // Vercel Hobby caps functions at 300 s

/** SIMULATION: wipes fictional case data and re-seeds it through the REAL pipeline. { actor, cases?: string[] | "all" }. */
export const POST = handle(async (req) => {
  const b = parse(
    withActor({ cases: z.union([z.array(z.string().regex(/^[a-z0-9-]+$/)), z.literal("all")]).optional() }),
    await readJson(req),
    "body",
  );
  assertAllowed(b.actor, "demo_control");
  // "all" = the hand-made demo cases; generated eval cases (gen-*) never load into the demo.
  const ids = b.cases === "all" ? listCaseIds().filter((id) => !id.startsWith("gen-")) : (b.cases ?? MAIN_CASES);
  return ok(await resetDemo(ids));
});
