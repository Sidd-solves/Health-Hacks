import { beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { setStore } from "../db";
import { MemoryStore } from "../db/memory";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";
import { resetDemo } from "../demo/scenario";
import { handleRpc } from "./server";
import type { Actor } from "@/shared/types";

const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };
const patient: Actor = { kind: "patient", patientId: "pat_rosa_delgado" };
const call = (method: string, params?: unknown, id: number | undefined = 1) => ({ jsonrpc: "2.0", ...(id !== undefined ? { id } : {}), method, ...(params ? { params } : {}) });

describe("MCP server", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    process.env.CARETHREAD_MODEL_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ct-mcp-"));
    setModelInvoker(scriptedInvoker);
    await resetDemo();
  });
  it("initializes and lists tools", async () => {
    const init = (await handleRpc(call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }), chen)) as { result: { protocolVersion: string } };
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(await handleRpc(call("notifications/initialized", undefined, undefined), chen)).toBeNull();
    const list = (await handleRpc(call("tools/list"), chen)) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(["get_case", "get_worklist", "get_evidence", "propose_action"]);
  });
  it("returns cited case data and enforces permissions", async () => {
    const r = (await handleRpc(call("tools/call", { name: "get_case", arguments: { patientId: "pat_rosa_delgado" } }), chen)) as { result: { isError: boolean; structuredContent: { openTasks: unknown[] } } };
    expect(r.result.isError).toBe(false);
    expect(r.result.structuredContent.openTasks.length).toBe(1);
    const denied = (await handleRpc(call("tools/call", { name: "get_case", arguments: { patientId: "pat_rosa_delgado" } }), patient)) as { result: { isError: boolean } };
    expect(denied.result.isError).toBe(true);
  });
  it("propose_action only proposes", async () => {
    const wl = (await handleRpc(call("tools/call", { name: "get_worklist", arguments: {} }), chen)) as { result: { structuredContent: { items: { taskId: string; patientId: string }[] } } };
    const row = wl.result.structuredContent.items.find((x) => x.patientId === "pat_rosa_delgado")!;
    const p = (await handleRpc(call("tools/call", { name: "propose_action", arguments: { patientId: "pat_rosa_delgado", taskId: row.taskId, kind: "agenda_item", what: "Add follow-up CT to next visit agenda", why: "Recommendation open", performer: "Dr. Amara Chen" } }), chen)) as { result: { structuredContent: { state: string; delivery?: unknown } } };
    expect(p.result.structuredContent.state).toBe("proposed");
    expect(p.result.structuredContent.delivery).toBeUndefined();
  });
  it("write tools refuse an anonymous caller; reads fall back to the labeled demo viewer", async () => {
    const wl = (await handleRpc(call("tools/call", { name: "get_worklist", arguments: {} }), null, chen)) as { result: { isError: boolean; structuredContent: { items: { taskId: string; patientId: string }[] } } };
    expect(wl.result.isError).toBe(false);
    const row = wl.result.structuredContent.items.find((x) => x.patientId === "pat_rosa_delgado")!;
    const p = (await handleRpc(call("tools/call", { name: "propose_action", arguments: { patientId: "pat_rosa_delgado", taskId: row.taskId, kind: "agenda_item", what: "x", why: "y", performer: "z" } }), null, chen)) as { result: { isError: boolean; content: { text: string }[] } };
    expect(p.result.isError).toBe(true);
    expect(p.result.content[0].text).toMatch(/x-carethread-actor/);
  });
  it("rejects malformed JSON-RPC", async () => {
    expect(((await handleRpc({ nope: 1 }, chen)) as { error: { code: number } }).error.code).toBe(-32600);
    expect(((await handleRpc(call("does/not/exist"), chen)) as { error: { code: number } }).error.code).toBe(-32601);
  });
});
