import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { handle, ok } from "@/engine/http";


/** Latest evaluation report (evals/latest.json). Synthetic cases only; each metric shows its definition and n. */
export const GET = handle(async () => {
  await connection(); // always read the latest file at request time
  const p = path.join(process.cwd(), "evals", "latest.json");
  if (!fs.existsSync(p))
    return ok({
      status: "not_run",
      message:
        "No model evaluation has been recorded yet. Accuracy numbers appear here only from a run against a real model; harness self-tests with the scripted test double are never shown as results.",
      howToRun: "Set ANTHROPIC_API_KEY, then: npm run eval:live (records responses) or npm run eval (replays recorded responses).",
      cases: countCases(),
      disclaimer: "Synthetic, fictional cases only. Engineering measurements, not clinical validation.",
    });
  return ok(JSON.parse(fs.readFileSync(p, "utf8")));
});

function countCases(): number {
  const dir = path.join(process.cwd(), "data", "fictional", "cases");
  return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).length : 0;
}
