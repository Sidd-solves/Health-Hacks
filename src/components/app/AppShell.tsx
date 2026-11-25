"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarClock, FastForward, FlaskConical, Gauge, HeartHandshake, Inbox, ListChecks, RotateCcw, Sparkles, Users, X, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import type { Actor } from "@/shared/types";
import { STAFF, SessionContext, apiGet, apiPost, useApi, useSession, type Session } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Avatar, Dropdown } from "./ui";

const NAV = [
  { href: "/app", label: "Worklist", icon: ListChecks, color: "var(--amber)" },
  { href: "/app/patients", label: "Patients", icon: Users, color: "var(--violet)" },
  { href: "/app/intake", label: "Intake", icon: Inbox, color: "var(--sky)" },
  { href: "/app/patient-view", label: "Patient view", icon: HeartHandshake, color: "var(--pink)" },
  { href: "/app/quality", label: "Quality", icon: Gauge, color: "var(--teal)" },
];

const ACTOR_KEY = "carethread.actor";

export function AppShell({ children }: { children: ReactNode }) {
  const [actor, setActorState] = useState<Actor>(STAFF[0].actor);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; tone: "ok" | "error" | "info"; text: string }[]>([]);

  useEffect(() => {
    // Restore the last chosen role after mount (storage is per-viewer convenience only).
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
      <div className="app-body relative flex min-h-screen overflow-x-clip text-[13px]">
        <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
          <div className="orb" style={{ width: 420, height: 420, right: -120, top: -160, background: "var(--violet)" }} />
          <div className="orb" style={{ width: 360, height: 360, left: 120, bottom: -200, background: "var(--teal)", animationDelay: "-6s" }} />
        </div>
        <Suspense fallback={<aside className="hidden w-[188px] shrink-0 md:block" />}>
          <Sidebar />
        </Suspense>
        <div className="relative z-10 flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="min-w-0 flex-1 px-4 pt-4 pb-32 md:px-5 md:pb-24">{children}</main>
        </div>
        <Suspense>
          <MobileNav />
        </Suspense>
        <SimulationDock />
        <Toasts toasts={toasts} dismiss={(id) => setToasts((x) => x.filter((y) => y.id !== id))} />
      </div>
    </SessionContext.Provider>
  );
}

function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sticky top-0 z-20 hidden h-screen w-[188px] shrink-0 flex-col border-r border-white/5 bg-[rgba(6,9,20,.55)] px-3 py-4 backdrop-blur-xl md:flex">
      <Link href="/" className="mb-6 flex items-center gap-2 px-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: "var(--brand)" }}>
          <Sparkles size={15} className="text-[#04121a]" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">CareThread</span>
      </Link>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((n, i) => {
          const active = n.href === "/app" ? path === "/app" : path.startsWith(n.href) || (n.href === "/app/patients" && path.startsWith("/app/cases"));
          const Icon = n.icon;
          return (
            <Link
              key={n.href}
              href={n.href}
              className="rise group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-ink-2 transition-colors hover:text-ink"
              style={{ "--i": i } as CSSProperties}
            >
              {active && <span className="fade absolute inset-0 rounded-lg" style={{ background: `color-mix(in oklab, ${n.color} 13%, transparent)`, boxShadow: `inset 2px 0 0 ${n.color}` }} />}
              <Icon size={16} style={{ color: n.color }} className="relative transition-transform group-hover:scale-110" />
              <span className={`relative ${active ? "font-semibold text-ink" : ""}`}>{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto rounded-xl border border-white/6 bg-white/[.02] p-3 text-[11px] leading-snug text-ink-3">
        <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber">
          <FlaskConical size={12} /> Fictional data
        </div>
        Every patient and record here is synthetic demo data. Not for clinical use.
      </div>
    </aside>
  );
}

function TopBar() {
  const { actor, setActor, version } = useSession();
  const [clock, setClock] = useState<{ now: string; simulated: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    apiGet<{ now: string; simulated: boolean }>("/api/demo/clock", actor)
      .then((c) => live && setClock(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [actor, version]);
  const current = STAFF.find((s) => actor.kind === "user" && s.actor.userId === actor.userId);
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-white/5 bg-[rgba(6,9,20,.6)] px-5 backdrop-blur-xl">
      <div className="flex items-center gap-2 md:hidden">
        <Sparkles size={15} className="text-teal" />
        <span className="hidden font-semibold sm:inline">CareThread</span>
      </div>
      {clock && (
        <span key={clock.now} className="chip tick-in" style={{ "--c": "var(--amber)" } as CSSProperties} title="Simulated date: the demo clock can be moved forward">
          <CalendarClock size={12} />
          {fmtDate(clock.now)}
          {clock.simulated && <span className="hidden text-[10px] opacity-75 sm:inline">· simulated</span>}
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <span className="hidden text-[11px] text-ink-3 sm:inline">Acting as</span>
        <div className="w-[150px] sm:w-[190px]">
        <Dropdown
          value={current?.actor.userId ?? null}
          width="100%"
          align="right"
          options={STAFF.map((s) => ({
            value: s.actor.userId,
            label: s.actor.name,
            hint: s.actor.role[0].toUpperCase() + s.actor.role.slice(1),
            icon: <Avatar id={s.actor.userId} name={s.actor.name} size={20} />,
          }))}
          onChange={(id) => setActor(STAFF.find((s) => s.actor.userId === id)!.actor)}
        />
        </div>
      </div>
    </header>
  );
}

function SimulationDock() {
  const { actor, bump, toast } = useSession();
  const [open, setOpen] = useState(false);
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
    <div className="fixed right-4 bottom-[72px] z-40 flex flex-col items-end gap-2 md:bottom-4">
      {open && (
        <div className="panel slide-in w-[300px] p-3 shadow-2xl" style={{ background: "rgba(12,18,44,.94)" }}>
          <div className="mb-2 flex items-center gap-2">
            <FlaskConical size={13} className="text-amber" />
            <span className="text-[12px] font-semibold">Simulation controls</span>
            <span className="ml-auto text-[10px] text-ink-3">demo only</span>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {[1, 7, 30].map((d) => (
              <button key={d} className="btn justify-center" disabled={!!busy} onClick={() => go(`d${d}`, () => apiPost("/api/demo/advance-clock", actor, { days: d }), `Clock moved ${d} day${d > 1 ? "s" : ""} forward`)}>
                <FastForward size={12} className={busy === `d${d}` ? "animate-pulse" : ""} />+{d}d
              </button>
            ))}
          </div>
          <div className="mb-1.5 text-[11px] font-semibold text-ink-3 uppercase">Drop in a new document</div>
          <div className="scroll-thin mb-3 flex max-h-40 flex-col gap-1 overflow-auto">
            {(fixtures.data ?? []).map((f) => (
              <button
                key={f.fixtureId}
                disabled={!!busy}
                className="row-hover flex items-center gap-2 rounded-lg border border-white/5 px-2 py-1.5 text-left"
                onClick={() => go(f.fixtureId, () => apiPost("/api/demo/inject", actor, { fixtureId: f.fixtureId }), `${f.title} arrived; the pipeline ran on it`)}
              >
                <Avatar id={f.caseId} name={f.patient} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px]">{f.title}</span>
                  <span className="block truncate text-[10.5px] text-ink-3">{f.patient}</span>
                </span>
                {busy === f.fixtureId && <span className="pulse-dot" />}
              </button>
            ))}
            {fixtures.data?.length === 0 && <span className="text-[11px] text-ink-3">All fixtures have arrived.</span>}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button className="btn justify-center" disabled={!!busy} onClick={() => go("main", () => apiPost("/api/demo/reset", actor, {}), "Reset to the main demo (Rosa + Daniel)")}>
              <RotateCcw size={12} className={busy === "main" ? "animate-spin" : ""} /> Main demo
            </button>
            <button className="btn justify-center" disabled={!!busy} onClick={() => go("all", () => apiPost("/api/demo/reset", actor, { cases: "all" }), "Loaded all 24 fictional cases")}>
              <RotateCcw size={12} className={busy === "all" ? "animate-spin" : ""} /> All 24 cases
            </button>
          </div>
          {busy && <div className="mt-2 text-[11px] text-ink-3">Running the real pipeline…</div>}
        </div>
      )}
      <button className="btn h-9 rounded-full px-4 shadow-xl" style={{ background: "rgba(12,18,44,.9)" }} onClick={() => setOpen((o) => !o)}>
        <FlaskConical size={14} className="text-amber" /> Simulation
      </button>
    </div>
  );
}

function Toasts({ toasts, dismiss }: { toasts: { id: number; tone: "ok" | "error" | "info"; text: string }[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed top-14 right-4 z-50 flex w-[340px] flex-col gap-2">
      {toasts.map((t) => {
        const c = t.tone === "ok" ? "var(--emerald)" : t.tone === "error" ? "var(--rose)" : "var(--sky)";
        const Icon = t.tone === "ok" ? CheckCircle2 : t.tone === "error" ? AlertTriangle : Info;
        return (
          <div key={t.id} className="panel slide-in pointer-events-auto flex items-start gap-2.5 p-3 shadow-2xl" style={{ background: "rgba(12,18,44,.96)", borderColor: `color-mix(in oklab, ${c} 40%, transparent)` }}>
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

function MobileNav() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-white/8 bg-[rgba(6,9,20,.9)] px-1 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden">
      {NAV.map((n) => {
        const active = n.href === "/app" ? path === "/app" : path.startsWith(n.href) || (n.href === "/app/patients" && path.startsWith("/app/cases"));
        const Icon = n.icon;
        return (
          <Link key={n.href} href={n.href} className="flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px]" style={{ color: active ? n.color : "var(--ink-3)" }}>
            <Icon size={18} className={active ? "scale-110 transition-transform" : "transition-transform"} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
