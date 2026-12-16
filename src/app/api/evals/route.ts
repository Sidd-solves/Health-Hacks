import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Latest evaluation report (evals/latest.json). Synthetic cases only; each metric shows its definition and n. */
export const GET = handle(async () => {
  await connection(); // always read the latest file at request time
  const p = path.join(process.cwd(), "evals", "latest.json");
  if (!fs.existsSync(p)) return ok({ status: "not_run", message: "No evaluation has been run yet." });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});
