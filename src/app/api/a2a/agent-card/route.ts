import { handle, ok } from "@/engine/http";
import { agentCard } from "@/engine/mcp/server";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;

/** The public origin a remote client should use: behind a proxy or tunnel that's the forwarded host, never localhost. */
function publicOrigin(req: Request) {
  // Proxies can chain these headers ("https, https"): the first value is the client-facing one.
  const first = (h: string | null) => h?.split(",")[0]?.trim() || null;
  const host = first(req.headers.get("x-forwarded-host")) ?? first(req.headers.get("host"));
  const fwd = first(req.headers.get("x-forwarded-proto"));
  const proto = fwd === "http" || fwd === "https" ? fwd : host && /^(localhost|127\.)/.test(host) ? "http" : "https";
  return process.env.CARETHREAD_PUBLIC_URL?.replace(/\/$/, "") ?? (host ? `${proto}://${host}` : new URL(req.url).origin);
}

/** A2A agent card. TODO(@Sidd-solves): optionally rewrite /.well-known/agent.json to this route (app area is yours). */
export const GET = handle(async (req) => ok(agentCard(publicOrigin(req))));
