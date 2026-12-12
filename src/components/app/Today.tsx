"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Insights, shortTitle } from "./Worklist";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Coffee, Sparkles } from "lucide-react";
import type { CaseState, WorklistRow } from "@/shared/types";
import { apiPost, useAction, useApi, useSession } from "@/ui/api";
import { QUEUES, isClosed, isLateRow, lateness, useAllCases, type RoleKey } from "@/ui/data";
import { BARRIER, currentStep, fmtDate } from "@/ui/labels";
import { Avatar, LoadError, Skeleton } from "./ui";

interface Item {
  row: WorklistRow;
  score: number;
  why: string[];
  next: string;
}

function rank(row: WorklistRow, s: CaseState | undefined, role: RoleKey, now: string): Item {
  const why: string[] = [];
  let score = 0;
  let next = "Schedule it with the patient";
  const task = s?.tasks.find((t) => t.id === row.taskId);
  // Once proof has arrived, the barriers and the old deadline are history: the only job left is the check.
  const proven = row.categories.includes("evidence_to_verify");
  const barrier = proven ? undefined : s?.barriers.find((b) => b.taskId === row.taskId && b.status !== "addressed");
  const late = lateness(row, now) ?? -999;
  if (barrier) {
    score += barrier.provenance === "patient_reported" ? 400 : 250;
    why.push(barrier.provenance === "patient_reported" ? `The patient told us: ${BARRIER[barrier.kind].toLowerCase()}` : `Blocked: ${BARRIER[barrier.kind].toLowerCase()}`);
    next = barrier.nextAction ? currentStep(barrier.nextAction, now) : "Remove the barrier";
  }
  if (row.categories.includes("evidence_to_verify")) {
    // For a clinician, checking proof really does come first (the header promises it): it outranks
    // any barrier or lateness, which belong to the coordinator's queue.
    score += role === "clinician" ? 1000 : role === "coordinator" ? 120 : 30;
    why.push("Proof it was done has arrived");
    next = "Check the proof and close it";
  }
  if (!proven && late > 0 && (row.due.state === "overdue" || row.categories.includes("overdue"))) {
    score += Math.min(late, 365);
    why.push(`${late} days past its window`);
  } else if (row.due.state === "due") {
    score += 90;
    why.push("Due now");
  }
  if (row.categories.includes("transfer_pending")) {
    score += 220;
    why.push("Handed off, but nobody accepted it");
    next = "Accept the handoff or send it back";
  }
  if (row.owner.state === "none") {
    score += role === "coordinator" ? 160 : 60;
    why.push("Nobody owns it");
    if (!barrier) next = "Name an owner";
  }
  if (row.due.state === "needs_clarification") {
    score += role === "clinician" ? 200 : 40;
    why.push("Timing was never written down");
    next = "Set the timing";
  }
  if (task && isClosed(task.outcome)) score = -1;
  return { row, score, why: why.length ? why : ["Still open"], next };
}

const KEY = (d: string) => `ct-today-${d}`;

/** Morning briefing: the five things to do first today, for whoever is signed in, and why each is first. */
export function Today() {
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const router = useRouter();
  const cases = useAllCases();
  const { actor } = useSession();
  const role = (actor.kind === "user" && ["clinician", "coordinator", "supervisor"].includes(actor.role) ? actor.role : "clinician") as RoleKey;
  const name = actor.kind === "user" ? actor.name.replace(/^Dr\. /, "").split(" ")[0] : "there";
  const now = (cases?.values().next().value as CaseState | undefined)?.asOf ?? "";
  const day = now.slice(0, 10);
  const [done, setDone] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!day) return;
    const t = setTimeout(() => {
      try {
        setDone(new Set(JSON.parse(localStorage.getItem(KEY(day)) ?? "[]")));
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, [day]);
  const toggle = (id: string) => {
    const n = new Set(done);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setDone(n);
    try {
      localStorage.setItem(KEY(day), JSON.stringify([...n]));
    } catch {}
  };

  if (wl.error && !wl.data) return <LoadError what="today's briefing" message={wl.error.message} onRetry={wl.reload} />;
  if (!wl.data || !cases) return <Skeleton className="h-[60vh]" />;
  const open = wl.data.filter((r) => !r.categories.includes("resolved"));
  const mine = open.filter((r) => QUEUES[role].match(r, now));
  const pool = mine.length >= 5 ? mine : open;
  const items = pool
    .map((r) => rank(r, cases.get(r.patientId), role, now))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const count = items.filter((i) => done.has(i.row.taskId)).length;
  const pick = (id: string) => router.push(`/app/cases/${(wl.data ?? []).find((r) => r.taskId === id)?.patientId ?? ""}?task=${id}`);
  const pct = items.length ? count / items.length : 0;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]" data-tour="today">
      <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="relative h-16 w-16 shrink-0">
          <svg viewBox="0 0 36 36" className="h-16 w-16 -rotate-90" aria-hidden>
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--surface-3)" strokeWidth="3" />
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${pct * 97.4} 97.4`} className="transition-[stroke-dasharray] duration-700" />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-[13px] font-semibold tabular-nums">
            {count}/{items.length}
          </span>
        </div>
        <div>
          <h1 className="font-serif text-[26px] leading-tight tracking-tight">Good morning, {name}.</h1>
          <p className="text-[13px] text-ink-3">
            {items.length ? `Your ${items.length} most important follow-ups for ${fmtDate(day)}: from ${mine.length} in your queue (${open.length} across the team).${role === "clinician" ? " Proof to check comes first: it takes a minute and closes the loop." : role === "coordinator" ? " Things patients told us come first: they are why follow-ups fail." : " Biggest risks first."}` : "Nothing needs you today."}
          </p>
        </div>
      </div>

      {count === items.length && items.length > 0 && (
        <div className="fade-up mb-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13.5px] text-emerald-900">
          <Coffee size={16} /> All five done. The rest of the worklist can wait until after coffee.
        </div>
      )}

      <ol className="flex flex-col gap-2">
        {items.map((it, i) => {
          const d = done.has(it.row.taskId);
          return (
            <li key={it.row.taskId} className={`card fade-up flex items-start gap-3 p-3.5 transition-opacity ${d ? "opacity-55" : ""}`} style={{ animationDelay: `${i * 70}ms` }}>
              <button onClick={() => toggle(it.row.taskId)} aria-pressed={d} aria-label={d ? "Uncheck for today" : "Checked for today"} className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors ${d ? "border-emerald-500 bg-emerald-500 text-white" : "border-[var(--line-2)] hover:border-[var(--accent)]"}`}>
                {d ? <Check size={13} strokeWidth={3} /> : <span className="text-[11px] font-semibold text-ink-3">{i + 1}</span>}
              </button>
              <Avatar id={it.row.patientId} name={it.row.patientName} size={30} />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold">
                  {it.row.patientName} <span className="font-normal text-ink-3" title={it.row.title}>· {shortTitle(it.row.title)}</span>
                </div>
                <div className="mt-0.5 text-[12.5px] text-ink-2">
                  <b className="font-medium text-ink">Why first:</b> {it.why.join(" · ")}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-[var(--accent)]">
                  <Sparkles size={12} /> {it.next}
                </div>
              </div>
              <Link href={`/app/cases/${it.row.patientId}?task=${it.row.taskId}`} className="btn shrink-0">
                Open <ArrowRight size={13} />
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-center text-[12px] text-ink-3">
        Ranked from the worklist for your role. Switch role (top right) to see a different five.{" "}
        <Link href="/app" className="text-[var(--accent)] hover:underline">
          See the full worklist
        </Link>
      </p>
      <div className="mt-4">
        <Insights variant="owners" rows={wl.data ?? []} onPick={pick} />
      </div>
      </div>
      <DayPanel rows={wl.data} open={open} cases={cases} now={now} onPick={pick} />
    </div>
  );
}

/** Right rail: the shape of the day, what patients said, and what is about to go overdue. */
function DayPanel({ rows, open, cases, now, onPick }: { rows: WorklistRow[]; open: WorklistRow[]; cases: Map<string, CaseState>; now: string; onPick: (taskId: string) => void }) {
  const later = open.filter((r) => !r.categories.includes("evidence_to_verify") && r.due.state === "upcoming").length;
  const unclear = open.filter((r) => !r.categories.includes("evidence_to_verify") && (r.due.state === "needs_clarification" || r.due.state === "none")).length;
  const overdue = open.filter(isLateRow).length;
  const due = open.filter((r) => r.due.state === "due" && !r.categories.includes("evidence_to_verify")).length;
  const proof = open.filter((r) => r.categories.includes("evidence_to_verify")).length;
  const blocked = open.filter((r) => r.categories.includes("blocked")).length;
  const reported = [...cases.values()].flatMap((s) =>
    s.barriers
      .filter((b) => b.provenance === "patient_reported" && b.status !== "addressed")
      .map((b) => ({ s, b, t: s.tasks.find((t) => t.id === b.taskId) }))
      // A barrier to something already done (proof arrived) or closed is history, not a current blocker.
      .filter(({ t }) => !t || (!isClosed(t.outcome) && t.outcome !== "evidence_found" && t.outcome !== "awaiting_review")),
  );
  const soon = open
    .map((r) => ({ r, l: lateness(r, now) }))
    .filter((x) => x.l !== null && x.l > -14 && x.l <= 0)
    .sort((a, b) => (b.l ?? 0) - (a.l ?? 0))
    .slice(0, 4);
  const bars: [string, number, string][] = [
    ["Overdue", overdue, "var(--rose)"],
    ["Due now", due, "var(--amber)"],
    ["Proof to check", proof, "var(--accent)"],
    ["Blocked", blocked, "var(--orange)"],
    ["Upcoming", later, "var(--sky)"],
    ["Unclear", unclear, "var(--violet)"],
    ["Closed", rows.length - open.length, "var(--emerald)"],
  ];
  const max = Math.max(1, ...bars.map((b) => b[1]));
  return (
    <aside className="flex flex-col gap-3">
      <section className="card p-4">
        <div className="mb-3 text-[13px] font-semibold">Where the team stands</div>
        <div className="flex flex-col gap-2">
          {bars.map(([k, n, c], i) => (
            <div key={k} className="grid grid-cols-[100px_minmax(0,1fr)_28px] items-center gap-2 text-[12.5px]">
              <span className="text-ink-2">{k}</span>
              <span className="h-2 overflow-hidden rounded-full bg-[var(--surface-3)]">
                <span className="bar-grow block h-full rounded-full" style={{ width: `${n ? Math.max(4, (n / max) * 100) : 0}%`, background: c, animationDelay: `${i * 60}ms` }} />
              </span>
              <span className="text-right font-semibold tabular-nums" style={{ color: n ? c : "var(--ink-4)" }}>{n}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 border-t border-[var(--line)] pt-2 text-[11.5px] text-ink-3">{open.length} unfinished follow-ups across the team.</div>
      </section>
      <SignQueue cases={cases} />
      <Insights variant="barriers" rows={rows} onPick={onPick} />
      <section className="card">
        <div className="card-head">Patients told us</div>
        {reported.length === 0 ? (
          <div className="px-4 py-4 text-[12.5px] text-ink-3">No barriers reported by patients right now.</div>
        ) : (
          <ul>
            {reported.slice(0, 4).map(({ s, b, t }) => (
              <li key={b.id} className="border-b border-[var(--line)] last:border-0">
                <Link href={`/app/cases/${s.patient.id}${t ? `?task=${t.id}` : ""}`} className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-[var(--surface-2)]">
                  <Avatar id={s.patient.id} name={s.patient.name} size={24} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">{s.patient.name}</span>
                    <span className="block text-[12px] text-violet">{BARRIER[b.kind]}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <div className="card-head">Goes overdue in the next two weeks</div>
        {soon.length === 0 ? (
          <div className="px-4 py-4 text-[12.5px] text-ink-3">Nothing is about to go overdue.</div>
        ) : (
          <ul>
            {soon.map(({ r, l }) => (
              <li key={r.taskId} className="border-b border-[var(--line)] last:border-0">
                <Link href={`/app/cases/${r.patientId}?task=${r.taskId}`} className="flex items-center gap-2.5 px-4 py-2.5 hover:bg-[var(--surface-2)]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium">{r.patientName}</span>
                    <span className="block truncate text-[12px] text-ink-3" title={r.title}>{shortTitle(r.title)}</span>
                  </span>
                  <span className="shrink-0 text-[12px] font-semibold text-amber tabular-nums">{-(l ?? 0)} d</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

/**
 * Orders waiting for a signature: drafts CareThread wrote from the clinician's own words (said in a
 * visit, never ordered), plus spoken promises with no draft yet. Signing here is simulated.
 */
function SignQueue({ cases }: { cases: Map<string, CaseState> }) {
  const { run, busy } = useAction();
  const { actor } = useSession();
  const clinician = actor.kind === "user" && actor.role === "clinician";
  const drafts = [...cases.values()].flatMap((s) => s.actions.filter((a) => /^draft order/i.test(a.what) && (a.state === "proposed" || a.state === "edited")).map((a) => ({ s, a })));
  const undrafted = [...cases.values()].flatMap((s) =>
    s.tasks
      .filter((t) => t.kind === "clarification" && /^said in the visit/i.test(t.title) && !isClosed(t.outcome) && t.outcome !== "evidence_found" && !s.actions.some((a) => a.taskId === t.id && /^draft order/i.test(a.what)))
      .map((t) => ({ s, t })),
  );
  const n = drafts.length + undrafted.length;
  return (
    <section className="card">
      <div className="card-head">
        Orders to sign
        <span className="badge" style={{ "--c": n ? "var(--orange)" : "var(--emerald)" } as React.CSSProperties}>{n}</span>
      </div>
      {n === 0 ? (
        <div className="flex items-center gap-2 px-4 py-3 text-[12.5px] text-ink-3">
          <Check size={14} className="text-[var(--emerald)]" /> Everything said in a visit has an order.
        </div>
      ) : (
        <ul>
          {drafts.map(({ s, a }) => (
            <li key={a.id} className="flex items-center gap-2.5 border-b border-[var(--line)] px-4 py-2 last:border-0">
              <Avatar id={s.patient.id} name={s.patient.name} size={22} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium">{a.what.replace(/^draft order for signature:\s*/i, "")}</span>
                <span className="block truncate text-[11.5px] text-ink-3">{s.patient.name} · drafted from the visit</span>
              </span>
              {clinician ? (
                <button className="btn btn-primary h-7 text-[11.5px]" disabled={!!busy} onClick={() => run(a.id, (x) => apiPost(`/api/actions/${a.id}`, x, { decision: "approve", patientId: s.patient.id }), "Signed (simulated). The order is recorded as approved; nothing was sent to a real EHR.")}>
                  Sign
                </button>
              ) : (
                <span className="text-[11px] text-ink-4">clinician signs</span>
              )}
            </li>
          ))}
          {undrafted.map(({ s, t }) => (
            <li key={t.id} className="border-b border-[var(--line)] last:border-0">
              <Link href={`/app/cases/${s.patient.id}?task=${t.id}`} className="flex items-center gap-2.5 px-4 py-2 hover:bg-[var(--surface-2)]">
                <Avatar id={s.patient.id} name={s.patient.name} size={22} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium">{t.title.replace(/^said in the visit,? never ordered:?\s*/i, "")}</span>
                  <span className="block truncate text-[11.5px] text-[var(--orange)]">said in the visit · no order yet</span>
                </span>
                <span className="shrink-0 text-[11.5px] font-medium text-[var(--accent)]">Draft it</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

