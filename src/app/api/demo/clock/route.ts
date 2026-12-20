import { connection } from "next/server";
import { getStore } from "@/engine/db";
import { handle, ok } from "@/engine/http";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Current simulated date. `simulated: true` means the UI must label it as a simulation. */
export const GET = handle(async () => {
  await connection(); // never prerendered: the clock is live
  const s = await getStore().getDemoState();
  // What the AI can do right now: "live" reads new documents; "recorded" only replays saved answers; "scripted" is the test double.
  const ai = process.env.CARETHREAD_SCRIPTED_MODEL === "1" ? "scripted" : process.env.CARETHREAD_OFFLINE === "1" || !(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) ? "recorded" : "live";
  return ok({ now: s.clock ?? new Date().toISOString(), simulated: s.clock !== null, scenario: s.scenario, store: getStore().kind, ai });
});
