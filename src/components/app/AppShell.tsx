"use client";
import { Notifications } from "./Notifications";
import { Tour, startTour } from "./Tour";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Cable, CalendarClock, FilePlus2, CheckCircle2, ChevronDown, FastForward, FlaskConical, Inbox, Info, ListChecks, Mic, Play, Radar, RefreshCcw, RotateCcw, ShieldCheck, SlidersHorizontal, Smartphone, Sun, Users, X } from "lucide-react";
import type { Actor, WorklistRow } from "@/shared/types";
import { STAFF, SessionContext, apiGet, apiPost, useApi, useSession, type Session } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { isLateRow } from "@/ui/data";
import { Avatar, CountUp } from "./ui";

/** Every page, grouped, Records first. Each page owns one color for its icon. */
const NAV = [
  { href: "/app/upload", label: "Upload records", icon: FilePlus2, group: "Records", c: "#0284c7" },
  { href: "/app/intake", label: "Record inbox", icon: Inbox, group: "Records", c: "#0d9488" },
  { href: "/app", label: "Worklist", icon: ListChecks, group: "Follow-ups", c: "#059669" },
  { href: "/app/today", label: "Today", icon: Sun, group: "Follow-ups", c: "#d97706" },
  { href: "/app/loops", label: "Open loops", icon: RefreshCcw, group: "Follow-ups", c: "#2563eb" },
  { href: "/app/results", label: "Results", icon: FlaskConical, group: "Follow-ups", c: "#1f6f67" },
  { href: "/app/patients", label: "Patients", icon: Users, group: "Patients", c: "#7c3aed" },
  { href: "/app/patient-view", label: "Patient view", icon: Smartphone, group: "Patients", c: "#64748b" },
  { href: "/app/scan", label: "Lost Patients scan", icon: Radar, group: "Find gaps", c: "#ea580c" },
  { href: "/app/visit", label: "Visit mode", icon: Mic, group: "Find gaps", c: "#db2777" },
  { href: "/app/quality", label: "Quality", icon: ShieldCheck, group: "System", c: "#16a34a" },
  { href: "/app/integrations", label: "Integrations", icon: Cable, group: "System", c: "#4f46e5" },
  { href: "/app/rules", label: "Clinic rules", icon: SlidersHorizontal, group: "System", c: "#4f46e5" },
];
const pageOf = (path: string) => NAV.find((n) => (n.href === "/app" ? path === "/app" : path.startsWith(n.href)));

const ACTOR_KEY = "carethread.actor";
const FIRST_RUN_KEY = "carethread.firstRun.v1";
/** Pages that make sense before any records are read. */
const BEFORE_RECORDS = new Set(["/app/upload", "/app/intake"]);

/**
 * The clinic as the sidebar sees it: empty until records are read, and "just built" for a few seconds
 * after the first case appears, so every page can light up with what one file produced.
 */
function useClinic() {
  const patients = useApi<{ id: string }[]>("/api/patients");
  const n = patients.data?.length;
  const prev = useRef<number | undefined>(undefined);
  const [justBuilt, setJustBuilt] = useState(false);
  useEffect(() => {
    if (n === undefined) return;
    const was = prev.current;
    prev.current = n;
    if (was === 0 && n > 0) {
      const on = setTimeout(() => setJustBuilt(true), 0);
      const off = setTimeout(() => setJustBuilt(false), 9000);
      return () => {
        clearTimeout(on);
        clearTimeout(off);
      };
    }
  }, [n]);
  return { empty: n === 0, justBuilt };
}

/**
 * A judge's first visit starts with an empty clinic on today's date and lands on Upload, so the first
 * thing they do is read records and watch CareThread build the cases. Runs once per browser; "Start over" repeats it.
 */
function FirstRun() {
  const { actor, bump } = useSession();
  const router = useRouter();
  const path = usePathname();
  const { empty } = useClinic();
  useEffect(() => {
    let first = false;
    try {
      first = !localStorage.getItem(FIRST_RUN_KEY);
      if (first) localStorage.setItem(FIRST_RUN_KEY, new Date().toISOString());
    } catch {
      /* private mode: behave like a returning visitor */
    }
    if (!first) return;
    apiPost("/api/demo/reset", actor, { cases: [] })
      .then(() => {
        bump();
        router.replace("/app/upload");
      })
      .catch(() => {});
    // once per browser
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (empty && path === "/app") router.replace("/app/upload");
  }, [empty, path, router]);
  return null;
}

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
  const session: Session = useMemo(() => ({ actor, setActor, version, bump, toast }), [actor, setActor, version, bump, toast]);

  return (
    <SessionContext.Provider value={session}>
      <div className="app-body min-h-screen text-[13px]">
        <Suspense>
          <Sidebar />
        </Suspense>
        <div className="lg:pl-[228px]">
          <TopBar />
          <main id="main" className="mx-auto w-full max-w-[1600px] px-4 pt-4 pb-16 sm:px-6">
            {children}
          </main>
        </div>
        <Suspense>
          <Tour />
          <FirstRun />
        </Suspense>
        <Toasts toasts={toasts} dismiss={(id) => setToasts((x) => x.filter((y) => y.id !== id))} />
      </div>
    </SessionContext.Provider>
  );
}

function TopBar() {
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
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[#f4f2ed]/90 backdrop-blur-md">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <div className="mx-auto flex h-12 max-w-[1600px] items-center gap-3 px-4 sm:px-5">
        <Link href="/" className="flex shrink-0 items-center gap-2 lg:hidden">
          <Logo />
          <span className="text-[14px] font-semibold tracking-tight">CareThread</span>
        </Link>
        <Suspense>
          <Crumb />
        </Suspense>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {clock && (
            <span className="hidden h-7 items-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 text-[11.5px] text-ink-2 xl:flex" title="Every patient date in the demo is measured from this day">
              <span className="live-dot" style={{ ["--c" as string]: "#16a34a" }} />
              <CalendarClock size={12} className="text-ink-3" />
              <span className="font-mono">{fmtDate(clock.now)}</span>
            </span>
          )}
          <button className="btn h-7" onClick={startTour} title="A 60-second guided tour" aria-label="Start the 60-second tour">
            <Play size={12} /> <span className="hidden md:inline">Tour</span>
          </button>
          <Notifications rows={wl.data ?? []} />
          <DemoMenu />
          <RoleSwitch current={current.actor} onPick={setActor} />
        </div>
      </div>
      <div className="border-t border-[var(--line)] px-2 py-1 lg:hidden">
        <Suspense>
          <Nav />
        </Suspense>
      </div>
    </header>
  );
}

const isActive = (href: string, path: string) => (href === "/app" ? path === "/app" : path.startsWith(href) || (href === "/app/patients" && path.startsWith("/app/cases")));

/** Phones and tablets: every page as an icon row that scrolls; the current one shows its name. */
function Nav() {
  const path = usePathname();
  const { empty, justBuilt } = useClinic();
  return (
    <nav className="scroll-thin flex min-w-0 items-center gap-0.5 overflow-x-auto" aria-label="Pages">
      {NAV.map((n, i) => {
        const active = isActive(n.href, path);
        const dim = empty && !BEFORE_RECORDS.has(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            ref={active ? (el) => el?.scrollIntoView({ inline: "center", block: "nearest" }) : undefined}
            title={dim ? `${n.label}: fills in after you read records` : n.label}
            style={justBuilt ? { animationDelay: `${i * 110}ms` } : undefined}
            className={`flex w-[62px] shrink-0 flex-col items-center gap-0.5 rounded-md px-1 py-1 text-[10px] leading-tight transition-[colors,opacity] duration-500 ${active ? "bg-[var(--surface-3)] font-semibold text-ink" : "text-ink-3 hover:bg-[var(--surface-2)]"} ${dim ? "opacity-35" : ""} ${justBuilt && !BEFORE_RECORDS.has(n.href) ? "ct-light" : ""} ${empty && n.href === "/app/upload" && !active ? "ct-ring" : ""}`}
          >
            <n.icon size={15} strokeWidth={1.75} style={{ color: n.c }} />
            <span className="w-full truncate text-center">{n.label.replace("Lost Patients scan", "Scan").replace("Upload records", "Upload").replace("Record inbox", "Inbox").replace("Patient view", "Portal").replace("Clinic rules", "Rules").replace("Integrations", "Connect")}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Group > page breadcrumb; case pages read Patients > Patient case. */
function Crumb() {
  const path = usePathname();
  const n = pageOf(path);
  const group = n?.group ?? (path.startsWith("/app/cases") ? "Patients" : "");
  const label = n?.label ?? (path.startsWith("/app/cases") ? "Patient case" : "");
  if (!label) return null;
  return (
    <div key={path} className="stage-in hidden min-w-0 items-center gap-1.5 text-[13px] lg:flex">
      <span className="text-ink-3">{group}</span>
      <ChevronRight size={13} className="text-ink-4" />
      <span className="crumb-title truncate">{label}</span>
    </div>
  );
}

/** The graphite left rail: every page, grouped, with live counts. */
function Sidebar() {
  const path = usePathname();
  const { empty, justBuilt } = useClinic();
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const inbox = useApi<{ id: string }[]>("/api/documents");
  const open = (wl.data ?? []).filter((r) => !r.categories.includes("resolved"));
  const late = open.filter(isLateRow).length;
  const counts: Record<string, { n: number; hot?: boolean } | undefined> = {
    "/app": wl.data ? { n: open.length } : undefined,
    "/app/today": wl.data ? { n: Math.min(5, open.length) } : undefined,
    "/app/intake": inbox.data?.length ? { n: inbox.data.length, hot: true } : undefined,
  };
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-[228px] flex-col bg-[#16171a] text-[#e4e2dd] lg:flex border-r border-black/20">
      <Link href="/" className="flex h-12 shrink-0 items-center gap-2.5 px-4">
        <Logo />
        <span className="font-serif text-[19px] leading-none tracking-tight text-white">CareThread</span>
      </Link>
      <div className="mx-3 mb-1 rounded-lg border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.035)] p-2.5">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-medium text-[#a19f9a]">Unfinished follow-ups</span>
          {late > 0 && <span className="rounded-full bg-[#a8323e] px-1.5 text-[10.5px] font-semibold text-white">{late} late</span>}
        </div>
        <div className="mt-0.5 font-serif text-[28px] leading-tight text-white tabular-nums">{wl.data ? <CountUp value={open.length} /> : "—"}</div>
        <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
          <span className="bar-grow bg-[#c46a72]" style={{ width: `${open.length ? (late / open.length) * 100 : 0}%` }} />
          <span className="bar-grow bg-[#c9a25e]" style={{ width: `${open.length ? (open.filter((r) => r.due.state === "due").length / open.length) * 100 : 0}%`, animationDelay: ".1s" }} />
          <span className="bar-grow bg-[#7fa9a2]" style={{ width: `${open.length ? (open.filter((r) => r.due.state !== "due" && r.due.state !== "overdue").length / open.length) * 100 : 0}%`, animationDelay: ".2s" }} />
        </div>
      </div>
      <nav className="scroll-thin flex-1 overflow-y-auto px-2 pb-3" aria-label="Workspace">
        {groups.map((g) => (
          <div key={g} className="mt-2.5">
            <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-[#7d7b77] uppercase">{g}</div>
            {NAV.filter((n) => n.group === g).map((n) => {
              const active = isActive(n.href, path);
              const ct = counts[n.href];
              const k = NAV.indexOf(n);
              const dim = empty && !BEFORE_RECORDS.has(n.href);
              const lit = justBuilt && !BEFORE_RECORDS.has(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  title={dim ? "Fills in after you read records" : undefined}
                  style={lit ? { animationDelay: `${k * 110}ms` } : undefined}
                  className={`group relative flex h-[30px] items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-[colors,opacity] duration-500 ${active ? "bg-[rgba(255,255,255,0.08)] font-medium text-white" : "text-[#c9c6c0] hover:bg-[rgba(255,255,255,0.045)] hover:text-white"} ${dim ? "opacity-35" : ""} ${lit ? "ct-light" : ""}`}
                >
                  {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-[#c9a25e]" />}
                  <n.icon size={14} strokeWidth={1.75} className={`shrink-0 transition-[transform,color] group-hover:scale-110 ${active ? "text-[#c9a25e]" : "text-[#8f8c86] group-hover:text-[#e4e2dd]"}`} />
                  {n.label}
                  {empty && n.href === "/app/upload" && <span className="ct-ring ml-auto rounded-full bg-[#1f6f67] px-1.5 text-[10px] font-semibold text-white">Start here</span>}
                  {lit && !ct && <span className="ct-new ml-auto h-1.5 w-1.5 rounded-full bg-[#c9a25e]" style={{ animationDelay: `${k * 110 + 300}ms` }} />}
                  {ct && <span className={`ml-auto rounded-full px-1.5 text-[11px] tabular-nums ${ct.hot ? "bg-[#a8323e] text-white" : "text-[#8f8c86]"} ${lit ? "ct-new" : ""}`} style={lit ? { animationDelay: `${k * 110 + 300}ms` } : undefined}>{ct.n}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#c9a25e" />
      <path d="M7 19c3.5-8 7-8 9.5-3.2S23 21 25.5 13" stroke="#16171a" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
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
  const router = useRouter();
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
      <button className="btn h-8" aria-label="Test tools: move the clock, add a document, start over" title="Test tools: move the clock, add a document, start over" aria-expanded={open} onClick={() => setOpen(!open)}>
        <FlaskConical size={13} className="text-amber" /> <span className="hidden sm:inline">Test tools</span>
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
                    if (which === "empty") void go("empty", () => apiPost("/api/demo/reset", actor, { cases: [] }), "Empty clinic. Read the clinic batch to start.").then(() => router.push("/app/upload"));
                    else if (which === "main") void go("main", () => apiPost("/api/demo/reset", actor, { cases: ["rosa-delgado", "daniel-okafor", "spoken-promise"] }), "Reset to the main demo (Rosa, Daniel, Dennis)");
                    else void go("all", () => apiPost("/api/demo/reset", actor, { cases: "all" }), "Loaded the full clinic: 25 patients");
                  }}
                >
                  <RotateCcw size={12} /> Erase and reset
                </button>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <button className="btn btn-primary col-span-2 justify-center" disabled={!!busy} onClick={() => setConfirm("empty")}>
              <RotateCcw size={12} /> Start over: empty clinic
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => setConfirm("all")}>
              <RotateCcw size={12} /> Full clinic · 25
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => setConfirm("main")}>
              <RotateCcw size={12} /> Main 3 only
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
