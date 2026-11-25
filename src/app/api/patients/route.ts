import { z } from "zod";
import { listPatients } from "@/engine";
import { actorFromHeader, handle, ok, parse, readJson, withActor } from "@/engine/http";
import { createFictionalPatient } from "@/engine/commands";
import { assertAllowed } from "@/engine/permissions";
import { Patient } from "@/engine/schemas/contract";


export const GET = handle(async (req) => {
  assertAllowed(actorFromHeader(req), "read_worklist");
  return ok(await listPatients(), z.array(Patient));
});

/** Add a NEW fictional patient (for pasting an unfamiliar record): { actor, name, dob: YYYY-MM-DD }. */
export const POST = handle(async (req) => {
  const b = parse(withActor({ name: z.string().min(3).max(80), dob: z.string().length(10) }), await readJson(req), "body");
  return ok(await createFictionalPatient({ name: b.name, dob: b.dob }, b.actor), Patient, 201);
});
