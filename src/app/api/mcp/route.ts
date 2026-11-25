import { actorFromHeader, handle, readJson } from "@/engine/http";
import { handleRpc } from "@/engine/mcp/server";

/**
 * MCP (Streamable HTTP, stateless, JSON responses). POST a JSON-RPC message or
 * batch. The caller's actor comes from the x-carethread-actor header.
 */
export const POST = handle(async (req) => {
  const actor = actorFromHeader(req);
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    // JSON-RPC: a parse error is a normal response with code -32700.
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { headers: { "cache-control": "no-store" } });
  }
  if (Array.isArray(body) && body.length === 0)
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: empty batch" } }, { headers: { "cache-control": "no-store" } });
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map((m) => handleRpc(m, actor)))).filter((x) => x !== null);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0], { headers: { "cache-control": "no-store" } });
});

/** This stateless server does not offer a server-initiated SSE stream. */
export const GET = handle(async () => new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } }));
