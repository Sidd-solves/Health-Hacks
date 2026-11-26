import { handle, ok } from "@/engine/http";
import { agentCard } from "@/engine/mcp/server";

/** A2A agent card. TODO(@Sidd-solves): optionally rewrite /.well-known/agent.json to this route (app area is yours). */
export const GET = handle(async (req) => ok(agentCard(new URL(req.url).origin)));
