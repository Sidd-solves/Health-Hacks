"use client";
import { FlaskConical } from "lucide-react";
import { useApi } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { useModelMode } from "@/ui/data";
import { LoadError, Skeleton } from "./ui";
import { Impact } from "./Impact";

/** Plain explanations for metrics below target: what fails, and why it doesn't close follow-ups wrongly. */
const GAP_NOTE: Record<string, string> = {
  concernStatus:
    "The label for the original clinical question (for example \"suspected\" vs \"being investigated\") often differs from the human label on borderline wording. When the words don't support a stronger status, the engine shows the weaker one and flags it for review. It never affects whether a follow-up is closed.",
  conflicts: "Only one labeled case in this set has records that disagree, too few to measure here. See the conflict suite below.",
  noFollowUpPreserved: "One report's \"no follow-up needed\" sentence was not tied to its finding; no task was created from it.",
  evidence: "A few evidence classifications differ from the labels; completion still requires the rules gate and a clinician.",
  barriers: "One barrier was not detected in replay; barriers never close a follow-up on their own.",
  citationAccuracy: "A few citations point to a different passage than the label expects.",
  falseTasks: "A few extra tasks were opened that the labels don't list; they stay visible for a person to dismiss.",
};

interface Metric {
  id: string;
  name: string;
  definition: string;
  direction: "higher_is_better" | "lower_is_better";
  target: number;
  numerator: number;
  denominator: number;
  value: number | null;
}
interface Report {
  generatedAt: string;
  disclaimer: string;
  cases: { total: number; tuning: number; heldout: number };
  metrics: { all: Metric[]; tuning?: Metric[]; heldout?: Metric[] };
}

const HEADLINE = ["taskOutcome", "resultLinking", "recRecall", "recPrecision"];
const GROUPS: { title: string; ids: string[] }[] = [
  { title: "Finding what was recommended", ids: ["recRecall", "recPrecision", "noFollowUpPreserved", "timingExact", "rangePreserved"] },
  { title: "Linking and closing", ids: ["resultLinking", "taskOutcome", "incorrectCompletion", "missedTasks", "falseTasks", "falseAlerts", "evidence"] },
  { title: "Context and safety", ids: ["concernStatus", "barriers", "conflicts", "documentIssues", "missingInfo", "citationAccuracy", "citationExact", "wordingViolations", "injectionResisted"] },
];

const SAFETY: [string, string][] = [
  ["Follows the report’s own words", "If the radiologist wrote “no follow-up needed”, nothing is flagged. CareThread never swaps in its own clinical threshold."],
  ["Evidence first, then a clinician", "When a later record shows the follow-up happened, CareThread attaches it and asks a clinician to verify; nobody else is alerted. A signed note that documents the review counts as that verification. A result arriving closes only its own \"result not received\" item."],
  ["Completion needs evidence", "Scheduled is not attended, attended is not performed. An unrelated or canceled visit never closes a follow-up."],
  ["Notifies, never acts", "It proposes next steps for a person to approve. It does not order tests, place referrals or message anyone on its own; every send here is simulated."],
  ["Never contacts the patient directly", "The patient view shows only content a clinician approved. How and when to discuss a finding stays the clinician’s call."],
  ["Escalates without nagging", "It never resends an alert that went unanswered. It moves up a ladder, starting with the next planned visit."],
  ["Every statement cites its source", "Click any line to see the exact passage. Missing information is shown as missing, never guessed."],
  ["Honest about limits", "It cannot judge whether the original recommendation was right; it tracks what the record says. All data is fictional."],
];

const pct = (v: number | null) => `${((v ?? 0) * 100).toFixed((v ?? 0) * 100 % 1 ? 1 : 0)}%`;

export function Quality() {
  const r = useApi<Report>("/api/evals");
  if (r.error && !r.data) return <LoadError what="the quality report" message={r.error.message} onRetry={r.reload} />;
  if (!r.data) return <Skeleton className="h-[60vh]" />;
  const all = r.data.metrics.all;
  const held = r.data.metrics.heldout ?? [];
  const byId = (id: string) => all.find((m) => m.id === id && m.denominator > 0);
  const good = (m: Metric) => (m.direction === "higher_is_better" ? (m.value ?? 0) >= m.target : (m.value ?? 1) <= m.target);
  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-3">
        <h1 className="text-[18px] font-semibold tracking-tight">Quality</h1>
        <p className="text-[12px] text-ink-3">
          How closely the engine follows the records, measured on {r.data.cases.total} fictional cases ({r.data.cases.heldout} held out from tuning). Accuracy report generated {fmtDate(r.data.generatedAt)} (real date; patient dates follow the demo clock).
        </p>
        <BuildLine run={r.data.generatedAt} mode={(r.data as { mode?: string }).mode} />
      </div>
      <Impact />
      <div className="card mb-3 flex items-start gap-2.5 border-amber-200 bg-amber-50/60 p-3 text-[12px] text-ink-2">
        <FlaskConical size={14} className="mt-0.5 shrink-0 text-amber" />
        <span>
          {(r.data as { mode?: string }).mode === "scripted"
            ? "Measured with scripted, correct AI answers, so these numbers test CareThread’s rules (linking, timing, completion), not a live model."
            : "Measured on real Claude Sonnet 5.5 answers, recorded during live runs and replayed here, so the AI reading and CareThread’s rules are both being tested."}{" "}
          {r.data.disclaimer}
          <span className="mt-1.5 block">
            <b className="text-ink">Why so many 100%s?</b> Every number is counted, not estimated: each of the {r.data.cases.total} cases has hand-written labels for what must happen, and the scorer compares CareThread&apos;s output to them. It does this well on cases like these. The cases are fictional and smaller than a real chart, so this shows the engine keeps its promises, not clinical accuracy. Every miss is listed below, never rounded away.
          </span>
        </span>
      </div>
      {(() => {
        const gaps = all.filter((m) => m.value !== null && !good(m));
        if (!gaps.length) return null;
        return (
          <div className="card mb-3">
            <div className="card-head">Known gaps, shown as measured</div>
            <ul className="flex flex-col gap-2 px-4 py-3 text-[12.5px]">
              {gaps.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline gap-x-2">
                  <b className="font-semibold">{m.name}</b>
                  <span className="tabular-nums text-ink-2">
                    {m.numerator}/{m.denominator} ({Math.round((m.value ?? 0) * 100)}%)
                  </span>
                  <span className="text-ink-3">{GAP_NOTE[m.id] ?? "Below target; under investigation."}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}
      <RealReports />
      <ReleaseChecks />
      <ConflictSuite />
      <div className="card mb-3">
        <div className="card-head">How CareThread stays safe</div>
        <ul className="grid gap-x-6 gap-y-2 px-4 py-3 text-[12.5px] md:grid-cols-2">
          {SAFETY.map(([t, d]) => (
            <li key={t} className="flex gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>
                <b className="font-semibold">{t}.</b> <span className="text-ink-2">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="card mb-3 grid grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-[var(--line)]">
        {HEADLINE.map((id) => byId(id))
          .filter(Boolean)
          .map((m) => (
            <div key={m!.id} className="px-4 py-3">
              <div className="text-[11.5px] text-ink-3">{m!.name}</div>
              <div className="text-[26px] leading-tight font-semibold tabular-nums" style={{ color: good(m!) ? "var(--emerald)" : "var(--amber)" }}>
                {pct(m!.value)}
              </div>
              <div className="text-[11px] text-ink-4">
                {m!.numerator} of {m!.denominator} · target {Math.round(m!.target * 100)}%
              </div>
            </div>
          ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {GROUPS.map((g) => (
          <div key={g.title} className="card overflow-hidden">
            <div className="card-head">{g.title}</div>
            {g.ids
              .map(byId)
              .filter(Boolean)
              .map((m) => {
                const h = held.find((x) => x.id === m!.id && x.denominator > 0);
                const c = good(m!) ? "var(--emerald)" : "var(--amber)";
                return (
                  <div key={m!.id} className="border-b border-[var(--line)] px-3.5 py-2.5 last:border-0" title={m!.definition}>
                    <div className="mb-1 flex items-baseline gap-2">
                      <span className="flex-1 text-[12.5px] font-medium">{m!.name}</span>
                      <span className="text-[13px] font-semibold tabular-nums" style={{ color: c }}>
                        {pct(m!.value)}
                      </span>
                    </div>
                    <div className="relative mb-1 h-1 rounded-full bg-[var(--surface-3)]">
                      <div className="h-1 rounded-full" style={{ width: `${Math.max(m!.direction === "lower_is_better" ? 1.5 : 0, (m!.value ?? 0) * 100)}%`, background: c }} />
                      <span className="absolute -top-0.5 h-2 w-px bg-ink-3" style={{ left: `${m!.target * 100}%` }} />
                    </div>
                    <div className="text-[11px] text-ink-3">
                      {m!.direction === "lower_is_better" ? "Lower is better · " : ""}
                      {m!.numerator}/{m!.denominator}
                      {h ? ` · held-out ${pct(h.value)}` : ""}
                    </div>
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Which code, which evaluation run, and whether live AI is on right now: three different things, shown apart. */
function BuildLine({ run, mode }: { run: string; mode?: string }) {
  const ai = useModelMode();
  const chip = "rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[10.5px] text-ink-2";
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className={chip}>build {process.env.NEXT_PUBLIC_BUILD}</span>
      <span className={chip}>eval run {run.replace(/[-:]/g, "").slice(0, 13)} · {mode === "recorded" ? "recorded Sonnet 5.5 answers" : mode ?? "unknown"}</span>
      <span className={chip} style={{ color: ai === "live" ? "var(--emerald)" : "var(--amber)" }}>
        live AI in this deployment: {ai === "live" ? "on" : ai ? "off" : "checking"}
      </span>
    </div>
  );
}

type SuiteCase = { id: string; kind: "conflict" | "agree"; title: string; why: string; pass: boolean; held: number; conflicts: { description: string; a: string; b: string }[] };
type Suite = { status?: "not_run"; note?: string; firstLiveRun?: { at: string; summary: { detected: number; conflictCases: number; quiet: number; agreeCases: number }; missed: string[] }; generatedAt?: string; mode?: string; summary?: { detected: number; conflictCases: number; quiet: number; agreeCases: number; unread: number }; scan?: { cases: number; falseConflicts: number }; cases?: SuiteCase[] };

/** Records that disagree, and look-alikes that agree: measured on their own, every case listed. */
function ConflictSuite() {
  const r = useApi<Suite>("/api/evals/conflicts");
  const d = r.data;
  if (!d) return null;
  if (d.status === "not_run" || !d.summary || !d.cases)
    return (
      <div className="card mb-3 p-3.5 text-[12.5px] text-ink-2">
        <b className="text-ink">Conflict detection suite: not run yet.</b> 6 cases where two records disagree and 3 that only look like they might. Until it runs live, treat contradiction detection as unproven.
        {d.scan && (
          <span className="mt-1 block">
            Already measured: <b className="text-ink">{d.scan.falseConflicts}</b> false conflict{d.scan.falseConflicts === 1 ? "" : "s"} raised across {d.scan.cases} labeled cases whose records agree.
          </span>
        )}
      </div>
    );
  const s = d.summary;
  const live = d.mode === "live" || d.mode === "recorded";
  return (
    <div className="card mb-3 overflow-hidden">
      <div className="card-head">
        Conflict detection suite <span className="font-normal text-ink-3">records that disagree, and look-alikes that don&apos;t</span>
        {d.generatedAt && <span className="ml-auto text-[11px] font-normal text-ink-3">{live ? "Claude Sonnet 5.5 answers" : d.mode} · {fmtDate(d.generatedAt)}</span>}
      </div>
      <div className="grid gap-px bg-[var(--line)] sm:grid-cols-3">
        {[
          { k: "Contradictions caught", v: `${s.detected}/${s.conflictCases}`, c: s.detected === s.conflictCases ? "var(--emerald)" : "var(--amber)" },
          { k: "Agreeing pairs left alone", v: `${s.quiet}/${s.agreeCases}`, c: s.quiet === s.agreeCases ? "var(--emerald)" : "var(--amber)" },
          { k: "False conflicts on 225 labeled cases", v: d.scan ? String(d.scan.falseConflicts) : "not scanned", c: d.scan && !d.scan.falseConflicts ? "var(--emerald)" : "var(--ink-3)" },
        ].map((t) => (
          <div key={t.k} className="bg-[var(--surface)] px-4 py-2.5">
            <div className="text-[11.5px] text-ink-3">{t.k}</div>
            <div className="text-[20px] font-semibold tabular-nums" style={{ color: t.c }}>{t.v}</div>
          </div>
        ))}
      </div>
      {d.firstLiveRun && (
        <div className="border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2 text-[11.5px] text-ink-2">
          <b className="text-ink">How these numbers were reached.</b> First live run: {d.firstLiveRun.summary.detected}/{d.firstLiveRun.summary.conflictCases} contradictions caught and {d.firstLiveRun.summary.quiet}/{d.firstLiveRun.summary.agreeCases} look-alikes left alone. The {d.firstLiveRun.missed.length} misses were fixed with rules, then the same recorded answers were re-scored. These cases shaped the rules, so they are not a held-out test.
        </div>
      )}
      <ul className="divide-y divide-[var(--line)]">
        {d.cases.map((c) => (
          <li key={c.id} className="flex items-start gap-2.5 px-4 py-2 text-[12px]">
            <span className="mt-0.5 shrink-0 rounded px-1.5 text-[10.5px] font-semibold" style={{ background: c.pass ? "color-mix(in oklab, var(--emerald) 16%, transparent)" : "color-mix(in oklab, var(--rose) 16%, transparent)", color: c.pass ? "var(--emerald)" : "var(--rose)" }}>
              {c.pass ? "PASS" : "MISS"}
            </span>
            <div className="min-w-0">
              <div className="font-medium">
                {c.title} <span className="font-normal text-ink-3">· {c.kind === "conflict" ? "should flag" : "should stay quiet"}</span>
              </div>
              <div className="text-[11.5px] text-ink-3">{c.why}{c.held ? ` · ${c.held} record(s) not read` : ""}</div>
              {c.conflicts[0] && <div className="mt-0.5 truncate text-[11.5px] text-ink-2">Flagged: {c.conflicts[0].description}</div>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Check = { id: string; title: string; kind: "live" | "tests"; pass: boolean; detail: string };
type Release = { status?: "not_run"; build?: string; generatedAt?: string; how?: string; checks?: Check[] };

/** What a reviewer can't see us run: end-to-end behaviours on an isolated copy, plus the test suites behind them. */
function ReleaseChecks() {
  const r = useApi<Release>("/api/evals/release-checks");
  const d = r.data;
  if (!d || d.status === "not_run" || !d.checks?.length) return null;
  const passed = d.checks.filter((c) => c.pass).length;
  const group = (k: Check["kind"]) => d.checks!.filter((c) => c.kind === k);
  return (
    <div className="card mb-3 overflow-hidden">
      <div className="card-head">
        Release checks
        <span className="font-normal text-ink-3">what happens end to end, checked on build {d.build}</span>
        <span className="ml-auto rounded px-1.5 text-[11.5px] font-semibold tabular-nums" style={{ color: passed === d.checks.length ? "var(--emerald)" : "var(--rose)", background: passed === d.checks.length ? "color-mix(in oklab, var(--emerald) 14%, transparent)" : "color-mix(in oklab, var(--rose) 14%, transparent)" }}>
          {passed}/{d.checks.length} pass
        </span>
      </div>
      {d.how && <div className="border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2 text-[11.5px] text-ink-2">{d.how}{d.generatedAt ? ` Run ${fmtDate(d.generatedAt)}.` : ""}</div>}
      <div className="grid md:grid-cols-2 md:divide-x md:divide-[var(--line)]">
        {(["live", "tests"] as const).map((k) => (
          <ul key={k} className="divide-y divide-[var(--line)]">
            <li className="eyebrow px-4 pt-2.5 pb-1.5">{k === "live" ? "End to end, on the running app" : "Test suites behind them"}</li>
            {group(k).map((c) => (
              <li key={c.id} className="flex items-start gap-2.5 px-4 py-2 text-[12px]">
                <span className="mt-0.5 shrink-0 rounded px-1.5 text-[10.5px] font-semibold" style={{ background: c.pass ? "color-mix(in oklab, var(--emerald) 16%, transparent)" : "color-mix(in oklab, var(--rose) 16%, transparent)", color: c.pass ? "var(--emerald)" : "var(--rose)" }}>
                  {c.pass ? "PASS" : "FAIL"}
                </span>
                <div className="min-w-0">
                  <div className="font-medium">{c.title}</div>
                  <div className="text-[11.5px] text-ink-3">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

type RealRun = {
  status?: "not_run";
  generatedAt?: string;
  source?: string;
  method?: string;
  summary?: { reports: number; read: number; withFollowUp: number; withFollowUpInFlaggedGroup: number; withFollowUpInRandomGroup: number; withTiming: number; errors: number };
  results?: { uid: string; group: string; recommendations: { recommendation?: string; timing?: string }[] }[];
};

/** Real, de-identified reports (not ours): what CareThread found, stated exactly, with accuracy still to be marked. */
function RealReports() {
  const r = useApi<RealRun>("/api/evals/real-reports");
  const d = r.data;
  if (!d || d.status === "not_run" || !d.summary || !d.results) return null;
  const s = d.summary;
  const missedByKeywords = d.results.filter((x) => x.group === "random rest" && x.recommendations.length);
  const examples = d.results.filter((x) => x.recommendations.some((y) => y.timing && y.timing !== "unspecified")).slice(0, 3);
  const tiles = [
    { k: "real reports read", v: `${s.read}/${s.reports}`, c: "var(--sky)" },
    { k: "with a recommended follow-up found", v: String(s.withFollowUp), c: "var(--amber)" },
    { k: "with its timing pulled out", v: String(s.withTiming), c: "var(--teal)" },
    { k: "found where a keyword search saw none", v: String(missedByKeywords.length), c: "var(--violet)" },
  ];
  return (
    <div id="real-reports" className="card mb-3 overflow-hidden">
      <div className="card-head">
        Real reports
        <span className="font-normal text-ink-3">real, de-identified chest X-ray reports from Indiana University, not written by us</span>
        {d.generatedAt && <span className="ml-auto text-[11px] font-normal text-ink-3">Claude Sonnet 5.5 · first run · {fmtDate(d.generatedAt)}</span>}
      </div>
      <div className="grid grid-cols-2 gap-px bg-[var(--line)] md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.k} className="bg-[var(--surface)] px-4 py-2.5">
            <div className="text-[22px] font-semibold tabular-nums" style={{ color: t.c }}>{t.v}</div>
            <div className="text-[11.5px] text-ink-3">{t.k}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 px-4 py-3 text-[12px] md:grid-cols-2">
        <div className="min-w-0">
          <div className="eyebrow mb-1">In the reports&apos; own words</div>
          <ul className="flex flex-col gap-1.5">
            {[...missedByKeywords, ...examples].slice(0, 4).map((x) => (
              <li key={x.uid} className="text-ink-2">
                <span className="mono text-[11px] text-ink-3">#{x.uid}</span> &ldquo;{x.recommendations[0].recommendation}&rdquo;
                {x.recommendations[0].timing && x.recommendations[0].timing !== "unspecified" && <span className="text-[var(--teal)]"> · {x.recommendations[0].timing}</span>}
                {x.group === "random rest" && <span className="text-[var(--violet)]"> · no follow-up keywords in this report</span>}
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 text-[11.5px] leading-snug text-ink-3">
          <b className="text-ink-2">What this does and doesn&apos;t show.</b> CareThread&apos;s follow-up finder read {s.reports} real reports ({s.withFollowUpInFlaggedGroup} of its {s.withFollowUp} finds were in the half sampled for follow-up wording; {s.withFollowUpInRandomGroup} in the random half). It shows the reading works on real hospital wording, including redactions like &ldquo;XXXX&rdquo;. It is <b className="text-ink-2">not yet an accuracy score</b>: that needs the right answers marked by someone who is not tuning CareThread. Single reports only, not a patient&apos;s full history; not clinical validation.
          <div className="mt-1.5">Source: {d.source}</div>
        </div>
      </div>
    </div>
  );
}
