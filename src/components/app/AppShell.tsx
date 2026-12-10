"use client";
import { Notifications } from "./Notifications";
import { Tour, startTour } from "./Tour";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Cable, CalendarClock, FilePlus2, CheckCircle2, ChevronDown, FastForward, FlaskConical, Inbox, Info, ListChecks, Mic, PanelLeft, PanelTop, Play, Radar, RefreshCcw, RotateCcw, ShieldCheck, Smartphone, Sun, Users, X } from "lucide-react";
import type { Actor, WorklistRow } from "@/shared/types";
import { STAFF, SessionContext, apiGet, apiPost, useApi, useSession, type Session } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { isLateRow } from "@/ui/data";
import { Avatar } from "./ui";

/** Every page owns one color, everywhere it appears (nav icon, underline, page kicker). */
const NAV = [
  { href: "/app/upload", label: "Upload records", icon: FilePlus2, group: "Work", c: "#4cc9ff" },
  { href: "/app/today", label: "Today", icon: Sun, group: "Work", c: "#ffb547" },
  { href: "/app", label: "Worklist", icon: ListChecks, group: "Work", c: "#2de2c3" },
  { href: "/app/scan", label: "Lost Patients scan", icon: Radar, group: "Work", c: "#ff8a3d" },
  { href: "/app/visit", label: "Visit mode", icon: Mic, group: "Work", c: "#ff7ad9" },
  { href: "/app/patients", label: "Patients", icon: Users, group: "Patients", c: "#a08cff" },
  { href: "/app/patient-view", label: "Patient view", icon: Smartphone, group: "Patients", c: "#9fb4d8" },
  { href: "/app/loops", label: "Open loops", icon: RefreshCcw, group: "Patients", c: "#4cc9ff" },
  { href: "/app/intake", label: "Record inbox", icon: Inbox, group: "System", c: "#2de2c3" },
  { href: "/app/quality", label: "Quality", icon: ShieldCheck, group: "System", c: "#3be48b" },
  { href: "/app/integrations", label: "Integrations", icon: Cable, group: "System", c: "#a08cff" },
];
const SUBTITLE: Record<string, string> = {
  "/app/upload": "One patient or a whole clinic in one PDF: watch every case build",
  "/app/today": "Your five most important follow-ups for today",
  "/app": "Every unfinished follow-up, across every patient",
  "/app/scan": "Find the follow-ups nobody finished",
  "/app/visit": "What was said in the visit vs. what was ordered",
  "/app/patients": "Everyone CareThread is watching",
  "/app/patient-view": "Exactly what the patient sees",
  "/app/loops": "Every order, and whether its result came back",
  "/app/intake": "Single records and FHIR imports wait here for a person to confirm",
  "/app/quality": "How accurate CareThread is, measured",
  "/app/integrations": "MCP, FHIR and agent connections",
};

const ACTOR_KEY = "carethread.actor";

export function AppShell({ children }: { children: ReactNode }) {
  const [actor, setActorState] = useState<Actor>(STAFF[0].actor);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; tone: "ok" | "error" | "info"; text: string }[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(ACTOR_KEY);
        if (raw) setActorState(JSON.parse(raw));
      } catch {
        /* private mode: keep the default clinician */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const setActor = useCallback((a: Actor) => {
    setActorState(a);
    try {
      localStorage.setItem(ACTOR_KEY, JSON.stringify(a));
    } catch {
      /* ignore */
    }
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((t: { tone: "ok" | "error" | "info"; text: string }) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { id, ...t }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === "error" ? 6500 : 3800);
  }, []);
  const [layout, setLayoutState] = useState<"side" | "tabs">("tabs");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const v = localStorage.getItem("ct-layout");
        if (v === "tabs" || v === "side") setLayoutState(v);
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const setLayout = useCallback((v: "side" | "tabs") => {
    setLayoutState(v);
    try {
      localStorage.setItem("ct-layout", v);
    } catch {}
  }, []);
  const session: Session = useMemo(() => ({ actor, setActor, version, bump, toast }), [actor, setActor, version, bump, toast]);

  return (
    <SessionContext.Provider value={session}>
      <div className="app-body min-h-screen text-[13px]">
        {layout === "side" && (
          <Suspense>
            <Sidebar />
          </Suspense>
        )}
        <div className={layout === "side" ? "lg:pl-[232px]" : ""}>
          <TopBar layout={layout} setLayout={setLayout} />
          <main id="main" className="mx-auto w-full max-w-[1600px] px-4 pt-4 pb-16 sm:px-6">
            {children}
          </main>
        </div>
        <Suspense>
          <Tour />
        </Suspense>
        <Toasts toasts={toasts} dismiss={(id) => setToasts((x) => x.filter((y) => y.id !== id))} />
      </div>
    </SessionContext.Provider>
  );
}

function TopBar({ layout, setLayout }: { layout: "side" | "tabs"; setLayout: (v: "side" | "tabs") => void }) {
  const { actor, setActor, version } = useSession();
  const [clock, setClock] = useState<{ now: string; simulated: boolean } | null>(null);
  const wl = useApi<WorklistRow[]>("/api/worklist");
  useEffect(() => {
    let live = true;
    apiGet<{ now: string; simulated: boolean }>("/api/demo/clock", actor)
      .then((c) => live && setClock(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [actor, version]);
  const current = STAFF.find((s) => actor.kind === "user" && s.actor.userId === actor.userId) ?? STAFF[0];
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[rgba(6,9,20,0.72)] backdrop-blur-xl">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-x-4 px-4 sm:px-6 lg:h-14 lg:flex-nowrap">
        <Link href="/" className={`flex shrink-0 items-center gap-2 ${layout === "tabs" ? "lg:mr-2 lg:border-r lg:border-[var(--line)] lg:pr-5" : "lg:hidden"}`}>
          <Logo />
          <span className="text-[14px] font-semibold tracking-tight">CareThread</span>
        </Link>
        <Suspense>
          <PageTitle />
        </Suspense>
        <div className="order-last -mx-4 w-[calc(100%+2rem)] border-t border-[var(--line)] px-3 py-1 [mask-image:linear-gradient(to_right,black_82%,transparent)] lg:hidden">
          <Suspense>
            <Nav />
          </Suspense>
        </div>
        <div className="ml-auto flex h-14 shrink-0 items-center gap-2">
          {clock && (
            <span className="hidden flex-col items-end leading-tight xl:flex" title="Every patient date in the demo is measured from this day">
              <span className="font-mono text-[9.5px] tracking-[0.18em] text-ink-3">CASE CLOCK</span>
              <span className="flex items-center gap-1 font-mono text-[11.5px] tracking-[0.08em] text-[var(--sky)]">
                <CalendarClock size={11} /> {fmtDate(clock.now).toUpperCase()}
              </span>
            </span>
          )}
          <button
            className="btn hidden h-8 lg:inline-flex"
            onClick={() => setLayout(layout === "side" ? "tabs" : "side")}
            title={layout === "side" ? "Show the pages as tabs across the top" : "Show the pages in a sidebar"}
            aria-label="Switch layout"
          >
            {layout === "side" ? <PanelTop size={13} /> : <PanelLeft size={13} />} <span className="hidden xl:inline">{layout === "side" ? "Tabs" : "Sidebar"}</span>
          </button>
          <button className="btn h-8" onClick={startTour} title="A 60-second guided tour" aria-label="Start the 60-second tour">
            <Play size={12} /> <span className="hidden md:inline">Tour</span>
          </button>
          <Notifications rows={wl.data ?? []} />
          <DemoMenu />
          <RoleSwitch current={current.actor} onPick={setActor} />
        </div>
      </div>
      {layout === "tabs" && (
        <Suspense>
          <TabBar />
        </Suspense>
      )}
    </header>
  );
}

const isActive = (href: string, path: string) => (href === "/app" ? path === "/app" : path.startsWith(href) || (href === "/app/patients" && path.startsWith("/app/cases")));

function Nav() {
  const path = usePathname();
  return (
    <nav className="scroll-thin flex min-w-0 items-center gap-0.5 overflow-x-auto">
      {NAV.map((n) => {
        const active = isActive(n.href, path);
        return (
          <Link key={n.href} href={n.href} title={n.label} aria-current={active ? "page" : undefined} className={`relative flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] transition-colors ${active ? "bg-[var(--surface-3)] font-semibold text-ink" : "text-ink-3 hover:bg-[var(--surface-2)] hover:text-ink"}`}>
            <n.icon size={14} style={{ color: n.c }} /> <span className={active ? "" : "sr-only"}>{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Tabs layout: every page across the top, grouped, with a sliding underline on the active one. */
function TabBar() {
  const path = usePathname();
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const open = (wl.data ?? []).filter((r) => !r.categories.includes("resolved")).length;
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <nav aria-label="Workspace" className="hidden border-t border-[var(--line)] lg:block">
      <div className="scroll-thin mx-auto flex max-w-[1600px] items-stretch gap-1 overflow-x-auto px-4 sm:px-6">
        {groups.map((g, gi) => (
          <div key={g} className={`flex shrink-0 items-stretch gap-0.5 ${gi ? "ml-2 border-l border-[var(--line)] pl-3" : ""}`}>
            {NAV.filter((n) => n.group === g).map((n) => {
              const active = isActive(n.href, path);
              return (
                <Link key={n.href} href={n.href} title={n.label} aria-current={active ? "page" : undefined} className={`group/tab relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13px] transition-colors ${active ? "font-semibold text-ink" : "text-ink-3 hover:text-ink"}`}>
                  <n.icon size={15} className="transition-transform group-hover/tab:scale-110" style={{ color: n.c, opacity: active ? 1 : 0.8, filter: active ? `drop-shadow(0 0 6px ${n.c})` : undefined }} />
                  <span className={active ? "" : "sr-only min-[1360px]:not-sr-only"}>{n.label}</span>
                  {n.href === "/app" && wl.data && <span className="rounded bg-[var(--surface-3)] px-1.5 text-[11px] text-ink-2 tabular-nums">{open}</span>}
                  {active && <span className="tab-glow absolute inset-x-2 bottom-0 h-[2px] rounded-full" style={{ background: n.c, boxShadow: `0 0 12px ${n.c}` }} />}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden>
      <defs>
        <linearGradient id="ct-logo" x1="0" x2="1">
          <stop offset="0" stopColor="#2de2c3" />
          <stop offset=".5" stopColor="#4cc9ff" />
          <stop offset="1" stopColor="#a08cff" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="#0c1330" stroke="rgba(160,180,255,.22)" />
      <path d="M7 19c3.5-8 7-8 9.5-3.2S23 21 25.5 13" stroke="url(#ct-logo)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function PageTitle() {
  const path = usePathname();
  const n = NAV.find((x) => (x.href === "/app" ? path === "/app" : path.startsWith(x.href))) ?? (path.startsWith("/app/cases") ? { label: "Patient case", href: "/app/cases", icon: Users } : null);
  if (!n) return null;
  const c = "c" in n ? n.c : "#a08cff";
  const num = String(Math.max(1, NAV.findIndex((x) => x.href === n.href) + 1)).padStart(2, "0");
  return (
    <div key={n.href} className="stage-in hidden min-w-0 items-center gap-2.5 lg:flex">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border" style={{ borderColor: `${c}55`, background: `${c}14`, boxShadow: `0 0 18px -6px ${c}` }}>
        <n.icon size={15} style={{ color: c }} />
      </span>
      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[9.5px] tracking-[0.18em]" style={{ color: c }}>
            {num}
          </span>
          <span className="truncate text-[15px] font-semibold tracking-tight">{n.label}</span>
        </div>
        <div className="truncate text-[11.5px] text-ink-3">{SUBTITLE[n.href] ?? "One patient's whole story, with sources"}</div>
      </div>
    </div>
  );
}

/** The workspace's left rail: grouped, iconed, with live counts. Desktop only; phones get the scrolling row. */
function Sidebar() {
  const path = usePathname();
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const open = (wl.data ?? []).filter((r) => !r.categories.includes("resolved"));
  const counts: Record<string, number | undefined> = {
    "/app": wl.data ? open.length : undefined,
    "/app/today": wl.data ? Math.min(5, open.length) : undefined,
  };
  const overdue = open.filter(isLateRow).length;
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-[232px] flex-col bg-[#0b1220] text-[#c7cfe0] lg:flex">
      <Link href="/" className="flex h-14 items-center gap-2.5 border-b border-white/[0.06] px-4">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight text-white">CareThread</span>
        <span className="ml-auto rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9.5px] tracking-wider text-[#8b96b3]">DEMO</span>
      </Link>
      <div className="mx-3 mt-3 rounded-lg border border-white/[0.06] bg-[#121a2e] p-3">
        <div className="text-[10.5px] font-semibold tracking-wider text-[#8b96b3] uppercase">Unfinished follow-ups</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-[26px] leading-none font-semibold text-white tabular-nums">{wl.data ? open.length : "—"}</span>
          {wl.data && overdue > 0 && <span className="text-[12px] font-medium text-[#ff8fa3]">{overdue} overdue</span>}
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <span className="bg-[#ff5c7a]" style={{ width: `${open.length ? (overdue / open.length) * 100 : 0}%` }} />
          <span className="bg-[#ffb547]" style={{ width: `${open.length ? (open.filter((r) => r.due.state === "due").length / open.length) * 100 : 0}%` }} />
        </div>
      </div>
      <nav className="scroll-thin mt-2 flex-1 overflow-y-auto px-2 pb-3" aria-label="Workspace">
        {groups.map((g) => (
          <div key={g} className="mt-3">
            <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-[#7c88a6] uppercase">{g}</div>
            {NAV.filter((n) => n.group === g).map((n) => {
              const active = isActive(n.href, path);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={`group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors ${active ? "bg-white/[0.08] font-medium text-white" : "hover:bg-white/[0.04] hover:text-white"}`}
                >
                  {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-[#60a5fa]" />}
                  <n.icon size={15} className={active ? "text-[#60a5fa]" : "text-[#7b87a6] group-hover:text-[#c7cfe0]"} />
                  {n.label}
                  {counts[n.href] !== undefined && <span className={`ml-auto rounded px-1.5 text-[11px] tabular-nums ${active ? "bg-[#60a5fa]/20 text-[#bcd7ff]" : "bg-white/[0.06] text-[#8b96b3]"}`}>{counts[n.href]}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return { open, setOpen, ref };
}

const ROLE_HELP: Record<string, string> = {
  clinician: "Verifies completion, reviews results, sets timing, records decisions.",
  coordinator: "Removes barriers, chases results, confirms owners. Cannot close clinical items.",
  supervisor: "Sees what is at risk across the team, accepts escalations.",
};

function RoleSwitch({ current, onPick }: { current: Extract<Actor, { kind: "user" }>; onPick: (a: Actor) => void }) {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative">
      <button className="btn h-8 gap-2 pr-2 pl-1.5" onClick={() => setOpen(!open)}>
        <Avatar id={current.userId} name={current.name} size={22} />
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[12px] font-semibold">{current.name}</span>
          <span className="block text-[10.5px] text-ink-3 capitalize">{current.role}</span>
        </span>
        <ChevronDown size={13} className="text-ink-3" />
      </button>
      {open && (
        <div className="card fade absolute right-0 z-50 mt-1 w-[300px] p-1 shadow-lg">
          <div className="px-2.5 pt-2 pb-1.5 text-[11px] text-ink-3">Switch role. Your queue and allowed actions change; the engine enforces permissions.</div>
          {STAFF.map((s) => (
            <button
              key={s.actor.userId}
              onClick={() => {
                onPick(s.actor);
                setOpen(false);
              }}
              className={`flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-[var(--surface-3)] ${s.actor.userId === current.userId ? "bg-[var(--surface-3)]" : ""}`}
            >
              <Avatar id={s.actor.userId} name={s.actor.name} size={26} />
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold">
                  {s.actor.name} <span className="font-normal text-ink-3 capitalize">· {s.actor.role}</span>
                </span>
                <span className="block text-[11px] leading-snug text-ink-3">{ROLE_HELP[s.actor.role]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DemoMenu() {
  const { actor, bump, toast } = useSession();
  const { open, setOpen, ref } = usePopover();
  const [busy, setBusy] = useState<string | null>(null);
  const fixtures = useApi<{ fixtureId: string; title: string; patient: string; caseId: string }[]>("/api/demo/inject");
  const loaded = useApi<{ name: string }[]>("/api/patients");
  const [confirm, setConfirm] = useState<"empty" | "main" | "all" | null>(null);
  const patientCount = loaded.data?.length ?? 0;
  // Only records for patients who are in the demo right now (a record for someone else would arrive with no history).
  const shown = (fixtures.data ?? []).filter((f) => !loaded.data || loaded.data.some((p) => p.name === f.patient));
  const go = async (id: string, fn: () => Promise<unknown>, text: string) => {
    setBusy(id);
    try {
      await fn();
      toast({ tone: "ok", text });
      bump();
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div ref={ref} className="relative">
      <button className="btn h-8" aria-label="Demo controls" aria-expanded={open} onClick={() => setOpen(!open)}>
        <FlaskConical size={13} className="text-amber" /> <span className="hidden sm:inline">Demo</span>
      </button>
      {open && (
        <div className="card fade absolute right-0 z-50 mt-1 w-[320px] p-3 shadow-lg">
          <div className="eyebrow mb-1.5">Move the clock</div>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {[1, 7, 30].map((d) => (
              <button key={d} className="btn justify-center" disabled={!!busy} onClick={() => go(`d${d}`, () => apiPost("/api/demo/advance-clock", actor, { days: d }), `Clock moved ${d} day${d > 1 ? "s" : ""} forward`)}>
                <FastForward size={12} /> +{d}d
              </button>
            ))}
          </div>
          <div className="eyebrow mb-1.5">A new document arrives</div>
          <div className="scroll-thin mb-3 flex max-h-44 flex-col gap-1 overflow-auto">
            {shown.map((f) => (
              <button key={f.fixtureId} disabled={!!busy} className="flex items-center gap-2 rounded-md border border-[var(--line)] px-2 py-1.5 text-left hover:bg-[var(--surface-2)]" onClick={() => go(f.fixtureId, () => apiPost("/api/demo/inject", actor, { fixtureId: f.fixtureId }), `${f.title} arrived; the pipeline ran on it`)}>
                <Avatar id={f.caseId} name={f.patient} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium">{f.title}</span>
                  <span className="block truncate text-[11px] text-ink-3">{f.patient}</span>
                </span>
                {busy === f.fixtureId && <span className="live-dot" />}
              </button>
            ))}
            {fixtures.data?.length === 0 && <span className="text-[11.5px] text-ink-3">All demo documents have arrived.</span>}
          </div>
          <div className="eyebrow mb-1.5">Reset</div>
          {confirm ? (
            <div className="fade rounded-md border border-[color-mix(in_oklab,var(--amber)_45%,var(--line))] bg-[color-mix(in_oklab,var(--amber)_8%,transparent)] p-2 text-[11.5px] text-ink-2">
              <b className="text-ink">This erases everything added since the last reset</b> ({patientCount} patient{patientCount === 1 ? "" : "s"} now, including any uploads, approvals and visits) for everyone using this demo.
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <button className="btn justify-center" onClick={() => setConfirm(null)}>
                  Keep everything
                </button>
                <button
                  className="btn justify-center"
                  disabled={!!busy}
                  onClick={() => {
                    const which = confirm;
                    setConfirm(null);
                    if (which === "empty") void go("empty", () => apiPost("/api/demo/reset", actor, { cases: [] }), "Emptied: no patients. Upload records to start.");
                    else if (which === "main") void go("main", () => apiPost("/api/demo/reset", actor, { cases: ["rosa-delgado", "daniel-okafor", "spoken-promise"] }), "Reset to the main demo (Rosa, Daniel, Dennis)");
                    else void go("all", () => apiPost("/api/demo/reset", actor, { cases: "all" }), "Loaded all 25 cases");
                  }}
                >
                  <RotateCcw size={12} /> Erase and reset
                </button>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <button className="btn col-span-2 justify-center" disabled={!!busy} onClick={() => setConfirm("empty")}>
              <RotateCcw size={12} /> Start empty (no patients)
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => setConfirm("main")}>
              <RotateCcw size={12} /> Main demo
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => setConfirm("all")}>
              <RotateCcw size={12} /> All 25 cases
            </button>
          </div>
          )}
          <p className="mt-2.5 text-[11px] leading-snug text-ink-3">{busy ? "Running the real pipeline…" : "Resets every case to its starting point."}</p>
        </div>
      )}
    </div>
  );
}

function Toasts({ toasts, dismiss }: { toasts: { id: number; tone: "ok" | "error" | "info"; text: string }[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[360px] flex-col gap-2">
      {toasts.map((t) => {
        const c = t.tone === "ok" ? "#047857" : t.tone === "error" ? "#be123c" : "#0369a1";
        const Icon = t.tone === "ok" ? CheckCircle2 : t.tone === "error" ? AlertTriangle : Info;
        return (
          <div key={t.id} className="card fade pointer-events-auto flex items-start gap-2.5 p-3 shadow-lg" style={{ borderLeft: `3px solid ${c}` }}>
            <Icon size={15} style={{ color: c }} className="mt-0.5 shrink-0" />
            <span className="flex-1 text-[12.5px] leading-snug">{t.text}</span>
            <button onClick={() => dismiss(t.id)} className="text-ink-3 hover:text-ink">
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
