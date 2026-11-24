/**
 * npm run db:reset
 * Rebuilds the fictional demo data in the configured store (Supabase when
 * NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set, else the local
 * file store) by running every fixture through the REAL pipeline.
 * Schema migrations live in supabase/migrations and are applied with the
 * Supabase CLI or dashboard (they are re-runnable from zero).
 *   --cases all | a,b     which cases to seed (default: the main demo pair)
 */
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { getStore } = await import("../src/engine/db");
  const { resetDemo, MAIN_CASES } = await import("../src/engine/demo/scenario");
  const { listCaseIds } = await import("../src/engine/demo/fixtures");
  const i = process.argv.indexOf("--cases");
  const arg = i >= 0 ? process.argv[i + 1] : undefined;
  const ids = arg === "all" ? listCaseIds() : arg ? arg.split(",") : MAIN_CASES;
  console.log(`Store: ${getStore().kind}. Seeding ${ids.length} fictional case(s)...`);
  const r = await resetDemo(ids);
  for (const d of r.documents) console.log(`  ${d.fixtureId.padEnd(22)} ${d.status}${d.issues.length ? `  [${d.issues.join(", ")}]` : ""}`);
  console.log(`Demo clock: ${r.clock} (simulated)`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
