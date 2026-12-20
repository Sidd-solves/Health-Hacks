"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, CalendarClock, CheckCheck, MessageSquareWarning, Repeat2, ShieldCheck } from "lucide-react";
import type { WorklistRow } from "@/shared/types";
import { useAllCases, lateness } from "@/ui/data";
import { BARRIER, TONE_VAR, type Tone } from "@/ui/labels";

interface Note {
  id: string;
  tone: Tone;
  icon: typeof Bell;
  title: string;
  detail: string;
  href: string;
}

const KEY = "ct-seen-notes";
const readSeen = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return new Set();
  }
};

/** In-app digest of what changed for the team. Nothing is emailed or texted; it only lists what to look at. */
export function Notifications({ rows }: { rows: WorklistRow[] }) {
  const cases = useAllCases();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setSeen(readSeen()), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  const now = cases ? ([...cases.values()][0]?.asOf ?? "") : "";
  const notes: Note[] = [];
  const live = rows.filter((r) => !r.categories.includes("resolved"));
  const soon = now ? live.filter((r) => r.due.state !== "overdue" && (lateness(r, now) ?? -99) > -7) : [];
  if (soon.length) notes.push({ id: `soon-${soon.map((r) => r.taskId).join()}`, tone: "amber", icon: CalendarClock, title: `${soon.length} follow-up${soon.length > 1 ? "s" : ""} go overdue this week`, detail: soon.slice(0, 3).map((r) => `${r.patientName.split(" ")[0]}: ${r.title}`).join(" · "), href: "/app" });
  for (const s of cases?.values() ?? []) {
    for (const b of s.barriers.filter((x) => x.provenance === "patient_reported" && x.status !== "addressed")) {
      const t = s.tasks.find((x) => x.id === b.taskId);
      notes.push({ id: `pb-${b.id}`, tone: "violet", icon: MessageSquareWarning, title: `${s.patient.name.split(" ")[0]} reported a barrier`, detail: `${BARRIER[b.kind]} · ${t?.title ?? ""}`, href: `/app/cases/${s.patient.id}${t ? `?task=${t.id}` : ""}` });
    }
  }
  const verify = live.filter((r) => r.categories.includes("evidence_to_verify"));
  if (verify.length) notes.push({ id: `ev-${verify.map((r) => r.taskId).join()}`, tone: "teal", icon: ShieldCheck, title: `Completion evidence found for ${verify.length}`, detail: "A clinician can verify and close them", href: "/app" });
  const transfers = live.filter((r) => r.categories.includes("transfer_pending"));
  if (transfers.length) notes.push({ id: `tr-${transfers.map((r) => r.taskId).join()}`, tone: "sky", icon: Repeat2, title: `${transfers.length} handoff${transfers.length > 1 ? "s" : ""} not accepted yet`, detail: transfers.map((r) => r.title).slice(0, 2).join(" · "), href: "/app" });

  const unread = notes.filter((n) => !seen.has(n.id)).length;
  const markAll = () => {
    const next = new Set([...seen, ...notes.map((n) => n.id)]);
    setSeen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]));
    } catch {}
  };

  return (
    <div className="relative" ref={box}>
      <button className="btn relative h-8 w-8 justify-center p-0" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bell size={14} className={unread ? "bell-ring" : ""} />
        {unread > 0 && <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold text-white">{unread}</span>}
      </button>
      {open && (
        <div className="fade-up absolute right-0 z-50 mt-1.5 w-[340px] max-w-[calc(100vw-24px)] overflow-hidden rounded-lg border border-[var(--line)] bg-white shadow-lg" role="dialog" aria-label="Notifications">
          <div className="flex items-center border-b border-[var(--line)] px-3 py-2 text-[13px] font-semibold">
            This week
            {notes.length > 0 && (
              <button onClick={markAll} className="ml-auto flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline">
                <CheckCheck size={12} /> Mark all read
              </button>
            )}
          </div>
          <div className="scroll-thin max-h-[60vh] overflow-auto">
            {!cases && <div className="p-3 text-[12px] text-ink-3">Checking every case…</div>}
            {cases && notes.length === 0 && (
              <div className="p-5 text-center text-[12.5px] text-ink-3">
                <CheckCheck size={18} className="mx-auto mb-1 text-emerald" /> You&apos;re all caught up.
              </div>
            )}
            {notes.map((n) => (
              <Link key={n.id} href={n.href} onClick={() => setOpen(false)} className="flex gap-2.5 border-b border-[var(--line)] px-3 py-2.5 last:border-0 hover:bg-[var(--surface-2)]">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${TONE_VAR[n.tone]} 12%, white)`, color: TONE_VAR[n.tone] }}>
                  <n.icon size={13} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                    {n.title}
                    {!seen.has(n.id) && <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-label="unread" />}
                  </span>
                  <span className="line-clamp-2 block text-[11.5px] text-ink-3">{n.detail}</span>
                </span>
              </Link>
            ))}
          </div>
          <div className="border-t border-[var(--line)] bg-[var(--surface-2)] px-3 py-1.5 text-[10.5px] text-ink-4">Shown in the app only. Nothing is emailed or texted.</div>
        </div>
      )}
    </div>
  );
}
