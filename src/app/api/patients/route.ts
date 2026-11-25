import { z } from "zod";
import { listPatients } from "@/engine";
import { actorFromHeader, handle, ok } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { Patient } from "@/engine/schemas/contract";


export const GET = handle(async (req) => {
  assertAllowed((await actorFromHeader(req)), "read_worklist");
  return ok(await listPatients(), z.array(Patient));
});
