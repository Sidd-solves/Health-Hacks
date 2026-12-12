"use client";
/**
 * Open loops: every test, scan and referral across all patients, answering three questions for each:
 * what still has to happen, did it actually happen (each step proven by a record), and who acts now.
 */
import { Fragment, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApi } from "@/ui/api";
import { Insights } from "./Worklist";
import { ArrowDown, ArrowRight, ArrowUp, Ban, ChevronDown, CircleCheck, Flag, UserRound } from "lucide-react";
import type { CaseState, WorklistRow } from "@/shared/types";
import { fmtDate, plainExplanation } from "@/ui/labels";
import { lateness, orderLoops, useAllCases, type OrderLoop } from "@/ui/data";
import { doneWhen } from "./case/TaskPanel";
import { Avatar, Chip, Segmented, Skeleton } from "./ui";

type Status = "open" | "closed" | "all" | "review";
type Kind = "all" | "test" | "imaging" | "referral";
type SortKey = "days" | "ordered" | "patient";

const STEPS = [
  { k: "ordered", label: "Ordered", c: "var(--sky)" },
  { k: "scheduled", label: "Scheduled", c: "var(--ice)" },
  { k: "performed", label: "Done", c: "var(--violet)" },
  { k: "resulted", label: "Result in", c: "var(--teal)" },
  { k: "reviewed", label: "Reviewed", c: "var(--emerald)" },
] as const;

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const when = (v?: string) => (v && v !== "yes" ? fmtDate(v) : v ? "yes" : undefined);
const isOpen = (l: OrderLoop) => l.status === "waiting" || l.status === "not_ordered";
const kindOf = (l: OrderLoop): Kind => (l.order.kind === "referral" || l.order.kind === "consult" ? "referral" : l.order.kind === "imaging" ? "imaging" : "test");
/** The first step that has not happened: where the loop is stuck. */
const stuckAt = (l: OrderLoop) => (isOpen(l) || l.status === "resulted" ? STEPS.findIndex((s) => !l.steps[s.k]) : -1);

export function LoopTracker() {
  const cases = useAllCases();
  const [status, setStatus] = useState<Status>("open");
  const [kind, setKind] = useState<Kind>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "days", dir: -1 });
  const [openRow, setOpenRow] = useState<string | null>(null);
  const now = (cases?.values().next().value as CaseState | undefined)?.asOf ?? "2026-01-01";
  const loops = useMemo(() => (cases ? orderLoops(cases, now) : []), [cases, now]);
  if (!cases) return <Skeleton className="h-[70vh]" />;

  const rows = loops
    .filter((l) => (status === "open" ? isOpen(l) : status === "review" ? l.status === "resulted" : status === "closed" ? l.status === "reviewed" || l.status === "canceled" : true))
    .filter((l) => kind === "all" || kindOf(l) === kind)
    .sort((a, b) => {
      const v = sort.key === "days" ? (a.daysOpen ?? -1) - (b.daysOpen ?? -1) : sort.key === "ordered" ? (a.order.orderedAt ?? "").localeCompare(b.order.orderedAt ?? "") : a.patient.name.localeCompare(b.patient.name);
      return v * sort.dir;
    });
  const waiting = loops.filter((l) => l.status === "waiting");
  const neverOrdered = loops.filter((l) => l.status === "not_ordered");
  const fromReports = loops.filter((l) => l.source === "report" && l.status === "waiting" && !l.steps.ordered);
  const longest = [...waiting].sort((a, b) => (b.daysOpen ?? 0) - (a.daysOpen ?? 0))[0];
  const closedDays = loops.filter((l) => l.status === "resulted" || l.status === "reviewed").map((l) => l.daysOpen ?? 0);
  // Same count as the Results page: every result no clinician has signed.
  const unreviewed = [...cases.values()].reduce((n, s) => n + s.results.filter((r) => !r.reviewedBy).length, 0);
  const nobody = loops.filter((l) => isOpen(l) && !l.actor?.confirmed).length;
  const kpis = [
    { label: "Open loops", value: String(waiting.length + neverOrdered.length), hint: `${loops.filter((l) => isOpen(l) && l.late).length} late, counted per order`, c: "var(--rose)" },
    { label: "Longest open", value: longest ? `${longest.daysOpen ?? 0} d` : "—", hint: longest ? `${longest.patient.name.split(" ")[0]}: ${longest.order.label.replace(/^Service requested:\s*/i, "")}` : "nothing waiting", c: "var(--rose)" },
    { label: "Never ordered", value: String(neverOrdered.length + fromReports.length), hint: `${fromReports.length} report recommendations · ${neverOrdered.length} visit promises`, c: "var(--orange)" },
    { label: "No confirmed owner", value: String(nobody), hint: "open loops nobody has accepted", c: "var(--amber)" },
    { label: "Results not reviewed", value: String(unreviewed), hint: `${loops.filter((l) => l.status === "resulted").length} of them answer an order on this page`, c: "var(--amber)" },
    { label: "Median days to result", value: median(closedDays) !== null ? `${median(closedDays)} d` : "—", hint: "orders whose result came back", c: "var(--teal)" },
  ];
  // How far every order got, across all patients: where loops leak.
  const reach = STEPS.map((s) => loops.filter((l) => l.status !== "canceled" && l.steps[s.k]).length);
  const base = Math.max(1, loops.filter((l) => l.status !== "canceled").length);

  const head = (key: SortKey, label: string, cls = "") => (
    <th className={`${cls} cursor-pointer select-none`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : -1 }))}>
      <span className="inline-flex items-center gap-1">
        {label}
        {sort.key === key && (sort.dir === -1 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </span>
    </th>
  );
  return (
    <div data-tour="loops">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Open loops</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All orders" },
              { value: "test", label: `Labs ${loops.filter((l) => kindOf(l) === "test").length}` },
              { value: "imaging", label: `Imaging ${loops.filter((l) => kindOf(l) === "imaging").length}` },
              { value: "referral", label: `Referrals ${loops.filter((l) => kindOf(l) === "referral").length}` },
            ]}
          />
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: "open", label: `Open ${waiting.length + neverOrdered.length}` },
              { value: "review", label: `Result back ${loops.filter((l) => l.status === "resulted").length}` },
              { value: "closed", label: "Closed" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
      </div>

      <div className="mb-3 grid gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="card grid grid-cols-2 sm:grid-cols-3">
          {kpis.map((k, i) => (
            <div key={k.label} className="rise min-w-0 border-[var(--line)] px-3.5 py-2.5 [&:not(:nth-child(3n))]:sm:border-r [&:nth-child(-n+3)]:sm:border-b" style={{ "--i": i } as CSSProperties}>
              <div className="truncate text-[11.5px] text-ink-3">{k.label}</div>
              <div key={k.value} className="count-pop stat-num text-[24px] leading-tight tabular-nums" style={{ color: k.c }}>
                {k.value}
              </div>
              <div className="truncate text-[11px] text-ink-4" title={k.hint}>
                {k.hint}
              </div>
            </div>
          ))}
        </div>
        <div className="card p-3.5">
          <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold">
            Where loops leak <span className="font-normal text-ink-3">how far every order got</span>
          </div>
          <div className="flex items-end gap-1.5">
            {STEPS.map((s, i) => {
              const pct = reach[i] / base;
              return (
                <div key={s.k} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span className="text-[12px] font-semibold tabular-nums" style={{ color: s.c }}>
                    {reach[i]}
                  </span>
                  <div className="relative h-14 w-full overflow-hidden rounded-md bg-[var(--surface-2)]">
                    <div className="grow-up absolute inset-x-0 bottom-0 rounded-md" style={{ height: `${Math.max(6, pct * 100)}%`, background: `linear-gradient(180deg, ${s.c}, color-mix(in oklab, ${s.c} 30%, transparent))`, boxShadow: `0 0 16px color-mix(in oklab, ${s.c} 40%, transparent)`, animationDelay: `${i * 90}ms` }} />
                  </div>
                  <span className="truncate text-[10.5px] text-ink-3">{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="scroll-thin max-h-[calc(100vh-330px)] min-h-[200px] overflow-auto">
          <table className="tbl min-w-[620px]">
            <thead>
              <tr>
                {head("patient", "Patient", "w-[150px]")}
                <th>Follow-up</th>
                <th className="w-[150px]">Did it happen?</th>
                {head("days", "Open", "w-[70px]")}
                <th className="hidden w-[140px] lg:table-cell">Who acts now</th>
                <th className="w-[28px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map((l, ri) => {
                const late = l.late;
                const stuck = stuckAt(l);
                const expanded = openRow === l.order.id;
                return (
                  <Fragment key={l.order.id}>
                    <tr className="rise" style={{ "--i": Math.min(ri, 16) } as CSSProperties} onClick={() => setOpenRow(expanded ? null : l.order.id)}>
                      <td>
                        <span className="flex items-center gap-2">
                          <Avatar id={l.patient.id} name={l.patient.name} size={22} />
                          <span className="truncate font-medium">{l.patient.name}</span>
                        </span>
                      </td>
                      <td className="max-w-0">
                        <div className="line-clamp-2 font-medium leading-snug" title={l.order.label}>{l.order.label.replace(/^Service requested:\s*/i, "")}</div>
                        <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                          {l.source === "report" && isOpen(l) && <Chip tone="violet">From a report</Chip>}
                          {l.status === "not_ordered" && <Chip tone="orange">Said, never ordered</Chip>}
                          {l.status === "resulted" && <Chip tone="amber">Review pending</Chip>}
                          {l.status === "reviewed" && <Chip tone="emerald">Closed</Chip>}
                          {l.status === "canceled" && <Chip tone="slate">{l.order.state === "replaced" ? "Replaced" : "Canceled"}</Chip>}
                        </div>
                        <div className="flex items-center gap-1 truncate text-[11px] text-ink-3">
                          {l.barrier && <Ban size={10} className="shrink-0 text-orange" />}
                          <span className="truncate">{isOpen(l) ? (l.reason ?? (l.source === "report" ? "Recommended in a report; no order or result yet" : "No result linked to this order yet")) : (l.resultTitle ?? (l.order.reason ? `For: ${l.order.reason}` : "Reason not documented"))}</span>
                        </div>
                      </td>
                      <td>
                        <Lifecycle l={l} stuck={stuck} />
                      </td>
                      <td className="font-semibold tabular-nums" style={{ color: late ? "var(--rose)" : isOpen(l) ? "var(--amber)" : "var(--ink-3)" }}>
                        {l.daysOpen ?? "—"}
                        {l.daysOpen !== null && <span className="font-normal text-ink-3"> d</span>}
                        {(() => {
                          const dl = l.task && isOpen(l) ? lateness(l.task, now) : null;
                          return dl !== null && dl > 0 ? <span className="block text-[10.5px] font-medium text-[var(--rose)]">{dl} d late</span> : null;
                        })()}
                      </td>
                      <td className="hidden lg:table-cell">
                        {l.actor ? (
                          <span className="flex min-w-0 items-center gap-1.5 text-[12px]">
                            <UserRound size={12} className="shrink-0" style={{ color: l.actor.confirmed ? "var(--emerald)" : "var(--amber)" }} />
                            <span className="truncate">{l.actor.name}</span>
                            {!l.actor.confirmed && <span className="shrink-0 text-[10.5px] text-[var(--amber)]">suggested</span>}
                          </span>
                        ) : (
                          <span className="text-[12px] text-ink-4">—</span>
                        )}
                      </td>
                      <td>
                        <ChevronDown size={13} className="text-ink-3 transition-transform" style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="!cursor-default hover:!bg-transparent">
                        <td colSpan={6} className="!p-0">
                          <LoopDetail l={l} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!rows.length && (
                <tr className="!cursor-default">
                  <td colSpan={6} className="py-10 text-center text-[12.5px] text-ink-3">
                    <CircleCheck size={18} className="mx-auto mb-1.5 text-[var(--emerald)]" /> No loops here. Every order in this view came back and was reviewed.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mt-3">
        <LoopInsights />
      </div>
    </div>
  );
}

function LoopInsights() {
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const router = useRouter();
  return <Insights rows={wl.data ?? []} onPick={(id) => router.push(`/app/cases/${(wl.data ?? []).find((r) => r.taskId === id)?.patientId ?? ""}?task=${id}`)} />;
}

/** Five dots: each lights only when a record proves that step happened. The first missing one pulses. */
function Lifecycle({ l, stuck }: { l: OrderLoop; stuck: number }) {
  return (
    <div className="flex items-center" aria-label={STEPS.map((s) => `${s.label}: ${l.steps[s.k] ? "yes" : "no"}`).join(", ")}>
      {STEPS.map((s, i) => {
        const on = !!l.steps[s.k];
        const here = i === stuck;
        return (
          <Fragment key={s.k}>
            {i > 0 && <span className="h-[2px] w-3.5 sm:w-5" style={{ background: on ? s.c : "var(--line-2)", opacity: on ? 0.8 : 1 }} />}
            <span
              title={`${s.label}${on ? `: ${when(l.steps[s.k])}` : here ? ": stuck here" : ""}`}
              className={`relative grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full ${here ? "loop-stuck" : ""}`}
              style={{ background: on ? s.c : "transparent", border: `1.5px solid ${on ? s.c : here ? (l.status === "not_ordered" ? "var(--orange)" : "var(--rose)") : "var(--line-2)"}`, boxShadow: on ? `0 0 8px ${s.c}` : undefined, "--c": l.status === "not_ordered" ? "var(--orange)" : "var(--rose)" } as CSSProperties}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

function LoopDetail({ l }: { l: OrderLoop }) {
  const stuck = stuckAt(l);
  const next = l.status === "not_ordered" ? "Write the order (it was promised in the visit)" : l.source === "report" && l.status === "waiting" && !l.steps.ordered ? "Order it: a report recommended it and nobody did" : l.status === "resulted" ? "A clinician reviews the result" : l.reason ?? "Chase the result";
  const trail: { at?: string; text: string; c: string; bad?: boolean }[] = [];
  if (l.source === "report") trail.push({ at: l.order.orderedAt, text: `Recommended in a report${l.order.reason ? `: ${l.order.reason}` : ""}`, c: "var(--violet)" });
  else if (l.source === "visit") trail.push({ at: l.order.orderedAt, text: "Said out loud in the visit", c: "var(--orange)" });
  if (l.steps.ordered && l.source === "order") trail.push({ at: l.order.orderedAt, text: `Ordered${l.order.reason ? ` for ${l.order.reason}` : ""}`, c: "var(--sky)" });
  for (const a of l.appts) trail.push({ at: a.scheduledFor, text: `Appointment ${a.status.replace(/_/g, " ")}${a.purpose ? `: ${a.purpose}` : ""}`, c: a.status === "attended" ? "var(--violet)" : a.status === "no_show" || a.status === "canceled" ? "var(--rose)" : "var(--ice)", bad: a.status === "no_show" || a.status === "canceled" });
  if (l.steps.resulted) trail.push({ at: l.steps.resulted !== "yes" ? l.steps.resulted : undefined, text: `Result arrived: ${l.resultTitle ?? "linked record"}`, c: "var(--teal)" });
  if (l.steps.reviewed) trail.push({ at: l.steps.reviewed !== "yes" ? l.steps.reviewed : undefined, text: "Result reviewed by a clinician", c: "var(--emerald)" });
  if (l.task) for (const e of l.task.evidence.filter((x) => x.supports === "against")) trail.push({ text: `Looked like progress, wasn't: ${e.explanation ? plainExplanation(e.explanation) : "a record for something else"}`, c: "var(--violet)", bad: true });
  return (
    <div className="fade grid gap-3 border-t border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 md:grid-cols-3">
      <div className="min-w-0">
        <div className="eyebrow mb-1 flex items-center gap-1">
          <Flag size={11} /> What has to happen next
        </div>
        <div className="text-[12.5px] font-medium">{next}</div>
        {l.task && <div className="mt-1 text-[11.5px] leading-snug text-ink-3"><b className="text-ink-2">Closes when</b> {doneWhen(l.task)}</div>}
      </div>
      <div className="min-w-0">
        <div className="eyebrow mb-1">Did it actually happen?</div>
        <ul className="flex flex-col gap-1">
          {trail.map((t, i) => (
            <li key={i} className="flex items-start gap-2 text-[11.5px]">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.c }} />
              <span className={t.bad ? "text-[var(--violet)]" : "text-ink-2"}>
                {t.at && <span className="mono mr-1 text-ink-3">{fmtDate(t.at)}</span>}
                {t.text}
              </span>
            </li>
          ))}
          {stuck >= 0 && (
            <li className="flex items-center gap-2 text-[11.5px] font-medium" style={{ color: l.status === "not_ordered" ? "var(--orange)" : "var(--rose)" }}>
              <span className="loop-stuck h-1.5 w-1.5 shrink-0 rounded-full" style={{ "--c": "currentColor", background: "currentColor" } as CSSProperties} />
              No record of &ldquo;{STEPS[stuck].label.toLowerCase()}&rdquo; yet{l.daysOpen !== null ? ` · ${l.daysOpen} days since ${l.source === "order" ? "the order" : l.source === "report" ? "the report" : "the visit"}` : ""}
            </li>
          )}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="eyebrow">Who acts now</div>
        {l.actor ? (
          <div className="text-[12.5px]">
            <b>{l.actor.name}</b>{" "}
            <span className="text-[11.5px]" style={{ color: l.actor.confirmed ? "var(--emerald)" : "var(--amber)" }}>
              {l.actor.confirmed ? "accepted it" : "suggested from the care team, not confirmed"}
            </span>
          </div>
        ) : (
          <div className="text-[12px] text-ink-3">Nobody: this loop is closed.</div>
        )}
        <Link href={`/app/cases/${l.patient.id}${l.task ? `?task=${l.task.id}` : ""}`} className="btn mt-auto h-8 w-fit">
          Open {l.patient.name.split(" ")[0]}&apos;s case <ArrowRight size={12} />
        </Link>
      </div>
    </div>
  );
}
