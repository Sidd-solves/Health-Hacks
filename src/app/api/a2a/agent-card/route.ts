import { handle, ok } from "@/engine/http";
import { agentCard } from "@/engine/mcp/server";

/** The public origin a remote client should use: behind a proxy or tunnel that's the forwarded host, never localhost. */
function publicOrigin(req: Request) {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? (host && /^(localhost|127\.)/.test(host) ? "http" : "https");
  return process.env.CARETHREAD_PUBLIC_URL?.replace(/\/$/, "") ?? (host ? `${proto}://${host}` : new URL(req.url).origin);
}

/** A2A agent card. TODO(@Sidd-solves): optionally rewrite /.well-known/agent.json to this route (app area is yours). */
export const GET = handle(async (req) => ok(agentCard(publicOrigin(req))));
