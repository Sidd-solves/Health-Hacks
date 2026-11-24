import { connection } from "next/server";
import { getStore } from "@/engine/db";
import { handle, ok } from "@/engine/http";


/** Current simulated date. `simulated: true` means the UI must label it as a simulation. */
export const GET = handle(async () => {
  await connection(); // never prerendered: the clock is live
  const s = await getStore().getDemoState();
  return ok({ now: s.clock ?? new Date().toISOString(), simulated: s.clock !== null, scenario: s.scenario, store: getStore().kind });
});
