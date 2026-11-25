/**
 * Minimal MCP server (JSON-RPC 2.0 over Streamable HTTP, stateless, JSON
 * responses) exposing CareThread case tools to agent platforms.
 *
 * Tools respect the same permissions as the API: the caller's actor comes from
 * the `x-carethread-actor` header (an agent platform passes the clinician's
 * context). Proposal tools only PROPOSE; nothing is sent or decided.
 */
import { z } from "zod";
import type { Actor } from "@/shared/types";
import { getCaseState, getWorklist, notFuture, proposeAction } from "../index";
import { assertAllowed } from "../permissions";
import { EngineError } from "../errors";
import * as S from "../schemas/contract";

export const MCP_PROTOCOL_VERSION = "2025-06-18";

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: Record<string, unknown>, actor: Actor) => Promise<unknown>;
}

const str = (description: string) => ({ type: "string", description });

const TOOLS: Tool[] = [
  {
    name: "get_case",
    description:
      "Get a patient's CareThread case: documented concerns, orders, results, findings with recommendations, open tasks with due reasons, barriers, conflicts and proposed actions. Every statement carries citations to source documents. Optional asOf returns what was known at that time. All data is fictional.",
    inputSchema: { type: "object", properties: { patientId: str("CareThread patient id, e.g. pat_rosa_delgado"), asOf: str("ISO date/time (optional)") }, required: ["patientId"], additionalProperties: false },
    async run(args, actor) {
      const a = z.object({ patientId: z.string(), asOf: S.ISODate.optional() }).parse(args);
      assertAllowed(actor, "read_case", { patientId: a.patientId });
      if (a.asOf) await notFuture(a.asOf, "asOf");
      const s = await getCaseState(a.patientId, a.asOf);
      // Compact, citation-preserving view for agents (documents' full text omitted).
      return {
        patient: { id: s.patient.id, name: s.patient.name, fictional: true },
        asOf: s.asOf,
        summary: s.summary,
        openTasks: s.tasks.filter((t) => !["verified", "declined", "replaced"].includes(t.outcome)).map((t) => ({ id: t.id, title: t.title, outcome: t.outcome, due: t.due, owner: t.owner, whyInList: t.whyInList })),
        barriers: s.barriers,
        conflicts: s.conflicts.filter((c) => c.status !== "resolved"),
        proposedActions: s.actions.filter((x) => ["proposed", "edited"].includes(x.state)),
        documents: s.documents.map((d) => ({ id: d.id, title: d.title, type: d.type, occurredAt: d.occurredAt, receivedAt: d.receivedAt, source: d.source })),
      };
    },
  },
  {
    name: "get_worklist",
    description: "Cross-patient worklist of unfinished follow-up work with categories (overdue, due_soon, unowned, blocked, conflict, evidence_to_verify, needs_review...) and a plain-words reason for each row. No severity score.",
    inputSchema: { type: "object", properties: { category: str("optional category filter"), owner: str("optional owner name filter") }, additionalProperties: false },
    async run(args, actor) {
      const a = z.object({ category: S.WorklistCategory.optional(), owner: z.string().optional() }).parse(args);
      assertAllowed(actor, "read_worklist");
      return getWorklist(a);
    },
  },
  {
    name: "get_evidence",
    description: "Get the cited evidence for one task: the recommendation passage and each document classified as completion / partial / against, with explanations.",
    inputSchema: { type: "object", properties: { patientId: str("patient id"), taskId: str("task id") }, required: ["patientId", "taskId"], additionalProperties: false },
    async run(args, actor) {
      const a = z.object({ patientId: z.string(), taskId: z.string() }).parse(args);
      assertAllowed(actor, "read_case", { patientId: a.patientId });
      const s = await getCaseState(a.patientId);
      const t = s.tasks.find((x) => x.id === a.taskId);
      if (!t) throw new EngineError("not_found", `Task ${a.taskId} not found`);
      const f = t.recommendationOf ? s.findings.find((x) => x.id === t.recommendationOf) : undefined;
      return { task: { id: t.id, title: t.title, outcome: t.outcome, decision: t.decision }, recommendation: f?.recommendation ?? null, evidence: t.evidence };
    },
  },
  {
    name: "propose_action",
    description:
      "PROPOSE a next action on a task (e.g. agenda_item, message_clinic, confirm_ownership). It is recorded as a proposal for human approval; nothing is sent. Citations must quote document text exactly.",
    inputSchema: {
      type: "object",
      properties: {
        patientId: str("patient id"),
        taskId: str("task id"),
        kind: { type: "string", enum: S.ProposedActionKind.options },
        what: str("one line: the proposed action"),
        why: str("why it matters for this case"),
        performer: str("who should do it"),
        draft: str("optional draft text"),
      },
      required: ["patientId", "taskId", "kind", "what", "why", "performer"],
      additionalProperties: false,
    },
    async run(args, actor) {
      const a = z
        .object({ patientId: z.string(), taskId: z.string(), kind: S.ProposedActionKind, what: z.string().min(1), why: z.string().min(1), performer: z.string().min(1), draft: z.string().optional() })
        .parse(args);
      assertAllowed(actor, "propose_action", { patientId: a.patientId });
      return proposeAction(
        { id: "", taskId: a.taskId, kind: a.kind, what: a.what, why: a.why, citations: [], performer: a.performer, needsApproval: true, ...(a.draft ? { draft: a.draft } : {}), proposedBy: actor, state: "proposed" },
        actor,
        a.patientId,
      );
    },
  },
];

type RpcId = string | number | null;
const rpc = (id: RpcId, result: unknown) => ({ jsonrpc: "2.0" as const, id, result });
const rpcErr = (id: RpcId, code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0" as const, id, error: { code, message, ...(data !== undefined ? { data } : {}) } });

export async function handleRpc(msg: unknown, actor: Actor): Promise<unknown | null> {
  const m = msg as { jsonrpc?: string; id?: RpcId; method?: string; params?: Record<string, unknown> };
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return rpcErr(m?.id ?? null, -32600, "Invalid Request");
  const isNotification = m.id === undefined;
  try {
    switch (m.method) {
      case "initialize":
        return rpc(m.id ?? null, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "carethread-engine", version: "0.1.0" },
          instructions: "CareThread case tools over FICTIONAL demo data. Read tools return cited facts; propose_action only proposes (never sends). Respect the actor's role.",
        });
      case "notifications/initialized":
      case "notifications/cancelled":
        return null;
      case "ping":
        return rpc(m.id ?? null, {});
      case "tools/list":
        return rpc(m.id ?? null, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case "tools/call": {
        const name = String(m.params?.name ?? "");
        const tool = TOOLS.find((t) => t.name === name);
        if (!tool) return rpcErr(m.id ?? null, -32602, `Unknown tool ${name}`);
        try {
          const out = await tool.run((m.params?.arguments as Record<string, unknown>) ?? {}, actor);
          return rpc(m.id ?? null, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: Array.isArray(out) ? { items: out } : out, isError: false });
        } catch (e) {
          // Tool errors are returned as results so the calling model can see and handle them.
          const message = toolErrorMessage(e);
          return rpc(m.id ?? null, { content: [{ type: "text", text: `Error: ${message}` }], isError: true });
        }
      }
      default:
        return isNotification ? null : rpcErr(m.id ?? null, -32601, `Method not found: ${m.method}`);
    }
  } catch (e) {
    return rpcErr(m.id ?? null, -32603, e instanceof Error ? e.message : "Internal error");
  }
}

/** A2A agent card describing CareThread's capabilities (served at /api/a2a/agent-card). */
export function agentCard(baseUrl: string) {
  return {
    name: "CareThread",
    description:
      "Finds unfinished medical follow-up in a patient's records (FICTIONAL demo data): reconstructs the original clinical concern, links results, finds buried follow-up recommendations, catches false completion, and proposes cited next actions for human approval.",
    url: `${baseUrl}/api/mcp`,
    version: "0.1.0",
    provider: { organization: "CareThread hackathon team" },
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: TOOLS.map((t) => ({ id: t.name, name: t.name.replace(/_/g, " "), description: t.description, tags: ["healthcare", "follow-up", "fictional-data"] })),
    disclaimers: ["All data is fictional.", "Not clinically validated or approved.", "Outbound actions are proposals only; delivery is simulated."],
  };
}

/** One readable line per tool error (validation issues flattened, no raw JSON dumps). */
function toolErrorMessage(e: unknown): string {
  const issues = (e as { issues?: { path?: (string | number)[]; message: string }[] })?.issues;
  if (Array.isArray(issues) && issues.length)
    return `Invalid arguments: ${issues.map((i) => (i.path?.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ")}`;
  const details = (e as { details?: unknown })?.details;
  if (Array.isArray(details) && details.every((d) => d && typeof d === "object" && "message" in d))
    return `${(e as Error).message}: ${(details as { path?: string; message: string }[]).map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join("; ")}`;
  return e instanceof Error ? e.message : String(e);
}
