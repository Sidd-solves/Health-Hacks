import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";

/** CareThread's follow-up finder on real, de-identified radiology reports (evals/openi-results.json). */
export const GET = handle(async () => {
  await connection();
  const p = path.join(process.cwd(), "evals", "openi-results.json");
  if (!fs.existsSync(p)) return ok({ status: "not_run" });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});
