import { actorFromHeader, DEMO_DEFAULT_ACTOR, handle, readJson } from "@/engine/http";
import { handleRpc } from "@/engine/mcp/server";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/**
 * MCP (Streamable HTTP, stateless, JSON responses). POST a JSON-RPC message or
 * batch. The caller's actor comes from the x-carethread-actor header; write tools require it.
 */
export const POST = handle(async (req) => {
  const body = await readJson(req); // also loads the care-team directory used by the identity check
  // No header: reads use the labeled demo viewer (unless this deployment requires an actor); writes refuse.
  const actor = req.headers.has("x-carethread-actor") || process.env.CARETHREAD_REQUIRE_ACTOR === "1" ? (await actorFromHeader(req)) : null;
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map((m) => handleRpc(m, actor, DEMO_DEFAULT_ACTOR)))).filter((x) => x !== null);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0], { headers: { "cache-control": "no-store" } });
});

/** This stateless server does not offer a server-initiated SSE stream. */
export const GET = handle(async () => new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } }));
