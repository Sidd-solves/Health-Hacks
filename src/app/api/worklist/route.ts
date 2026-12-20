import { z } from "zod";
import { getWorklist } from "@/engine";
import { actorFromHeader, handle, ok, parse } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { TaskKind, TaskOutcome, WorklistCategory, WorklistRow } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


const Query = z.object({
  owner: z.string().max(200).optional(),
  category: WorklistCategory.optional(),
  barrier: z.string().max(100).optional(),
  status: TaskOutcome.optional(),
  source: z.string().max(200).optional(),
  caseType: TaskKind.optional(),
  changedSince: z.string().max(40).optional(),
});

export const GET = handle(async (req) => {
  assertAllowed((await actorFromHeader(req)), "read_worklist");
  const q = parse(Query, Object.fromEntries(new URL(req.url).searchParams), "query");
  return ok(await getWorklist(q), z.array(WorklistRow));
});
