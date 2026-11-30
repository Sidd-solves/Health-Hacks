"use client";
import { FlaskConical } from "lucide-react";
import { useApi } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { LoadError, Skeleton } from "./ui";
import { Impact } from "./Impact";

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
  ["Closes loops silently", "When later records show the follow-up happened, the loop closes with the evidence attached and nobody is alerted."],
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
      </div>
      <Impact />
      <div className="card mb-3 flex items-start gap-2.5 border-amber-200 bg-amber-50/60 p-3 text-[12px] text-ink-2">
        <FlaskConical size={14} className="mt-0.5 shrink-0 text-amber" />
        <span>
          {(r.data as { mode?: string }).mode === "scripted"
            ? "Measured with scripted, correct AI answers, so these numbers test CareThread’s rules (linking, timing, completion), not a live model."
            : "Measured on real Claude Sonnet 5.5 answers, recorded during live runs and replayed here, so the AI reading and CareThread’s rules are both being tested."}{" "}
          {r.data.disclaimer}
        </span>
      </div>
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
