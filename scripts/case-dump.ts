/**
 * Debug view of one fictional case after a full replay through the real pipeline (scripted test
 * double, memory store): orders, results, findings, tasks with evidence and due-state reasoning,
 * barriers, conflicts, failed AI runs. Optional ISO times print the case as known at those moments.
 *
 *   npx tsx --conditions=react-server scripts/case-dump.ts <caseId> [2026-05-20 ...]
 */
import { setStore, getStore } from "../src/engine/db";
import { MemoryStore } from "../src/engine/db/memory";
import { setModelInvoker } from "../src/engine/pipeline/llm";
import { resetDemo } from "../src/engine/demo/scenario";
import { loadCase as loadFixture } from "../src/engine/demo/fixtures";
import { loadCase as loadProjected } from "../src/engine/service/caseStore";
import { scriptedInvoker } from "../src/engine/testing/scriptedModel";
import type { CaseState } from "../src/shared/types";

const [caseId, ...times] = process.argv.slice(2);
if (!caseId) {
  console.error("usage: case-dump <caseId> [isoTime ...]");
  process.exit(2);
}

function dump(s: CaseState, label: string) {
  const title = (id: string | null | undefined) => s.documents.find((d) => d.id === id)?.title ?? id ?? "-";
  console.log(`\n================ ${label} (asOf ${s.asOf})`);
  console.log(`docs: ${s.documents.map((d) => `${d.title} [${d.status}${d.issues.length ? ": " + d.issues.map((i) => i.kind).join(",") : ""}]`).join(" | ")}`);
  for (const o of s.orders) console.log(`order  ${o.label} [${o.kind ?? "?"}] state=${o.state} reason=${o.reason ?? "(not documented)"}`);
  for (const r of s.results) console.log(`result ${title(r.documentId)} -> order ${s.orders.find((o) => o.id === r.orderId)?.label ?? "NONE"}`);
  for (const f of s.findings)
    console.log(`finding ${f.description} | incidental=${f.incidental} prev=${f.previouslyDocumented ?? "-"} noFU=${f.noFollowUpNeeded ?? false} | rec=${f.recommendation ? `${f.recommendation.text} (${f.recommendation.timing.kind})` : "-"} | from ${title(f.citations[0]?.documentId)}`);
  for (const t of s.tasks) {
    console.log(`TASK [${t.kind}] "${t.title}" outcome=${t.outcome} due=${t.due.state} owner=${t.owner.state}`);
    console.log(`     due why: ${t.due.why}`);
    for (const e of t.evidence) console.log(`     evidence ${e.supports} (${e.provenance}) from ${title(e.documentId)}: ${e.explanation}`);
    if (t.decision) console.log(`     decision: ${t.decision.note ?? ""}`);
  }
  for (const b of s.barriers) console.log(`barrier ${b.kind} ${b.status} (${b.provenance}) task=${s.tasks.find((t) => t.id === b.taskId)?.title ?? b.taskId}`);
  for (const c of s.conflicts) console.log(`conflict ${c.status}: ${c.description}`);
  for (const q of s.questions) console.log(`question: ${q.question}`);
}

async function main() {
  process.env.CARETHREAD_STORE = "memory";
  setStore(new MemoryStore());
  setModelInvoker(scriptedInvoker);
  const k = loadFixture(caseId);
  const lastDoc = k.manifest.documents.map((d) => d.receivedAt).sort().at(-1)!;
  const end = new Date(Date.parse(lastDoc) + 400 * 86_400_000).toISOString();
  const seed = await resetDemo([caseId], "debug", { includeInject: true, startClock: end });
  for (const d of seed.documents) if (d.status !== "ready") console.log(`SEED ${d.fixtureId}: ${d.status} ${d.issues.join(" | ")}`);
  const pid = k.manifest.patient.id;
  for (const t of times) dump((await loadProjected(pid, t.length === 10 ? `${t}T23:59:59.000Z` : t)).state, t);
  dump((await loadProjected(pid)).state, "final");
  // what the post-checks rejected, and why
  for (const e of await getStore().listEvents(pid)) {
    const p = e.payload as { step?: string; rejected?: { reason: string; item: unknown }[] };
    for (const r of p.rejected ?? []) console.log(`REJECTED [${p.step}] ${r.reason}: ${JSON.stringify(r.item).slice(0, 160)}`);
  }
  const failed = (await getStore().listRuns(pid)).filter((r) => r.status === "failed");
  for (const r of failed) console.log(`FAILED RUN ${r.step}: ${r.error}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
