"use client";
/**
 * Results inbox: every result across the clinic, shown beside the question it was ordered to answer.
 * Urgency tiers come from plain rules (critical-value list, recommendation window, report wording),
 * never from a model's guess. Reviewing a result never closes its follow-up.
 */
import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { AlertOctagon, ArrowRight, CheckCheck, Clock3, FileSearch, FlaskConical, Lightbulb, Quote, ShieldCheck, Sparkles } from "lucide-react";
import type { CaseState, Finding, Result, Task } from "@/shared/types";
import { fmtDate, OUTCOME, relDays, type Tone } from "@/ui/labels";
import { criticalFlag, rangeFlag } from "@/ui/clinical";
import { dueWindow, timingWords } from "@/ui/timing";
import { useAllCases } from "@/ui/data";
import { apiPost, useAction } from "@/ui/api";
import { Avatar, Chip, Segmented, Skeleton } from "./ui";
import { GuidelineCard } from "./case/FollowUpExtras";

type Tier = "critical" | "soon" | "followup" | "abnormal" | "routine";
const TIERS: { k: Tier; label: string; tone: Tone; hint: string }[] = [
  { k: "critical", label: "Critical value", tone: "rose", hint: "call within 1 hour" },
  { k: "soon", label: "Act within weeks", tone: "orange", hint: "suspicious wording or a short window" },
  { k: "followup", label: "Follow-up recommended", tone: "amber", hint: "the report asks for a next step" },
  { k: "abnormal", label: "Out of range", tone: "teal", hint: "outside the report's own range" },
  { k: "routine", label: "No action stated", tone: "slate", hint: "normal or nothing asked" },
];
const SUSPICIOUS = /\b(?:suspicious|highly suspicious|malignan|TR5|TI-?RADS 5|BI-?RADS ?(?:4|5)|LI-?RADS ?(?:4|5))\b/i;

interface Row {
  s: CaseState;
  r: Result;
  title: string;
  at?: string;
  tier: Tier;
  why: string[];
  flags: { name: string; value: string; unit?: string; range?: string; flag: "L" | "H" | null; critical: boolean }[];
  findings: Finding[];
  tasks: Task[];
  reason?: string;
  concerns: string[];
  quote?: string;
}

function build(s: CaseState): Row[] {
  return s.results.map((r) => {
    const doc = s.documents.find((d) => d.id === r.documentId);
    const order = r.orderId ? s.orders.find((o) => o.id === r.orderId) : undefined;
    const concerns = s.concerns.filter((c) => order?.concernIds.includes(c.id));
    const flags = (r.values ?? []).map((v) => ({ name: v.name, value: v.value, unit: v.unit, range: v.refRange, flag: rangeFlag(v.value, v.refRange), critical: criticalFlag(v.name, v.value) }));
    const findings = s.findings.filter((f) => f.resultId === r.id);
    const tasks = s.tasks.filter((t) => (t.recommendationOf && findings.some((f) => f.id === t.recommendationOf)) || (r.orderId && t.orderId === r.orderId));
    const at = doc?.occurredAt;
    const soonWindow = findings.some((f) => {
      const w = f.recommendation ? dueWindow(f.recommendation.timing) : null;
      return !!(w && at && relDays(at, w.end) <= 56);
    });
    const why: string[] = [];
    if (flags.some((f) => f.critical)) why.push(`${flags.filter((f) => f.critical).map((f) => f.name).join(", ")} past the critical-call limit`);
    if (findings.some((f) => SUSPICIOUS.test(f.description))) why.push("the report uses suspicious wording");
    if (soonWindow) why.push("the recommended window is 8 weeks or less");
    if (findings.some((f) => f.recommendation)) why.push("the report recommends a next step");
    if (flags.some((f) => f.flag)) why.push(`${flags.filter((f) => f.flag).length} value${flags.filter((f) => f.flag).length > 1 ? "s" : ""} outside the report's range`);
    const tier: Tier = flags.some((f) => f.critical)
      ? "critical"
      : findings.some((f) => SUSPICIOUS.test(f.description)) || soonWindow
        ? "soon"
        : findings.some((f) => f.recommendation)
          ? "followup"
          : flags.some((f) => f.flag)
            ? "abnormal"
            : "routine";
    return {
      s,
      r,
      title: doc?.title ?? r.summary.slice(0, 60),
      at,
      tier,
      why,
      flags,
      findings,
      tasks,
      reason: order?.reason,
      concerns: concerns.map((c) => c.label),
      quote: concerns[0]?.citations[0]?.quote ?? order?.citations[0]?.quote,
    };
  });
}

/** Plain reasons a result raised nothing (Aegis-style "why was this suppressed"). */
function quietReasons(x: Row): string[] {
  const out: string[] = [];
  for (const f of x.findings) {
    if (f.noFollowUpNeeded) out.push(`The report says no follow-up is needed for ${f.description.toLowerCase()}${f.citations[0] ? `: "${f.citations[0].quote.slice(0, 110)}"` : ""}.`);
    else if (f.alreadyAddressedBy) out.push(`Already addressed: ${f.alreadyAddressedBy.explanation}`);
    else if (f.previouslyDocumented) out.push(`${f.description} was already documented before, so it is not new.`);
  }
  if (!x.findings.some((f) => f.recommendation)) out.push("The report does not recommend any next step.");
  const ranged = x.flags.filter((f) => f.range);
  if (ranged.length && !ranged.some((f) => f.flag)) out.push(ranged.length === 1 ? "The one value with a stated range is inside it." : `All ${ranged.length} values with a stated range are inside it.`);
  if (x.flags.length && !ranged.length) out.push("The report states no reference ranges, so no value is flagged high or low.");
  if (x.tasks.length) out.push(`${x.tasks.length} related follow-up${x.tasks.length > 1 ? "s" : ""} already tracked elsewhere.`);
  return out;
}

const rank: Record<Tier, number> = { critical: 0, soon: 1, followup: 2, abnormal: 3, routine: 4 };

export function ResultsInbox() {
  const cases = useAllCases();
  const [view, setView] = useState<"review" | "all" | "done">("review");
  const [tier, setTier] = useState<Tier | "any">("any");
  const [pick, setPick] = useState<string | null>(null);
  const rows = useMemo(() => (cases ? [...cases.values()].flatMap(build) : []), [cases]);
  if (!cases) return <Skeleton className="h-[70vh]" />;
  const now = (cases.values().next().value as CaseState | undefined)?.asOf ?? new Date().toISOString();

  const scoped = rows.filter((x) => (view === "review" ? !x.r.reviewedBy : view === "done" ? !!x.r.reviewedBy : true));
  const shown = scoped.filter((x) => tier === "any" || x.tier === tier).sort((a, b) => rank[a.tier] - rank[b.tier] || (b.at ?? "").localeCompare(a.at ?? ""));
  const sel = shown.find((x) => x.r.id === pick) ?? shown[0];
  const count = (t: Tier) => scoped.filter((x) => x.tier === t).length;

  return (
    <div data-tour="results">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <h1 className="text-[18px] font-semibold tracking-tight">Results</h1>
        <div className="sm:ml-auto">
          <Segmented
            value={view}
            onChange={(v) => {
              setView(v);
              setPick(null);
            }}
            options={[
              { value: "review", label: `To review ${rows.filter((x) => !x.r.reviewedBy).length}` },
              { value: "done", label: `Reviewed ${rows.filter((x) => x.r.reviewedBy).length}` },
              { value: "all", label: `All ${rows.length}` },
            ]}
          />
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {TIERS.map((t, i) => {
          const n = count(t.k);
          const on = tier === t.k;
          return (
            <button
              key={t.k}
              onClick={() => setTier(on ? "any" : t.k)}
              className="rise card lift group relative overflow-hidden px-3 py-2.5 text-left"
              style={{ "--i": i, outline: on ? `1.5px solid var(--${t.tone === "slate" ? "line-2" : t.tone})` : undefined } as CSSProperties}
            >
              <div className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: `var(--${t.tone === "slate" ? "ink-4" : t.tone})` }} />
                {t.label}
              </div>
              <div className="stat-num text-[24px] leading-tight tabular-nums" style={{ color: n ? `var(--${t.tone === "slate" ? "ink-2" : t.tone})` : "var(--ink-4)" }}>
                {n}
              </div>
              <div className="truncate text-[10.5px] text-ink-4">{t.hint}</div>
              <div className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--surface-3)]">
                <div className="bar-grow h-full" style={{ width: `${scoped.length ? (n / scoped.length) * 100 : 0}%`, background: `var(--${t.tone === "slate" ? "ink-4" : t.tone})` }} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="card overflow-hidden">
          <div className="scroll-thin max-h-[calc(100vh-250px)] min-h-[300px] overflow-auto">
            {shown.map((x, i) => {
              const t = TIERS.find((q) => q.k === x.tier)!;
              const active = sel?.r.id === x.r.id;
              return (
                <button
                  key={x.r.id}
                  onClick={() => setPick(x.r.id)}
                  className="rise flex w-full items-center gap-2.5 border-b border-[var(--line)] px-3 py-2 text-left transition-colors hover:bg-[var(--surface-2)]"
                  style={{ "--i": Math.min(i, 14), background: active ? "var(--surface-2)" : undefined, boxShadow: active ? `inset 3px 0 0 var(--${t.tone === "slate" ? "line-2" : t.tone})` : undefined } as CSSProperties}
                >
                  <Avatar id={x.s.patient.id} name={x.s.patient.name} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-medium">{x.title}</span>
                    </span>
                    <span className="block truncate text-[11px] text-ink-3">
                      {x.s.patient.name} · {x.at ? fmtDate(x.at) : "date not stated"}
                      {x.reason ? ` · ordered for ${x.reason}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <Chip tone={t.tone}>{t.label}</Chip>
                    {!x.r.reviewedBy && x.at && <span className="text-[10.5px] tabular-nums text-ink-4">{Math.max(0, relDays(x.at, now))} d unreviewed</span>}
                  </span>
                </button>
              );
            })}
            {!shown.length && (
              <div className="grid h-[300px] place-items-center text-center text-[12.5px] text-ink-3">
                <span>
                  <CheckCheck size={20} className="mx-auto mb-1.5 text-[var(--emerald)]" />
                  Nothing here. Every result in this view has been read.
                </span>
              </div>
            )}
          </div>
        </div>
        {sel ? <Detail key={sel.r.id} x={sel} now={now} /> : <div className="card grid min-h-[300px] place-items-center text-[12.5px] text-ink-3">Pick a result</div>}
      </div>
    </div>
  );
}

function Detail({ x, now }: { x: Row; now: string }) {
  const { run, busy } = useAction();
  const t = TIERS.find((q) => q.k === x.tier)!;
  const tone = `var(--${t.tone === "slate" ? "ink-3" : t.tone})`;
  return (
    <div className="card fade flex min-h-[300px] flex-col gap-3 p-3.5">
      <div className="flex items-start gap-2.5">
        <Avatar id={x.s.patient.id} name={x.s.patient.name} size={30} />
        <div className="min-w-0 flex-1">
          <div className="crumb-title truncate">{x.title}</div>
          <div className="text-[11.5px] text-ink-3">
            {x.s.patient.name} · {x.at ? fmtDate(x.at) : "date not stated"}
            {!x.r.reviewedBy && x.at ? ` · waiting ${Math.max(0, relDays(x.at, now))} days for a clinician` : ""}
          </div>
        </div>
        <Chip tone={t.tone}>{t.label}</Chip>
      </div>

      {x.tier !== "routine" && (
        <div className="flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12px]" style={{ background: `color-mix(in oklab, ${tone} 8%, #fff)`, color: tone }}>
          {x.tier === "critical" ? <AlertOctagon size={14} className="mt-px shrink-0" /> : <Clock3 size={14} className="mt-px shrink-0" />}
          <span>
            <b>{x.tier === "critical" ? "Call the ordering clinician within 1 hour." : t.hint[0].toUpperCase() + t.hint.slice(1) + "."}</b> Why: {x.why.join("; ")}.
          </span>
        </div>
      )}

      {x.tier === "routine" && (
        <div className="rounded-lg bg-[var(--surface-2)] px-2.5 py-2 text-[12px]">
          <div className="mb-0.5 flex items-center gap-1.5 font-semibold">
            <ShieldCheck size={13} className="text-[var(--emerald)]" /> Why there is no alert
          </div>
          <ul className="list-disc pl-5 text-ink-2">
            {quietReasons(x).map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-2.5 md:grid-cols-2">
        <div className="rounded-lg border border-[var(--line)] p-2.5" style={{ boxShadow: "inset 3px 0 0 var(--violet)" }}>
          <div className="eyebrow mb-1 flex items-center gap-1" style={{ color: "var(--violet)" }}>
            <Lightbulb size={11} /> Why it was ordered
          </div>
          {x.concerns.length > 0 && <div className="mb-1 flex flex-wrap gap-1">{x.concerns.map((c) => <Chip key={c} tone="violet">{c}</Chip>)}</div>}
          <div className="text-[12.5px]">{x.reason ?? <span className="text-ink-3">Reason not documented with the order</span>}</div>
          {x.quote && (
            <div className="mt-1.5 flex gap-1.5 text-[11.5px] italic text-ink-3">
              <Quote size={11} className="mt-0.5 shrink-0" />
              <span className="line-clamp-3">{x.quote}</span>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-[var(--line)] p-2.5" style={{ boxShadow: "inset 3px 0 0 var(--teal)" }}>
          <div className="eyebrow mb-1 flex items-center gap-1" style={{ color: "var(--teal)" }}>
            <FlaskConical size={11} /> What came back
          </div>
          <div className="line-clamp-4 text-[12.5px]">{x.r.clinicianInterpretation?.text ?? x.r.summary}</div>
        </div>
      </div>

      {x.flags.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-[var(--line)]">
          <table className="tbl">
            <thead>
              <tr>
                <th>Measured</th>
                <th className="w-[120px]">Value</th>
                <th className="hidden w-[120px] sm:table-cell">Report range</th>
              </tr>
            </thead>
            <tbody>
              {x.flags.slice(0, 8).map((f, i) => (
                <tr key={i} className="!cursor-default">
                  <td className="max-w-0 truncate">{f.name}</td>
                  <td className="tabular-nums">
                    <span style={{ color: f.critical ? "var(--rose)" : f.flag ? "var(--teal)" : undefined, fontWeight: f.flag || f.critical ? 600 : undefined }}>
                      {f.value} {f.unit && !f.value.endsWith(f.unit) ? f.unit : ""}
                    </span>
                    {f.critical ? <Chip tone="rose">Critical</Chip> : f.flag ? <span className="ml-1 text-[10.5px] font-bold text-[var(--teal)]">{f.flag}</span> : null}
                  </td>
                  <td className="hidden text-ink-3 sm:table-cell">{f.range ?? "not stated"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {x.findings.length > 0 && (
        <div>
          <div className="eyebrow mb-1 flex items-center gap-1">
            <FileSearch size={11} /> Findings in the report
          </div>
          <ul className="flex flex-col gap-1.5">
            {x.findings.map((f) => (
              <li key={f.id} className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{f.description}</span>
                  {f.incidental && <Chip tone="violet">Unexpected</Chip>}
                  {f.noFollowUpNeeded && <Chip tone="emerald">Report says no follow-up</Chip>}
                </div>
                {f.recommendation && (
                  <div className="mt-0.5 text-[11.5px] text-ink-3">
                    <b className="text-ink-2">Recommends:</b> {f.recommendation.text} · <span className="text-[var(--amber)]">{timingWords(f.recommendation.timing)}</span>
                  </div>
                )}
                {f.recommendation && (
                  <div className="mt-1.5">
                    <GuidelineCard text={`${f.description} ${f.recommendation.text}`} timing={f.recommendation.timing} compact />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {x.tasks.length > 0 && (
        <div>
          <div className="eyebrow mb-1 flex items-center gap-1">
            <Sparkles size={11} /> Follow-ups this result opened
          </div>
          <ul className="flex flex-col gap-1">
            {x.tasks.map((t) => (
              <li key={t.id}>
                <Link href={`/app/cases/${x.s.patient.id}?task=${t.id}`} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[12px] hover:bg-[var(--surface-2)]">
                  <Chip tone={OUTCOME[t.outcome].tone}>{OUTCOME[t.outcome].label}</Chip>
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <ArrowRight size={12} className="shrink-0 text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2.5">
        {x.r.reviewedBy ? (
          <Chip tone="emerald">
            Reviewed{"name" in x.r.reviewedBy.by && x.r.reviewedBy.by.name ? ` by ${x.r.reviewedBy.by.name}` : ""} {fmtDate(x.r.reviewedBy.at)}
          </Chip>
        ) : (
          <button className="btn btn-primary h-8" disabled={!!busy} onClick={() => run(x.r.id, (a) => apiPost(`/api/results/${x.r.id}/review`, a, { patientId: x.s.patient.id }), "Result marked reviewed. Its follow-up stays open until there is proof.")}>
            <CheckCheck size={13} /> Mark reviewed
          </button>
        )}
        <Link href={`/app/cases/${x.s.patient.id}`} className="btn h-8">
          Open {x.s.patient.name.split(" ")[0]}&apos;s case <ArrowRight size={12} />
        </Link>
      </div>
    </div>
  );
}
