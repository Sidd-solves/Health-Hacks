import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";


/** Feature coverage checklist (evals/coverage.json): honest status per capability. */
export const GET = handle(async () => {
  await connection(); // always read the latest file at request time
  const p = path.join(process.cwd(), "evals", "coverage.json");
  if (!fs.existsSync(p)) return ok({ capabilities: [] });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});
