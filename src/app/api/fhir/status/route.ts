import { connection } from "next/server";
import { handle, ok } from "@/engine/http";
import { sandboxStatus } from "@/engine/fhir/sandbox";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** Honest integration status: "sandbox" when reachable, "unavailable" otherwise. Never "connected to a hospital". */
export const GET = handle(async () => {
  await connection();
  return ok(await sandboxStatus());
});
