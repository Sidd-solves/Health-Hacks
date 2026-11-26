import { getAnalytics } from "@/engine";
import { actorFromHeader, handle, ok } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";

/** Outcome analytics: each ending counted separately (verified in app / by documented review, deferred, declined, replaced, ...). Staff only. */
export const GET = handle(async (req) => {
  assertAllowed(actorFromHeader(req), "read_worklist");
  return ok(await getAnalytics());
});
