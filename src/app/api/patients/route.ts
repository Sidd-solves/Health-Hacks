import { z } from "zod";
import { createPatient, listPatients } from "@/engine";
import { actorFromHeader, handle, ok, parse, readJson, withActor } from "@/engine/http";
import { assertAllowed } from "@/engine/permissions";
import { Patient } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


export const GET = handle(async (req) => {
  assertAllowed((await actorFromHeader(req)), "read_worklist");
  return ok(await listPatients(), z.array(Patient));
});

/** POST { actor, name, dob } -> Patient. Starts a patient from a person's own (fictional or de-identified) record. */
export const POST = handle(async (req) => {
  const b = parse(withActor({ name: z.string().min(2).max(80), dob: z.string().min(10).max(30) }), await readJson(req), "body");
  return ok(await createPatient({ name: b.name, dob: b.dob }, b.actor), Patient, 201);
});
