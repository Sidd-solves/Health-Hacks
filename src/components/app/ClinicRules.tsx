"use client";
/**
 * Clinic rules: the engine's real thresholds, each with a "try another value" slider that previews,
 * on this clinic's live data, how many follow-ups that value would flag. Preview only: the engine keeps
 * running on the values shown as "In use" (changing them is a reviewed code change, by design).
 */
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AlarmClock, BookOpen, FlaskConical, Lock, Megaphone, Scale, SlidersHorizontal } from "lucide-react";
import type { CaseState } from "@/shared/types";
import { relDays } from "@/ui/labels";
import { CRITICAL_LIST } from "@/ui/clinical";
import { GUIDELINES } from "@/ui/guidelines";
import { dueWindow } from "@/ui/timing";
import { isClosed, lateness, orderLoops, useAllCases } from "@/ui/data";
import { Chip, Skeleton } from "./ui";

interface Config {
  missingResultDays: number;
  imagingResultDays: number;
  referralResultDays: number;
  inClinicDrawResultDays: number;
  spokenOrderGraceDays: number;
  singleDateGraceDays: number;
  dueSoonDays: number;
  escalationAckDays: number;
  escalationCooldownDays: number;
  agendaItemWindowDays: number;
  transferStaleDays: number;
  matchAcceptThreshold: number;
  matchProposeThreshold: number;
  citationFuzzyThreshold: number;
  quiet: { allowEvidenceFoundWithoutReview: boolean; allowScheduledAppointmentLink: boolean; allowVerifiedFromDocumentedClinicianReview: boolean };
}

type Rule = { key: string; label: string; unit: string; value: number; min: number; max: number; preview?: (v: number) => number; previewWords?: string };

export function ClinicRules({ config: c }: { config: Config }) {
  const cases = useAllCases();
  const now = (cases?.values().next().value as CaseState | undefined)?.asOf ?? "2026-10-21T00:00:00.000Z";
  const loops = useMemo(() => (cases ? orderLoops(cases, now) : []), [cases, now]);
  const tasks = useMemo(() => (cases ? [...cases.values()].flatMap((s) => s.tasks.map((t) => ({ s, t }))) : []), [cases]);
  if (!cases) return <Skeleton className="h-[70vh]" />;

  const waitingOrders = (kind: (k?: string) => boolean) => (v: number) =>
    loops.filter((l) => l.source === "order" && l.status === "waiting" && kind(l.order.kind) && l.order.orderedAt && relDays(l.order.orderedAt, now) > v).length;
  const open = tasks.filter(({ t }) => !isClosed(t.outcome) && t.outcome !== "evidence_found" && t.outcome !== "awaiting_review");

  const deadlines: Rule[] = [
    { key: "lab", label: "Lab result expected within", unit: "days", value: c.missingResultDays, min: 3, max: 60, preview: waitingOrders((k) => !k || k === "test"), previewWords: "lab orders with nothing back" },
    { key: "img", label: "Imaging result expected within", unit: "days", value: c.imagingResultDays, min: 7, max: 90, preview: waitingOrders((k) => k === "imaging"), previewWords: "imaging orders with nothing back" },
    { key: "ref", label: "Consult note expected within", unit: "days", value: c.referralResultDays, min: 7, max: 90, preview: waitingOrders((k) => k === "referral" || k === "consult"), previewWords: "referrals with no consult note" },
    {
      key: "soon",
      label: "Show as due soon when the window starts within",
      unit: "days",
      value: c.dueSoonDays,
      min: 7,
      max: 90,
      preview: (v) => open.filter(({ t }) => {
        const w = dueWindow(t.due.timing);
        const d = w ? relDays(now, w.start) : null;
        return d !== null && d >= 0 && d <= v;
      }).length,
      previewWords: "follow-ups would show as due soon",
    },
    { key: "grace", label: "Grace after a single target date", unit: "days", value: c.singleDateGraceDays, min: 0, max: 60 },
    { key: "spoken", label: "Said in a visit, flag if not ordered after", unit: "days", value: c.spokenOrderGraceDays, min: 0, max: 14 },
    { key: "draw", label: "Lab drawn in clinic, result expected within", unit: "days", value: c.inClinicDrawResultDays, min: 1, max: 7 },
  ];
  const escalation: Rule[] = [
    {
      key: "lead",
      label: "Bring in clinical quality lead after",
      unit: "days late",
      value: 90,
      min: 14,
      max: 180,
      preview: (v) => open.filter(({ t }) => (lateness(t, now) ?? 0) > v).length,
      previewWords: "follow-ups would reach the quality lead",
    },
    {
      key: "agenda",
      label: "Add to a booked visit when it is within",
      unit: "days",
      value: c.agendaItemWindowDays,
      min: 7,
      max: 120,
      preview: (v) => open.filter(({ s }) => s.appointments.some((a) => a.status === "scheduled" && a.scheduledFor && a.scheduledFor > now && relDays(now, a.scheduledFor) <= v)).length,
      previewWords: "open follow-ups could ride along on a booked visit",
    },
    { key: "ack", label: "Next rung if nobody acknowledges within", unit: "days", value: c.escalationAckDays, min: 1, max: 30 },
    { key: "cool", label: "After someone rejects an escalation, wait", unit: "days", value: c.escalationCooldownDays, min: 1, max: 60 },
    { key: "transfer", label: "Unaccepted transfer goes to the supervisor after", unit: "days", value: c.transferStaleDays, min: 1, max: 14 },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <h1 className="text-[18px] font-semibold tracking-tight">Clinic rules</h1>
        <span className="sm:ml-auto">
          <Chip tone="sky">
            <SlidersHorizontal size={10} /> Sliders preview on live data · the engine keeps the values in use
          </Chip>
        </span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Section icon={<AlarmClock size={13} />} title="Deadlines" tone="var(--amber)">
            {deadlines.map((r, i) => (
              <RuleRow key={r.key} r={r} i={i} />
            ))}
          </Section>
          <Section icon={<Megaphone size={13} />} title="Escalation" tone="var(--orange)">
            {escalation.map((r, i) => (
              <RuleRow key={r.key} r={r} i={i} />
            ))}
          </Section>
        </div>

        <div className="flex flex-col gap-3">
          <Section icon={<Lock size={13} />} title="Safety locks" tone="var(--emerald)">
            {[
              ["Only a clinician can mark a follow-up complete", true],
              ["Reviewing a result never closes its follow-up", true],
              ["A scheduled, canceled or unrelated visit never counts as done", true],
              ["The patient's own word (\"it's booked\") is never proof", true],
              ["Nothing reaches a patient until a clinician approves the wording", true],
              ["A strong match may move a follow-up to \"proof to check\" without a person", c.quiet.allowEvidenceFoundWithoutReview],
              ["A signed note that documents review may close a follow-up", c.quiet.allowVerifiedFromDocumentedClinicianReview],
            ].map(([t, on], i) => (
              <div key={i} className="rise flex items-center gap-2 border-b border-[var(--line)] px-3 py-1.5 text-[12.5px] last:border-0" style={{ "--i": i } as CSSProperties}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: on ? "var(--emerald)" : "var(--ink-4)" }} />
                <span className="flex-1">{t as string}</span>
                <Chip tone={on ? "emerald" : "slate"}>{on ? "On" : "Off"}</Chip>
              </div>
            ))}
          </Section>

          <Section icon={<Scale size={13} />} title="Matching" tone="var(--teal)">
            <Meter label="Link a record automatically at" v={c.matchAcceptThreshold} />
            <Meter label="Ask a person to confirm between" v={c.matchProposeThreshold} hi={c.matchAcceptThreshold} />
            <Meter label="Quote must match the source at least" v={c.citationFuzzyThreshold} />
          </Section>

          <Section icon={<FlaskConical size={13} />} title="Critical values: call within 1 hour" tone="var(--rose)">
            <div className="grid grid-cols-2 gap-x-3 px-3 py-1.5">
              {CRITICAL_LIST.map((x) => (
                <div key={x.test} className="flex items-center justify-between gap-2 border-b border-[var(--line)] py-1 text-[12px]">
                  <span className="truncate text-ink-2">{x.test}</span>
                  <span className="mono shrink-0 text-[11px] text-[var(--rose)]">
                    {x.low !== undefined ? `≤${x.low}` : ""}
                    {x.low !== undefined && x.high !== undefined ? " · " : ""}
                    {x.high !== undefined ? `≥${x.high}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </Section>

          <Section icon={<BookOpen size={13} />} title="Guidelines shown for reference" tone="var(--sky)">
            {GUIDELINES.map((g, i) => (
              <div key={g.id} className="rise border-b border-[var(--line)] px-3 py-1.5 last:border-0" style={{ "--i": i } as CSSProperties}>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  {g.name} <span className="font-normal text-ink-4">{g.year}</span>
                </div>
                <div className="text-[11.5px] leading-snug text-ink-3">{g.rule}</div>
              </div>
            ))}
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ icon, title, tone, children }: { icon: ReactNode; title: string; tone: string; children: ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="card-head" style={{ boxShadow: `inset 3px 0 0 ${tone}` }}>
        <span style={{ color: tone }}>{icon}</span> {title}
      </div>
      <div>{children}</div>
    </section>
  );
}

function RuleRow({ r, i }: { r: Rule; i: number }) {
  const [v, setV] = useState(r.value);
  const now = r.preview?.(r.value);
  const next = r.preview?.(v);
  const changed = v !== r.value;
  return (
    <div className="rise grid grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-[var(--line)] px-3 py-2 last:border-0 sm:grid-cols-[minmax(0,1fr)_170px_64px]" style={{ "--i": i } as CSSProperties}>
      <div className="min-w-0">
        <div className="text-[12.5px]">{r.label}</div>
        {r.preview && (
          <div className="text-[11px] text-ink-3">
            <b className="tabular-nums" style={{ color: changed ? "var(--accent)" : "var(--ink-2)" }}>{next}</b> {r.previewWords}
            {changed && now !== undefined && next !== undefined && next !== now && (
              <span className="ml-1" style={{ color: next > now ? "var(--orange)" : "var(--emerald)" }}>
                ({next > now ? "+" : ""}
                {next - now} vs. in use)
              </span>
            )}
          </div>
        )}
      </div>
      <input
        type="range"
        min={r.min}
        max={r.max}
        value={v}
        onChange={(e) => setV(Number(e.target.value))}
        className="w-full"
        style={{ accentColor: "var(--accent)" }}
        aria-label={r.label}
      />
      <div className="flex items-baseline justify-end gap-1">
        <span className="stat-num text-[18px] tabular-nums" style={{ color: changed ? "var(--accent)" : "var(--ink)" }}>
          {v}
        </span>
        <span className="text-[10.5px] text-ink-3">{r.unit.replace(" late", "")}</span>
        {changed && (
          <button className="ml-1 text-[10.5px] text-ink-4 hover:text-ink" onClick={() => setV(r.value)} title={`In use: ${r.value}`}>
            ↺
          </button>
        )}
      </div>
    </div>
  );
}

function Meter({ label, v, hi }: { label: string; v: number; hi?: number }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_120px_70px] items-center gap-3 border-b border-[var(--line)] px-3 py-2 text-[12.5px] last:border-0">
      <span className="text-ink-2">{label}</span>
      <span className="relative h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
        <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-[var(--teal)]" style={{ width: `${((hi ?? v) - (hi ? v : 0)) * 100}%`, left: hi ? `${v * 100}%` : 0 }} />
      </span>
      <span className="mono text-right text-[11.5px]">{hi ? `${Math.round(v * 100)}–${Math.round(hi * 100)}%` : `${Math.round(v * 100)}%`}</span>
    </div>
  );
}
