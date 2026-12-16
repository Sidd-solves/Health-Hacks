import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** The conflict suite's latest result (evals/conflicts.json): disagreeing records, and look-alikes that agree. */
export const GET = handle(async () => {
  await connection();
  const p = path.join(process.cwd(), "evals", "conflicts.json");
  if (!fs.existsSync(p)) return ok({ status: "not_run" });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});
