"use client";
import { Notifications } from "./Notifications";
import { Tour, startTour } from "./Tour";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, FastForward, FlaskConical, Info, Play, RotateCcw, X } from "lucide-react";
import type { Actor, WorklistRow } from "@/shared/types";
import { STAFF, SessionContext, apiGet, apiPost, useApi, useSession, type Session } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Avatar } from "./ui";

const NAV = [
  { href: "/app/today", label: "Today" },
  { href: "/app", label: "Worklist" },
  { href: "/app/scan", label: "Scan" },
  { href: "/app/visit", label: "Visit mode" },
  { href: "/app/loops", label: "Open loops" },
  { href: "/app/patients", label: "Patients" },
  { href: "/app/intake", label: "Intake" },
  { href: "/app/patient-view", label: "Patient view" },
  { href: "/app/quality", label: "Quality" },
  { href: "/app/integrations", label: "Integrations" },
];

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
  const session: Session = useMemo(() => ({ actor, setActor, version, bump, toast }), [actor, setActor, version, bump, toast]);

  return (
    <SessionContext.Provider value={session}>
      <div className="app-body min-h-screen text-[13px]">
        <TopBar />
        <main id="main" className="mx-auto w-full max-w-[1680px] px-4 pt-3 pb-16 sm:px-5">{children}</main>
        <Suspense>
          <Tour />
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
  const open = (wl.data ?? []).filter((r) => !r.categories.includes("resolved")).length;
  const current = STAFF.find((s) => actor.kind === "user" && s.actor.userId === actor.userId) ?? STAFF[0];
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-white/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <div className="mx-auto flex min-h-12 max-w-[1680px] flex-wrap items-center gap-x-4 px-4 sm:px-5 xl:h-12 xl:flex-nowrap">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <svg width="20" height="20" viewBox="0 0 32 32" fill="none" aria-hidden>
            <rect width="32" height="32" rx="7" fill="#0f172a" />
            <path d="M7 19c3.5-8 7-8 9.5-3.2S23 21 25.5 13" stroke="#60a5fa" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <span className="text-[14px] font-semibold tracking-tight">CareThread</span>
        </Link>
        {wl.data && (
          <span className="badge hidden sm:inline-flex" style={{ "--c": "var(--rose)" } as CSSProperties}>
            {open} open follow-ups
          </span>
        )}
        <div className="order-last -mx-4 w-[calc(100%+2rem)] border-t border-[var(--line)] px-3 py-1 [mask-image:linear-gradient(to_right,black_82%,transparent)] xl:[mask-image:none] xl:order-none xl:mx-0 xl:w-auto xl:min-w-0 xl:border-0 xl:p-0">
          <Suspense>
            <Nav />
          </Suspense>
        </div>
        <div className="ml-auto flex h-12 shrink-0 items-center gap-2">
          {clock && (
            <span className="hidden items-center gap-1.5 text-[12px] text-ink-3 2xl:flex" title="Every patient date in the demo is measured from this simulated day">
              <CalendarClock size={13} /> Demo date {fmtDate(clock.now)}
            </span>
          )}
          <button className="btn h-8" onClick={startTour} title="A 60-second guided tour" aria-label="Start the 60-second tour">
            <Play size={12} /> <span className="hidden md:inline">Tour</span>
          </button>
          <Notifications rows={wl.data ?? []} />
          <DemoMenu />
          <RoleSwitch current={current.actor} onPick={setActor} />
        </div>
      </div>
    </header>
  );
}

const MORE = new Set(["/app/loops", "/app/intake", "/app/quality", "/app/integrations"]);
const isActive = (href: string, path: string) => (href === "/app" ? path === "/app" : path.startsWith(href) || (href === "/app/patients" && path.startsWith("/app/cases")));

function Nav() {
  const path = usePathname();
  const { open, setOpen, ref } = usePopover();
  const link = (n: (typeof NAV)[number], extra = "") => {
    const active = isActive(n.href, path);
    return (
      <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={`relative shrink-0 rounded-md px-2 py-1.5 text-[13px] transition-colors ${active ? "font-semibold text-ink" : "text-ink-3 hover:bg-[var(--surface-3)] hover:text-ink"} ${extra}`}>
        {n.label}
        {active && <span className="absolute inset-x-2.5 -bottom-[5px] h-[2px] rounded-full bg-[var(--accent)] xl:-bottom-[9px]" />}
      </Link>
    );
  };
  const moreActive = NAV.some((n) => MORE.has(n.href) && isActive(n.href, path));
  return (
    <nav className="scroll-thin flex min-w-0 items-center gap-0.5 overflow-x-auto xl:overflow-visible">
      {NAV.map((n) => link(n, MORE.has(n.href) ? "xl:hidden" : ""))}
      <div ref={ref} className="relative hidden xl:block">
        <button
          className={`relative flex items-center gap-1 rounded-md px-2 py-1.5 text-[13px] transition-colors ${moreActive ? "font-semibold text-ink" : "text-ink-3 hover:bg-[var(--surface-3)] hover:text-ink"}`}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen(!open)}
        >
          More <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} />
          {moreActive && <span className="absolute inset-x-2.5 -bottom-[9px] h-[2px] rounded-full bg-[var(--accent)]" />}
        </button>
        {open && (
          <div role="menu" className="fade-up absolute left-0 z-50 mt-2 w-[190px] rounded-lg border border-[var(--line)] bg-white p-1 shadow-lg" onClick={() => setOpen(false)}>
            {NAV.filter((n) => MORE.has(n.href)).map((n) => (
              <Link key={n.href} role="menuitem" href={n.href} className={`block rounded-md px-2.5 py-1.5 text-[13px] hover:bg-[var(--surface-2)] ${isActive(n.href, path) ? "font-semibold text-ink" : "text-ink-2"}`}>
                {n.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </nav>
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
      <button className="btn h-8" onClick={() => setOpen(!open)}>
        <FlaskConical size={13} className="text-amber" /> <span className="hidden sm:inline">Demo</span>
      </button>
      {open && (
        <div className="card fade absolute right-0 z-50 mt-1 w-[320px] p-3 shadow-lg">
          <div className="eyebrow mb-1.5">Move the simulated clock</div>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {[1, 7, 30].map((d) => (
              <button key={d} className="btn justify-center" disabled={!!busy} onClick={() => go(`d${d}`, () => apiPost("/api/demo/advance-clock", actor, { days: d }), `Clock moved ${d} day${d > 1 ? "s" : ""} forward`)}>
                <FastForward size={12} /> +{d}d
              </button>
            ))}
          </div>
          <div className="eyebrow mb-1.5">A new document arrives</div>
          <div className="scroll-thin mb-3 flex max-h-44 flex-col gap-1 overflow-auto">
            {(fixtures.data ?? []).map((f) => (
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
          <div className="grid grid-cols-2 gap-1.5">
            <button className="btn justify-center" disabled={!!busy} onClick={() => go("main", () => apiPost("/api/demo/reset", actor, {}), "Reset to the main demo (Rosa + Daniel)")}>
              <RotateCcw size={12} /> Main demo
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => go("all", () => apiPost("/api/demo/reset", actor, { cases: "all" }), "Loaded all 24 fictional cases")}>
              <RotateCcw size={12} /> All 24 cases
            </button>
          </div>
          <p className="mt-2.5 text-[11px] leading-snug text-ink-3">{busy ? "Running the real pipeline…" : "Simulation only. All patients and records are fictional."}</p>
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
