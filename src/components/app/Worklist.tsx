"use client";
import Link from "next/link";
import { useMemo, useRef, useState, useLayoutEffect, type CSSProperties } from "react";
import { AlertOctagon, ArrowUpRight, Ban, CheckCircle2, Clock3, Hourglass, Search, ShieldCheck, Sparkles, UserRoundX, RotateCcw } from "lucide-react";
import type { WorklistCategory, WorklistRow } from "@/shared/types";
import { apiPost, useAction, useApi } from "@/ui/api";
import { BARRIER, CATEGORY, DUE, OUTCOME, TONE_VAR, fmtDate, relDays, type Tone } from "@/ui/labels";
import { dueWindow } from "@/ui/timing";
import { Avatar, Chip, CountUp, Dropdown, Ring, Skeleton, toneStyle } from "./ui";

const TABS: { id: "all" | WorklistCategory; label: string; tone: Tone }[] = [
  { id: "all", label: "All open", tone: "sky" },
  { id: "overdue", label: "Overdue", tone: "rose" },
  { id: "unowned", label: "No owner", tone: "violet" },
  { id: "blocked", label: "Blocked", tone: "orange" },
  { id: "evidence_to_verify", label: "Evidence to verify", tone: "teal" },
  { id: "needs_review", label: "Needs review", tone: "sky" },
  { id: "resolved", label: "Resolved", tone: "emerald" },
];

export function Worklist() {
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const clock = useApi<{ now: string }>("/api/demo/clock");
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("all");
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState<string | null>(null);
  const rows = useMemo(() => wl.data ?? [], [wl.data]);
  const open = rows.filter((r) => !r.categories.includes("resolved"));
  // The simulated clock is the only "now" (never the browser's date).
  const now = clock.data?.now ?? rows[0]?.lastChange.at ?? "2026-01-01";

  const counts = useMemo(() => {
    const c = Object.fromEntries(TABS.map((t) => [t.id, 0])) as Record<string, number>;
    for (const r of rows) {
      if (!r.categories.includes("resolved")) c.all++;
      for (const k of r.categories) c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [rows]);

  const owners = useMemo(() => [...new Set(rows.map((r) => r.owner.name).filter(Boolean) as string[])].sort(), [rows]);
  const shown = rows
    .filter((r) => (tab === "all" ? !r.categories.includes("resolved") : r.categories.includes(tab)))
    .filter((r) => !owner || r.owner.name === owner)
    .filter((r) => !q || `${r.patientName} ${r.title}`.toLowerCase().includes(q.toLowerCase()));

  if (wl.loading && !wl.data) return <WorklistSkeleton />;
  if (!rows.length) return <EmptyDemo />;

  const dueMix = (["overdue", "due", "upcoming", "needs_clarification"] as const).map((s) => ({ s, n: open.filter((r) => r.due.state === s).length }));

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 xl:grid-cols-[1fr_300px]">
      <div className="min-w-0">
        {/* hero + tiles: different shapes for different jobs */}
        <div className="mb-4 grid gap-3 lg:grid-cols-[1.35fr_1fr]">
          <div className="panel-hi rise relative overflow-hidden p-4">
            <div className="absolute -top-16 -right-10 h-48 w-48 rounded-full opacity-30 blur-3xl" style={{ background: "var(--brand)" }} />
            <div className="flex items-end gap-3">
              <div className="text-[44px] leading-none font-semibold tracking-tight">
                <CountUp value={open.length} />
              </div>
              <div className="pb-1.5 text-[13px] text-ink-2">unfinished follow-ups across {new Set(open.map((r) => r.patientId)).size} patients</div>
            </div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-white/5">
              {dueMix.map(({ s, n }, i) =>
                n ? (
                  <div
                    key={s}
                    className="h-full origin-left"
                    title={`${DUE[s].label}: ${n}`}
                    style={{ width: `${(n / Math.max(1, open.length)) * 100}%`, background: TONE_VAR[DUE[s].tone], animation: `grow .9s ${i * 0.12}s cubic-bezier(.16,1,.3,1) both`, boxShadow: `0 0 12px ${TONE_VAR[DUE[s].tone]}` }}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
              {dueMix.map(({ s, n }) => (
                <span key={s} className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
                  <span className="chip-dot" style={toneStyle(DUE[s].tone)} />
                  {DUE[s].label} <b className="text-ink">{n}</b>
                </span>
              ))}
            </div>
            <style>{`@keyframes grow{from{transform:scaleX(0)}}`}</style>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Tile i={1} icon={<UserRoundX size={14} />} tone="violet" label="No confirmed owner" n={counts.unowned} of={open.length} />
            <Tile i={2} icon={<Ban size={14} />} tone="orange" label="Blocked by a barrier" n={counts.blocked} of={open.length} />
            <Tile i={3} icon={<ShieldCheck size={14} />} tone="teal" label="Evidence to verify" n={counts.evidence_to_verify} of={open.length} />
            <Tile i={4} icon={<CheckCircle2 size={14} />} tone="emerald" label="Closed with evidence" n={counts.resolved} of={rows.length} />
          </div>
        </div>

        {/* filters */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Tabs tab={tab} setTab={setTab} counts={counts} />
          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <label className="btn min-w-0 flex-1 cursor-text sm:w-[180px] sm:flex-none">
              <Search size={13} className="text-ink-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a patient or task" className="w-full bg-transparent text-[12px] font-normal outline-none placeholder:text-ink-3" />
            </label>
            <Dropdown value={owner} placeholder="Any owner" width={160} align="right" options={owners.map((o) => ({ value: o, label: o }))} onChange={(v) => setOwner(v === owner ? null : v)} />
          </div>
        </div>

        <div className="panel overflow-hidden">
          {shown.map((r, i) => (
            <Row key={r.taskId} r={r} i={i} now={now} />
          ))}
          {!shown.length && (
            <div className="fade grid place-items-center gap-2 py-14 text-ink-3">
              <Sparkles size={22} className="text-teal" />
              Nothing here right now.
            </div>
          )}
        </div>
      </div>

      <aside className="flex flex-col gap-3">
        <DueRadar rows={open} now={now} />
        <BarrierBars rows={open} />
      </aside>
    </div>
  );
}

function Tile({ icon, tone, label, n, of, i }: { icon: React.ReactNode; tone: Tone; label: string; n: number; of: number; i: number }) {
  return (
    <div className="panel lift rise flex items-center gap-3 p-3" style={{ "--i": i } as CSSProperties}>
      <Ring value={n} max={Math.max(1, of)} tone={tone} size={40}>
        <span style={{ color: TONE_VAR[tone] }}>{icon}</span>
      </Ring>
      <div className="min-w-0">
        <div className="text-[20px] leading-none font-semibold">
          <CountUp value={n} />
        </div>
        <div className="mt-1 truncate text-[11px] text-ink-3">{label}</div>
      </div>
    </div>
  );
}

function Tabs({ tab, setTab, counts }: { tab: string; setTab: (t: (typeof TABS)[number]["id"]) => void; counts: Record<string, number> }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [bar, setBar] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const el = refs.current[tab];
    if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth });
  }, [tab, counts]);
  const cur = TABS.find((t) => t.id === tab)!;
  return (
    <div className="scroll-thin relative flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-white/6 bg-white/[.025] p-0.5">
      <span
        className="absolute top-0.5 bottom-0.5 rounded-[9px] transition-all duration-500"
        style={{ left: bar.left, width: bar.width, transitionTimingFunction: "cubic-bezier(.16,1,.3,1)", background: `color-mix(in oklab, ${TONE_VAR[cur.tone]} 16%, transparent)`, boxShadow: `inset 0 -2px 0 ${TONE_VAR[cur.tone]}` }}
      />
      {TABS.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el;
          }}
          onClick={() => setTab(t.id)}
          className={`relative flex h-7 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] whitespace-nowrap transition-colors ${tab === t.id ? "font-semibold text-ink" : "text-ink-3 hover:text-ink-2"}`}
        >
          {t.label}
          <span className="rounded-full px-1.5 text-[10.5px] tabular-nums" style={{ color: TONE_VAR[t.tone], background: `color-mix(in oklab, ${TONE_VAR[t.tone]} 14%, transparent)` }}>
            {counts[t.id] ?? 0}
          </span>
        </button>
      ))}
    </div>
  );
}

function dueText(r: WorklistRow, now: string): string {
  const w = dueWindow(r.due.timing);
  if (r.due.state === "needs_clarification") return "When? Not documented";
  if (!w) return DUE[r.due.state].label;
  if (r.due.state === "overdue") return `${Math.abs(relDays(w.end, now))}d past window`;
  if (r.due.state === "due") return `Window ends ${fmtDate(w.end, false)}`;
  if (r.due.state === "upcoming") return `Opens ${fmtDate(w.start)}`;
  return fmtDate(w.end);
}

function Row({ r, i, now }: { r: WorklistRow; i: number; now: string }) {
  const due = DUE[r.due.state];
  const resolved = r.categories.includes("resolved");
  const stripe = resolved ? "var(--emerald)" : TONE_VAR[due.tone];
  return (
    <Link
      href={`/app/cases/${r.patientId}?task=${r.taskId}`}
      className="row-hover rise group relative grid grid-cols-[auto_1fr] items-center gap-3 sm:grid-cols-[auto_1fr_auto] border-b border-white/5 py-2.5 pr-3 pl-4 last:border-0"
      style={{ "--i": Math.min(i, 14) } as CSSProperties}
    >
      <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full" style={{ background: stripe, boxShadow: `0 0 10px ${stripe}` }} />
      <Avatar id={r.patientId} name={r.patientName} size={28} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[12px] font-semibold text-ink-2">{r.patientName}</span>
          <span className="hidden truncate text-[13px] text-ink sm:inline">{r.title}</span>
        </div>
        <div className="truncate text-[13px] text-ink sm:hidden">{r.title}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="sm:hidden">
            <Chip tone={resolved ? "emerald" : due.tone}>{resolved ? "Closed" : dueText(r, now)}</Chip>
          </span>
          {r.outcome !== "open" && <Chip tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Chip>}
          {r.categories
            .filter((c) => c !== "resolved" && c !== "overdue" && c !== "due_soon")
            .map((c) => (
              <Chip key={c} tone={CATEGORY[c].tone}>
                {c === "blocked" && r.barrier ? (BARRIER[r.barrier as keyof typeof BARRIER] ?? r.barrier.replace(/^./, (x) => x.toUpperCase())) : CATEGORY[c].label}
              </Chip>
            ))}
          {r.owner.name && (
            <span className="text-[11px] text-ink-3">
              {r.owner.state === "suggested" ? "Suggested: " : ""}
              {r.owner.name}
            </span>
          )}
          <span className="hidden truncate text-[11px] text-ink-3 lg:inline">· {r.lastChange.text}</span>
        </div>
      </div>
      <div className="hidden items-center gap-2.5 sm:flex">
        <span className="text-right">
          <span className="chip" style={toneStyle(resolved ? "emerald" : due.tone)}>
            {r.due.state === "overdue" ? <AlertOctagon size={11} /> : r.due.state === "upcoming" ? <Hourglass size={11} /> : <Clock3 size={11} />}
            {resolved ? "Closed" : dueText(r, now)}
          </span>
        </span>
        <ArrowUpRight size={15} className="text-ink-3 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
      </div>
    </Link>
  );
}

/** Every open task's window on one time axis, centered on today (simulated). */
function DueRadar({ rows, now }: { rows: WorklistRow[]; now: string }) {
  const W = 268;
  const H = 150;
  const span = 240; // days each side
  const x = (iso: string) => Math.max(4, Math.min(W - 4, W / 2 + (relDays(now, iso) / span) * (W / 2)));
  const items = rows.map((r) => ({ r, w: dueWindow(r.due.timing) })).filter((x) => x.w);
  return (
    <div className="panel rise p-3" style={{ "--i": 2 } as CSSProperties}>
      <div className="mb-2 flex items-center justify-between text-[12px] font-semibold text-ink-2">
        Due windows
        <span className="text-[10.5px] font-normal text-ink-3">±8 months</span>
      </div>
      <svg width={W} height={H} className="overflow-visible">
        <defs>
          <linearGradient id="nowg" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--amber)" stopOpacity=".9" />
            <stop offset="1" stopColor="var(--amber)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[-180, -90, 90, 180].map((d) => (
          <line key={d} x1={W / 2 + (d / span) * (W / 2)} x2={W / 2 + (d / span) * (W / 2)} y1={0} y2={H - 14} stroke="rgba(160,180,255,.07)" />
        ))}
        <rect x={W / 2 - 0.75} y={0} width={1.5} height={H - 14} fill="url(#nowg)" />
        <text x={W / 2} y={H - 2} textAnchor="middle" fontSize="9.5" fill="var(--amber)">
          today
        </text>
        {items.slice(0, 14).map(({ r, w }, i) => {
          const y = 8 + i * ((H - 26) / Math.max(1, Math.min(items.length, 14)));
          const x1 = x(w!.start);
          const x2 = Math.max(x(w!.end), x1 + 3);
          const c = TONE_VAR[DUE[r.due.state].tone];
          return (
            <g key={r.taskId}>
              <title>{`${r.patientName}: ${r.title}`}</title>
              <line x1={x1} x2={x2} y1={y} y2={y} stroke={c} strokeWidth={4} strokeLinecap="round" className="draw" style={{ "--len": x2 - x1 + 4, "--i": i, filter: `drop-shadow(0 0 3px ${c})` } as CSSProperties} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function BarrierBars({ rows }: { rows: WorklistRow[] }) {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.barrier) counts.set(r.barrier, (counts.get(r.barrier) ?? 0) + 1);
  const owners = new Map<string, number>();
  for (const r of rows) owners.set(r.owner.state === "assigned" || r.owner.state === "acknowledged" ? "Confirmed" : r.owner.state === "suggested" ? "Suggested only" : "Nobody", (owners.get(r.owner.state === "assigned" || r.owner.state === "acknowledged" ? "Confirmed" : r.owner.state === "suggested" ? "Suggested only" : "Nobody") ?? 0) + 1);
  const max = Math.max(1, ...counts.values());
  return (
    <div className="panel rise p-3" style={{ "--i": 3 } as CSSProperties}>
      <div className="mb-2 text-[12px] font-semibold text-ink-2">What’s in the way</div>
      {[...counts].map(([k, n], i) => (
        <div key={k} className="mb-1.5 flex items-center gap-2 text-[11.5px]">
          <span className="w-[118px] truncate text-ink-2 first-letter:uppercase">{BARRIER[k as keyof typeof BARRIER] ?? k}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/5">
            <div className="h-full rounded-full" style={{ width: `${(n / max) * 100}%`, background: "var(--orange)", boxShadow: "0 0 8px var(--orange)", animation: `grow .8s ${i * 0.1}s cubic-bezier(.16,1,.3,1) both`, transformOrigin: "left" }} />
          </div>
          <b className="w-4 text-right">{n}</b>
        </div>
      ))}
      {!counts.size && <div className="text-[11.5px] text-ink-3">No documented barriers.</div>}
      <div className="mt-3 mb-1.5 text-[12px] font-semibold text-ink-2">Ownership</div>
      <div className="flex gap-1.5">
        {[...owners].map(([k, n]) => (
          <div key={k} className="flex-1 rounded-lg border border-white/5 bg-white/[.02] p-2 text-center">
            <div className="text-[16px] font-semibold" style={{ color: k === "Confirmed" ? "var(--emerald)" : "var(--violet)" }}>
              <CountUp value={n} />
            </div>
            <div className="text-[10px] text-ink-3">{k}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WorklistSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-4 grid gap-3 lg:grid-cols-[1.35fr_1fr]">
        <Skeleton className="h-[132px]" />
        <Skeleton className="h-[132px]" />
      </div>
      <div className="mb-3 text-[12px] text-ink-3">Loading the worklist from the case engine…</div>
      {Array.from({ length: 7 }, (_, i) => (
        <Skeleton key={i} className="mb-1.5 h-12" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}

function EmptyDemo() {
  const { run, busy } = useAction();
  return (
    <div className="rise mx-auto mt-16 max-w-md text-center">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl glow-pulse" style={{ background: "var(--brand)", "--c": "var(--sky)" } as CSSProperties}>
        <Sparkles className="text-[#04121a]" />
      </div>
      <h2 className="mb-1 text-[20px] font-semibold">No cases loaded yet</h2>
      <p className="mb-5 text-ink-3">Load the fictional demo records. Each one runs through the real pipeline.</p>
      <div className="flex justify-center gap-2">
        <button className="btn btn-brand" disabled={!!busy} onClick={() => run("main", (a) => apiPost("/api/demo/reset", a, {}), "Main demo loaded")}>
          <RotateCcw size={13} className={busy === "main" ? "animate-spin" : ""} /> Main demo
        </button>
        <button className="btn" disabled={!!busy} onClick={() => run("all", (a) => apiPost("/api/demo/reset", a, { cases: "all" }), "All 24 cases loaded")}>
          <RotateCcw size={13} className={busy === "all" ? "animate-spin" : ""} /> All 24 cases
        </button>
      </div>
      {busy && <p className="mt-3 text-[12px] text-ink-3">Reading every record, linking results, checking follow-ups…</p>}
    </div>
  );
}
