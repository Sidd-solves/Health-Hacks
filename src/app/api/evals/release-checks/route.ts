import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** The latest release checks (evals/release-checks.json): end-to-end behaviours plus test suites. */
export const GET = handle(async () => {
  await connection();
  const p = path.join(process.cwd(), "evals", "release-checks.json");
  if (!fs.existsSync(p)) return ok({ status: "not_run" });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});
