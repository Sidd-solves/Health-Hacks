"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ArrowUpRight, BadgeCheck, Ban, Inbox, Search, Sparkles } from "lucide-react";
import type { CaseState, Citation, WorklistRow } from "@/shared/types";
import { apiPost, useAction, useApi, useSession } from "@/ui/api";
import { BARRIER, DOC_TYPE, DUE, OUTCOME, TONE_VAR, barrierWords, fmtDate, type Tone } from "@/ui/labels";
import { QUEUES, ageOf, isLateRow, lateness, useAllCases, type RoleKey } from "@/ui/data";
import { Avatar, Chip, CountUp, Empty, LoadError, Segmented, Skeleton } from "./ui";
import { CaseContext, type CaseCtx } from "./case/context";
import { TaskCard, dueWords } from "./case/TaskPanel";
import { SourceViewer } from "./case/SourceViewer";

type View = "queue" | "all" | "closed";
const SECTIONS: { key: string; label: string; tone: Tone; test: (r: WorklistRow) => boolean }[] = [
  { key: "overdue", label: "Overdue", tone: "rose", test: (r) => r.due.state === "overdue" && !r.categories.includes("evidence_to_verify") },
  { key: "decision", label: "Needs a decision", tone: "teal", test: (r) => r.categories.includes("evidence_to_verify") || r.categories.includes("needs_review") || r.outcome === "undeterminable" },
  { key: "due", label: "Due now", tone: "amber", test: (r) => r.due.state === "due" },
  { key: "timing", label: "Timing not documented", tone: "violet", test: (r) => r.due.state === "needs_clarification" },
  { key: "upcoming", label: "Upcoming", tone: "sky", test: (r) => r.due.state === "upcoming" },
  { key: "other", label: "Other open", tone: "slate", test: () => true },
];

export function Worklist() {
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const cases = useAllCases();
  const { actor } = useSession();
  const role = (actor.kind === "user" && actor.role !== "patient" && actor.role !== "caregiver" ? actor.role : "clinician") as RoleKey;
  const queue = QUEUES[role];
  const [mode, setMode] = useState<"ai" | "standard">("ai");
  const [picked, setView] = useState<View | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const rows = useMemo(() => wl.data ?? [], [wl.data]);
  const router = useRouter();
  const now = (cases?.values().next().value as CaseState | undefined)?.asOf ?? rows[0]?.lastChange.at ?? "2026-01-01";

  const open = rows.filter((r) => !r.categories.includes("resolved"));
  const mine = open.filter((r) => queue.match(r, now));
  // Start on your own queue, or on everything open when your queue is empty (never an empty first screen).
  const view: View = picked ?? (wl.data && !mine.length && open.length ? "all" : "queue");
  const closed = rows.filter((r) => r.categories.includes("resolved"));
  const base = view === "queue" ? mine : view === "all" ? open : closed;
  const shown = base.filter((r) => !q || `${r.patientName} ${r.title}`.toLowerCase().includes(q.toLowerCase()));

  const grouped = (() => {
    if (view === "closed") return [{ key: "closed", label: "Closed with evidence or a documented decision", tone: "emerald" as Tone, rows: shown }];
    const used = new Set<string>();
    return SECTIONS.map((s) => {
      const rs = shown.filter((r) => !used.has(r.taskId) && s.test(r)).sort((a, b) => (lateness(b, now) ?? -999) - (lateness(a, now) ?? -999));
      rs.forEach((r) => used.add(r.taskId));
      return { ...s, rows: rs };
    }).filter((g) => g.rows.length);
  })();
  const flat = grouped.flatMap((g) => g.rows);
  // A follow-up you just closed stays in the panel (with its new state) instead of jumping to another patient.
  const selected = flat.find((r) => r.taskId === sel) ?? rows.find((r) => r.taskId === sel) ?? flat[0] ?? null;

  // j / k move through the list, like an inbox.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.key !== "j" && e.key !== "k")) return;
      const i = flat.findIndex((r) => r.taskId === selected?.taskId);
      const n = flat[Math.max(0, Math.min(flat.length - 1, i + (e.key === "j" ? 1 : -1)))];
      if (n) setSel(n.taskId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flat, selected]);

  // LookCloser's point, measured: most loops should close with no alert at all.
  const silent = cases
    ? [...cases.values()].reduce((n, s) => n + s.tasks.filter((t) => t.outcome === "verified" && !s.actions.some((a) => a.taskId === t.id)).length, 0)
    : null;
  if (wl.error && !wl.data) return <LoadError what="the worklist" message={wl.error.message} onRetry={wl.reload} />;
  if (wl.loading && !wl.data) return <ListSkeleton />;
  if (!rows.length) return <EmptyDemo />;

  const kpis: { label: string; n: number; tone: Tone; hint: string }[] = [
    { label: "Open follow-ups", n: open.length, tone: "slate", hint: `${new Set(open.map((r) => r.patientId)).size} patients` },
    { label: "Overdue", n: open.filter(isLateRow).length, tone: "rose", hint: "past the documented window" },
    { label: "Need a decision", n: open.filter((r) => r.categories.includes("evidence_to_verify") || r.categories.includes("needs_review")).length, tone: "teal", hint: "evidence or a result to review" },
    { label: "Blocked", n: open.filter((r) => r.categories.includes("blocked")).length, tone: "orange", hint: "a barrier is in the way" },
    { label: "Nobody named", n: open.filter((r) => r.owner.state === "none").length, tone: "violet", hint: "no owner at all, not even suggested" },
    { label: "Closed, no alert needed", n: silent ?? -1, tone: "emerald", hint: `of ${closed.length} closed, nobody had to be alerted` },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Worklist</h1>
          <p className="text-[12px] text-ink-3">Follow-ups that are not finished yet, across every patient.</p>
        </div>
        <div className="ml-auto">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "standard", label: "Standard inbox", icon: <Inbox size={12} /> },
              { value: "ai", label: "CareThread", icon: <Sparkles size={12} /> },
            ]}
          />
        </div>
      </div>

      {/* The guided steps open the demo patients; hide them when those patients are not loaded (e.g. an empty app). */}
      {cases?.has("pat_rosa_delgado") && cases.has("pat_dennis_kowalski") && <StartHere />}
      {mode === "standard" ? (
        <StandardInbox cases={cases} />
      ) : (
        <>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-ink-4 uppercase">All patients, all roles</div>
          <div data-tour="kpis" className="card mb-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-[var(--line)]">
            {kpis.map((k) => (
              <div key={k.label} className="px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
                  <span className="dot" style={{ "--c": TONE_VAR[k.tone] } as CSSProperties} />
                  {k.label}
                </div>
                <div className="stat-num text-[26px] leading-tight">
                  {k.n < 0 ? <span className="text-ink-4">—</span> : <CountUp value={k.n} />}
                </div>
                <div className="text-[11px] leading-tight text-ink-4">{k.hint}</div>
              </div>
            ))}
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-lg border border-[var(--line-2)] bg-white p-0.5">
              {(
                [
                  ["queue", "My queue", mine.length],
                  ["all", "All open", open.length],
                  ["closed", "Closed", closed.length],
                ] as [View, string, number][]
              ).map(([v, label, n]) => (
                <button key={v} onClick={() => setView(v)} className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] ${view === v ? "bg-[var(--surface-3)] font-semibold text-ink" : "text-ink-3 hover:text-ink"}`}>
                  {label}
                  <span className="text-[11px] text-ink-3 tabular-nums">{n}</span>
                </button>
              ))}
            </div>
            {view === "queue" && (
              <span className="text-[12px] text-ink-2">
                <b className="capitalize">{role}</b> queue: {queue.title}. <span className="text-ink-3">{queue.rule}</span>
              </span>
            )}
            <span className="relative ml-auto w-full sm:w-[240px]">
              <Search size={13} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-4" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a patient or follow-up" aria-label="Find a patient or follow-up" className="field pl-8" />
            </span>
          </div>

          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
            <div className="grid min-w-0 gap-3">
            <div className="card overflow-hidden">
              {!flat.length ? (
                <Empty icon={<Sparkles size={22} />} title={view === "queue" ? "Your queue is clear" : "Nothing here"}>
                  {view === "queue" ? "Nothing needs your role right now. Switch role, or look at All open." : "No follow-ups match."}
                </Empty>
              ) : (
                <div className="scroll-thin max-h-[calc(100vh-270px)] overflow-auto">
                  <table className="tbl min-w-[760px]">
                    <thead>
                      <tr>
                        <th className="w-[180px]">Patient</th>
                        <th>Follow-up</th>
                        <th className="w-[150px]">Status</th>
                        <th className="w-[130px]">Due</th>
                        <th className="hidden w-[150px] 2xl:table-cell">Owner</th>
                      </tr>
                    </thead>
                    {grouped.map((g) => (
                      <tbody key={g.key}>
                        <tr className="!cursor-default">
                          <td colSpan={5} className="!bg-[var(--surface-2)] !py-1.5">
                            <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
                              <span className="dot" style={{ "--c": TONE_VAR[g.tone] } as CSSProperties} />
                              {g.label}
                              <span className="font-normal text-ink-3">{g.rows.length}</span>
                            </span>
                          </td>
                        </tr>
                        {g.rows.map((r) => (
                          <Row key={r.taskId} router={router} r={r} now={now} selected={selected?.taskId === r.taskId} onSelect={() => setSel(r.taskId)} state={cases?.get(r.patientId)} />
                        ))}
                      </tbody>
                    ))}
                  </table>
                </div>
              )}
            </div>
            <Insights rows={rows} onPick={(id) => setSel(id)} />
            </div>
            <div className="card sticky top-[60px] hidden overflow-hidden xl:block" onPointerDownCapture={() => selected && sel !== selected.taskId && setSel(selected.taskId)}>{selected ? <Preview row={selected} state={cases?.get(selected.patientId)} /> : <Empty icon={<Inbox size={22} />} title="Select a follow-up" />}</div>
          </div>
          <p className="mt-2 hidden text-[11px] text-ink-4 xl:block">Tip: press j / k to move through the list; double-click a row to open the full case.</p>
        </>
      )}
    </div>
  );
}

function Row({ r, now, selected, onSelect, state, router }: { router: ReturnType<typeof useRouter>; r: WorklistRow; now: string; selected: boolean; onSelect: () => void; state?: CaseState }) {
  const task = state?.tasks.find((t) => t.id === r.taskId);
  const age = state ? ageOf(state.patient.dob, now) : null;
  const due = DUE[r.due.state];
  const resolved = r.categories.includes("resolved");
  return (
    <tr className={selected ? "sel" : ""} onClick={onSelect} onDoubleClick={() => router.push(`/app/cases/${r.patientId}?task=${r.taskId}`)}>
      <td>
        <div className="flex items-center gap-2">
          <Avatar id={r.patientId} name={r.patientName} size={24} />
          <div className="min-w-0">
            <div className="truncate font-medium">{r.patientName}</div>
            {age !== null && <div className="text-[11px] text-ink-3">{age} years</div>}
          </div>
        </div>
      </td>
      <td className="max-w-0">
        <div className="line-clamp-2 font-medium leading-snug text-ink" title={r.title}>{shortTitle(r.title)}</div>
        <div className="flex items-center gap-1.5 truncate text-[11.5px] text-ink-3">
          {r.barrier && (
            <span className="inline-flex shrink-0 items-center gap-1 text-orange">
              <Ban size={10} />
              {barrierWords(r.barrier)}
              <span className="text-ink-4">·</span>
            </span>
          )}
          <span className="truncate">{r.whyInList.split(";")[0]}</span>
        </div>
      </td>
      <td>
        <Chip tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Chip>
      </td>
      <td>
        <span className="text-[12px] font-medium" style={{ color: resolved ? "var(--emerald)" : TONE_VAR[due.tone] }}>
          {task ? dueWords(task, now) : resolved ? "Closed" : due.label}
        </span>
      </td>
      <td className="hidden 2xl:table-cell">
        {r.owner.name ? (
          <div className="min-w-0">
            <div className="truncate text-[12px]">{r.owner.name}</div>
            <div className="text-[11px]" style={{ color: r.owner.state === "acknowledged" ? "var(--emerald)" : "var(--violet)" }}>
              {r.owner.state === "acknowledged" ? "Confirmed" : r.owner.state === "suggested" ? "Suggested" : r.owner.state.replace(/_/g, " ")}
            </div>
          </div>
        ) : (
          <span className="text-[12px] text-violet">Nobody</span>
        )}
      </td>
    </tr>
  );
}

/** Detail pane: the selected follow-up, fully actionable, without leaving the list. */
function Preview({ row, state }: { row: WorklistRow; state?: CaseState }) {
  const [active, setActiveC] = useState<Citation | null>(null);
  const [tone, setTone] = useState<Tone>("sky");
  const ctx: CaseCtx | null = useMemo(
    () =>
      state
        ? {
            state,
            patientId: row.patientId,
            active,
            setActive: (c, t = "sky") => {
              setActiveC(c);
              setTone(t);
            },
            activeTone: tone,
            readOnly: false,
          }
        : null,
    [state, row.patientId, active, tone],
  );
  const task = state?.tasks.find((t) => t.id === row.taskId);
  if (!ctx || !task || !state)
    return (
      <div className="p-4">
        <Skeleton className="mb-2 h-6 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  const doc = active ? (state.documents.find((d) => d.id === active.documentId) ?? null) : null;
  return (
    <CaseContext.Provider value={ctx}>
      <div key={row.taskId} className="fade flex max-h-[calc(100vh-130px)] flex-col">
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-4 py-2.5">
          <Avatar id={row.patientId} name={row.patientName} size={30} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-semibold">{row.patientName}</div>
            <div className="text-[11.5px] text-ink-3">
              {ageOf(state.patient.dob, state.asOf)} years · DOB {fmtDate(state.patient.dob)} · {state.documents.length} records
            </div>
          </div>
          <Link href={`/app/cases/${row.patientId}?task=${row.taskId}`} className="btn">
            Open case <ArrowUpRight size={12} />
          </Link>
        </div>
        {doc ? (
          <div className="h-[60vh] min-h-0">
            <SourceViewer doc={doc} onClose={() => setActiveC(null)} />
          </div>
        ) : (
          <div className="scroll-thin min-h-0 flex-1 overflow-auto px-4 pt-3 pb-4">
            {task.outcome === "verified" && (
              <div className="fade mb-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] text-emerald-800">
                <BadgeCheck size={15} className="shrink-0" /> Verified complete by a clinician, with the evidence attached. It has moved to Closed.
              </div>
            )}
            <TaskCard task={task} open flat />
          </div>
        )}
      </div>
    </CaseContext.Provider>
  );
}

/** What a standard EHR inbox shows: documents filed as they arrive. No follow-up tracking. */
function StandardInbox({ cases }: { cases: Map<string, CaseState> | null }) {
  const router = useRouter();
  if (!cases) return <ListSkeleton />;
  const docs = [...cases.values()].flatMap((s) => s.documents.map((d) => ({ d, p: s.patient }))).sort((a, b) => b.d.receivedAt.localeCompare(a.d.receivedAt));
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2 text-[12px] text-ink-2">
        <Inbox size={13} className="text-ink-3" />
        Standard view: {docs.length} documents, filed as they arrived. Nothing here says which follow-ups never happened. Switch to <b>CareThread</b> to see them.
      </div>
      <div className="scroll-thin max-h-[calc(100vh-200px)] overflow-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-[120px]">Received</th>
              <th className="w-[200px]">Patient</th>
              <th>Document</th>
              <th className="w-[140px]">Type</th>
              <th className="hidden w-[240px] lg:table-cell">From</th>
              <th className="w-[80px]">Status</th>
            </tr>
          </thead>
          <tbody>
            {docs.map(({ d, p }) => (
              <tr key={d.id} onClick={() => router.push(`/app/cases/${p.id}`)}>
                <td className="text-ink-3 tabular-nums">{fmtDate(d.receivedAt)}</td>
                <td>
                  <span className="flex items-center gap-2">
                    <Avatar id={p.id} name={p.name} size={20} />
                    <span className="truncate">{p.name}</span>
                  </span>
                </td>
                <td className="font-medium">{d.title}</td>
                <td className="text-ink-2">{DOC_TYPE[d.type].label}</td>
                <td className="hidden truncate text-ink-3 lg:table-cell">{d.organization ?? d.source.name}</td>
                <td className="text-ink-3">Filed</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** First-run guide: three steps that show what CareThread does. Dismissal is a per-viewer convenience. */
function StartHere() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setHidden(localStorage.getItem("carethread.startHere") === "hidden");
      } catch {
        setHidden(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  if (hidden) return null;
  const steps = [
    { n: 1, title: "A buried follow-up, caught in time", body: "Rosa’s CT report buried a lung-nodule follow-up. A later visit was for her knee, not the scan.", href: "/app/cases/pat_rosa_delgado", cta: "Open Rosa’s case" },
    { n: 2, title: "A promise said out loud", body: "Play a 1-minute visit. The MRI the doctor promised never got ordered.", href: "/app/visit", cta: "Open Visit mode" },
    { n: 3, title: "Explain it, then call", body: "Draft a Spanish explanation for Dennis, approve it, then make the call.", href: "/app/cases/pat_dennis_kowalski", cta: "Open Dennis’s case" },
  ];
  return (
    <div className="card fade mb-3 overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2">
        <span className="text-[12.5px] font-semibold">Start here</span>
        <span className="hidden text-[12px] text-ink-3 sm:inline">three short steps show what CareThread does. Demo (top right) resets everything.</span>
        <button
          className="btn btn-ghost ml-auto h-6 text-[11.5px]"
          onClick={() => {
            setHidden(true);
            try {
              localStorage.setItem("carethread.startHere", "hidden");
            } catch {
              /* ignore */
            }
          }}
        >
          Hide
        </button>
      </div>
      <div className="grid sm:grid-cols-3 sm:divide-x sm:divide-[var(--line)]">
        {steps.map((s) => (
          <Link key={s.n} href={s.href} className="group flex gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[11px] font-semibold text-white">{s.n}</span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-semibold">{s.title}</span>
              <span className="block text-[12px] leading-snug text-ink-2">{s.body}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] group-hover:underline">
                {s.cta} <ArrowUpRight size={11} />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div>
      <Skeleton className="mb-3 h-[74px]" />
      <div className="mb-2 text-[12px] text-ink-3">Finding unfinished follow-ups…</div>
      {Array.from({ length: 9 }, (_, i) => (
        <Skeleton key={i} className="mb-1 h-10" />
      ))}
    </div>
  );
}

function EmptyDemo() {
  const { run, busy } = useAction();
  return (
    <div className="card mx-auto mt-10 max-w-md">
      <Empty icon={<Inbox size={24} />} title="No cases loaded">
        Load the demo records. Each one runs through the real pipeline.
        <span className="mt-3 flex justify-center gap-2">
          <button className="btn btn-primary" disabled={!!busy} onClick={() => run("all", (a) => apiPost("/api/demo/reset", a, { cases: "all" }), "Full clinic loaded: 25 patients")}>
            Full clinic · 25
          </button>
          <button className="btn" disabled={!!busy} onClick={() => run("main", (a) => apiPost("/api/demo/reset", a, { cases: ["rosa-delgado", "daniel-okafor", "spoken-promise"] }), "Main demo loaded")}>
            Main 3 only
          </button>
        </span>
      </Empty>
    </div>
  );
}

/** Three live panels under the list, all from the real worklist: where things stand, what's in the way, who owns them. */
/** variant "row": the three panels side by side. "barriers": only what's in the way, as a rail card. "owners": who owns them, as one full-width strip. */
export function Insights({ rows, onPick, variant = "row" }: { rows: WorklistRow[]; onPick: (taskId: string) => void; variant?: "row" | "barriers" | "owners" }) {
  const open = rows.filter((r) => !r.categories.includes("resolved"));
  const closed = rows.length - open.length;
  const stand: { label: string; n: number; c: string }[] = [
    { label: "Overdue", n: open.filter(isLateRow).length, c: "var(--rose)" },
    { label: "Proof in", n: open.filter((r) => r.categories.includes("evidence_to_verify")).length, c: "var(--accent)" },
    { label: "Due now", n: open.filter((r) => !r.categories.includes("evidence_to_verify") && r.due.state === "due").length, c: "var(--amber)" },
    { label: "Upcoming", n: open.filter((r) => !r.categories.includes("evidence_to_verify") && r.due.state === "upcoming").length, c: "var(--sky)" },
    { label: "Unclear", n: open.filter((r) => !r.categories.includes("evidence_to_verify") && (r.due.state === "needs_clarification" || r.due.state === "none")).length, c: "var(--violet)" },
    { label: "Closed", n: closed, c: "var(--emerald)" },
  ];
  const max = Math.max(1, ...stand.map((x) => x.n));
  const barriers = [...open.reduce((m, r) => (r.barrier ? m.set(barrierWords(r.barrier), [...(m.get(barrierWords(r.barrier)) ?? []), r]) : m), new Map<string, WorklistRow[]>())];
  const owners = [...open.reduce((m, r) => m.set(r.owner.name ?? "Nobody named", [...(m.get(r.owner.name ?? "Nobody named") ?? []), r]), new Map<string, WorklistRow[]>())].sort((a, b) => b[1].length - a[1].length);
  if (variant === "owners")
    return (
      <div className="card overflow-hidden p-3">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="eyebrow">Who owns them</h3>
          <span className="text-[11px] text-ink-3">{owners.length} people · {open.length} open</span>
          <span className="ml-auto flex items-center gap-2.5 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--rose)]" />overdue</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--amber)]" />due</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--sky)]" />later</span>
          </span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1">
          {owners.map(([name, rs], i) => (
            <button key={name} onClick={() => onPick(rs[0].taskId)} className="fade-up flex items-center gap-1.5 rounded-md border border-transparent px-1.5 py-1 text-left transition-all hover:-translate-y-px hover:border-[var(--line)] hover:bg-[var(--surface-2)]" style={{ animationDelay: `${i * 30}ms` }} title={rs.map((r) => r.title).join("\n")}>
              {name === "Nobody named" ? <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border border-dashed border-[var(--violet)] text-[11px] text-[var(--violet)]">?</span> : <Avatar id={rs[0].owner.userId ?? name} name={name} size={22} />}
              <span className={`min-w-0 flex-1 truncate text-[11.5px] ${name === "Nobody named" ? "font-medium text-[var(--violet)]" : ""}`}>{name}</span>
              <span className="flex shrink-0 gap-0.5">
                {rs.slice(0, 4).map((r) => (
                  <span key={r.taskId} className="h-1.5 w-1.5 rounded-full" style={{ background: r.due.state === "overdue" ? "var(--rose)" : r.due.state === "due" ? "var(--amber)" : "var(--sky)" }} />
                ))}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  const barrierList = barriers.length ? (
    <div className="grid gap-1.5">
      {barriers.map(([b, rs], i) => (
        <button key={b} onClick={() => onPick(rs[0].taskId)} className="group grid grid-cols-[1fr_auto] items-center gap-x-2 rounded-md px-1.5 py-1 text-left hover:bg-[var(--surface-2)]">
          <span className="truncate text-[12px] font-medium first-letter:uppercase">{b}</span>
          <span className="text-[11px] text-ink-3 tabular-nums">{rs.length}</span>
          <span className="col-span-2 mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
            <span className="bar-grow block h-full rounded-full bg-[var(--orange)]" style={{ width: `${(rs.length / Math.max(...barriers.map(([, x]) => x.length))) * 100}%`, animationDelay: `${i * 80}ms` }} />
          </span>
          <span className="col-span-2 truncate text-[11px] text-ink-3 group-hover:text-ink-2">{rs.map((r) => r.patientName).join(", ")}</span>
        </button>
      ))}
    </div>
  ) : (
    <p className="text-[12px] text-ink-3">No barriers recorded on open follow-ups.</p>
  );
  if (variant === "barriers")
    return (
      <section className="card">
        <div className="card-head">
          What&apos;s in the way <span className="ml-auto font-normal text-ink-3 tabular-nums">{barriers.reduce((n, [, rs]) => n + rs.length, 0)} blocked</span>
        </div>
        <div className="p-2.5">{barrierList}</div>
      </section>
    );
  return (
    <div className="card grid overflow-hidden md:grid-cols-3 md:divide-x md:divide-[var(--line)]">
      <section className="p-3.5">
        <h3 className="eyebrow mb-3">Where they stand</h3>
        <div className="flex flex-col gap-1.5">
          {stand.map((x, i) => (
            <div key={x.label} className="grid grid-cols-[64px_minmax(0,1fr)_22px] items-center gap-2 text-[11.5px]" title={`${x.label}: ${x.n}`}>
              <span className="truncate text-ink-2">{x.label}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
                <span className="bar-grow block h-full rounded-full" style={{ width: `${x.n ? Math.max(4, (x.n / max) * 100) : 0}%`, background: x.c, animationDelay: `${i * 70}ms` }} />
              </span>
              <span className="text-right font-semibold tabular-nums" style={{ color: x.n ? x.c : "var(--ink-4)" }}>{x.n}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="p-3.5">
        <h3 className="eyebrow mb-3">What&apos;s in the way</h3>
        {barriers.length ? (
          <div className="grid gap-1.5">
            {barriers.map(([b, rs], i) => (
              <button key={b} onClick={() => onPick(rs[0].taskId)} className="group grid grid-cols-[1fr_auto] items-center gap-x-2 rounded-md px-1.5 py-1 text-left hover:bg-[var(--surface-2)]">
                <span className="truncate text-[12px] font-medium first-letter:uppercase">{b}</span>
                <span className="text-[11px] text-ink-3 tabular-nums">{rs.length}</span>
                <span className="col-span-2 mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
                  <span className="bar-grow block h-full rounded-full bg-[var(--orange)]" style={{ width: `${(rs.length / Math.max(...barriers.map(([, x]) => x.length))) * 100}%`, animationDelay: `${i * 80}ms` }} />
                </span>
                <span className="col-span-2 truncate text-[11px] text-ink-3 group-hover:text-ink-2">{rs.map((r) => r.patientName).join(", ")}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-ink-3">No barriers recorded on open follow-ups.</p>
        )}
      </section>
      <section className="p-3.5">
        <h3 className="eyebrow mb-3">Who owns them</h3>
        <div className="grid gap-1">
          {owners.map(([name, rs]) => (
            <button key={name} onClick={() => onPick(rs[0].taskId)} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-[var(--surface-2)]">
              {name === "Nobody named" ? <span className="grid h-[22px] w-[22px] place-items-center rounded-full border border-dashed border-[var(--violet)] text-[var(--violet)]">?</span> : <Avatar id={rs[0].owner.userId ?? name} name={name} size={22} />}
              <span className={`min-w-0 flex-1 truncate text-[12px] ${name === "Nobody named" ? "font-medium text-[var(--violet)]" : ""}`}>{name}</span>
              <span className="flex gap-0.5">
                {rs.map((r) => (
                  <span key={r.taskId} className="h-2 w-2 rounded-full" title={r.title} style={{ background: r.due.state === "overdue" ? "var(--rose)" : r.due.state === "due" ? "var(--amber)" : "var(--sky)" }} />
                ))}
              </span>
            </button>
          ))}
          {!owners.length && <p className="text-[12px] text-ink-3">Nothing open.</p>}
        </div>
      </section>
    </div>
  );
}

/** A row title without the report's long parenthetical ("… (The lesion is not simple: …)"); the full text stays on hover and in the case. */
export function shortTitle(t: string): string {
  const cut = t.replace(/\s*\((?:[^()]|\([^()]*\))*\)?…?\)?\s*$/, "").replace(/\s+from the date of this addendum/i, "");
  return cut.length >= 12 ? cut : t;
}

