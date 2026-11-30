"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Ban } from "lucide-react";
import type { CaseState } from "@/shared/types";
import { fmtDate } from "@/ui/labels";
import { orderLoops, useAllCases, type OrderLoop } from "@/ui/data";
import { Avatar, Chip, Segmented, Skeleton } from "./ui";

type Status = "open" | "closed" | "all" | "review";
type Kind = "all" | "test" | "imaging" | "referral";
type SortKey = "days" | "ordered" | "patient";

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function LoopTracker() {
  const router = useRouter();
  const cases = useAllCases();
  const [status, setStatus] = useState<Status>("open");
  const [kind, setKind] = useState<Kind>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "days", dir: -1 });
  const now = (cases?.values().next().value as CaseState | undefined)?.asOf ?? "2026-01-01";
  const loops = useMemo(() => (cases ? orderLoops(cases, now) : []), [cases, now]);
  if (!cases) return <Skeleton className="h-[70vh]" />;

  const isOpen = (l: OrderLoop) => l.status === "waiting" || l.status === "not_ordered";
  const kindOf = (l: OrderLoop): Kind => (l.order.kind === "referral" || l.order.kind === "consult" ? "referral" : l.order.kind === "imaging" ? "imaging" : "test");
  const rows = loops
    .filter((l) => (status === "open" ? isOpen(l) : status === "review" ? l.status === "resulted" : status === "closed" ? l.status === "reviewed" || l.status === "canceled" : true))
    .filter((l) => kind === "all" || kindOf(l) === kind)
    .sort((a, b) => {
      const v = sort.key === "days" ? (a.daysOpen ?? -1) - (b.daysOpen ?? -1) : sort.key === "ordered" ? (a.order.orderedAt ?? "").localeCompare(b.order.orderedAt ?? "") : a.patient.name.localeCompare(b.patient.name);
      return v * sort.dir;
    });
  const openLoops = loops.filter((l) => l.status === "waiting");
  const neverOrdered = loops.filter((l) => l.status === "not_ordered");
  const closedDays = loops.filter((l) => l.status === "resulted" || l.status === "reviewed").map((l) => l.daysOpen ?? 0);
  const kpis = [
    { label: "Waiting for a result", value: String(openLoops.length), hint: "ordered, nothing back yet", c: "var(--rose)" },
    { label: "Longest open", value: openLoops.length ? `${Math.max(...openLoops.map((l) => l.daysOpen ?? 0))} days` : "—", hint: openLoops.sort((a, b) => (b.daysOpen ?? 0) - (a.daysOpen ?? 0))[0]?.order.label ?? "", c: "var(--rose)" },
    { label: "Said, never ordered", value: String(neverOrdered.length), hint: "promised in a visit, no order exists", c: "var(--orange)" },
    { label: "Reviewed or stopped", value: String(loops.filter((l) => l.status === "reviewed" || l.status === "canceled").length), hint: "result reviewed, or order stopped", c: "var(--emerald)" },
    { label: "Median days to result", value: median(closedDays) !== null ? `${median(closedDays)} days` : "—", hint: "orders whose result came back", c: "var(--ink)" },
    { label: "Results not reviewed", value: String(loops.filter((l) => l.status === "resulted").length), hint: "a result came back, nobody has signed it yet", c: "var(--amber)" },
  ];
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
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Open loops</h1>
          <p className="text-[12px] text-ink-3">Every test and referral across all patients: did it come back, and how long has it been open. A standard EHR has no cross-patient view like this.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All orders" },
              { value: "test", label: "Labs and tests" },
              { value: "imaging", label: "Imaging" },
              { value: "referral", label: "Referrals" },
            ]}
          />
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: "open", label: `Open ${openLoops.length + neverOrdered.length}` },
              { value: "review", label: `Review pending ${loops.filter((l) => l.status === "resulted").length}` },
              { value: "closed", label: "Reviewed or stopped" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
      </div>
      <div className="card mb-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-[var(--line)]">
        {kpis.map((k) => (
          <div key={k.label} className="px-4 py-2.5">
            <div className="text-[11.5px] text-ink-3">{k.label}</div>
            <div className="text-[20px] leading-tight font-semibold tabular-nums" style={{ color: k.c }}>
              {k.value}
            </div>
            <div className="truncate text-[11px] text-ink-4">{k.hint}</div>
          </div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="scroll-thin max-h-[calc(100vh-260px)] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                {head("patient", "Patient", "w-[200px]")}
                <th>Order</th>
                {head("ordered", "Ordered", "w-[110px]")}
                {head("days", "Days open", "w-[100px]")}
                <th className="w-[120px]">Loop</th>
                <th>Why it is still open / result</th>
                <th className="hidden w-[160px] xl:table-cell">Owner</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const late = l.status === "waiting" && (l.daysOpen ?? 0) > 21;
                return (
                  <tr key={l.order.id} onClick={() => router.push(`/app/cases/${l.patient.id}${l.task ? `?task=${l.task.id}` : ""}`)}>
                    <td>
                      <span className="flex items-center gap-2">
                        <Avatar id={l.patient.id} name={l.patient.name} size={22} />
                        <span className="truncate font-medium">{l.patient.name}</span>
                      </span>
                    </td>
                    <td className="max-w-0">
                      <div className="truncate font-medium">{l.order.label.replace(/^Service requested:\s*/i, "")}</div>
                      <div className="truncate text-[11px] text-ink-3">{l.order.reason ? `For: ${l.order.reason}` : "Reason not documented"}</div>
                    </td>
                    <td className="text-ink-2 tabular-nums">{fmtDate(l.order.orderedAt)}</td>
                    <td className="font-semibold tabular-nums" style={{ color: late ? "var(--rose)" : isOpen(l) ? "var(--amber)" : "var(--ink-3)" }}>
                      {l.daysOpen ?? "—"}
                      {l.daysOpen !== null && <span className="font-normal text-ink-3"> d</span>}
                    </td>
                    <td>
                      {l.status === "not_ordered" ? <Chip tone="orange">Never ordered</Chip> : l.status === "waiting" ? <Chip tone="rose">Waiting</Chip> : l.status === "resulted" ? <Chip tone="amber">Result in, review pending</Chip> : l.status === "reviewed" ? <Chip tone="emerald">Reviewed</Chip> : <Chip tone="slate">{l.order.state === "replaced" ? "Replaced" : "Canceled"}</Chip>}
                    </td>
                    <td className="max-w-0">
                      {l.status === "waiting" || l.status === "not_ordered" ? (
                        <span className="flex items-center gap-1.5 truncate text-[12px] text-ink-2">
                          {l.task && /barrier|ride|appointment|insurance|referral/i.test(l.reason ?? "") && <Ban size={11} className="shrink-0 text-orange" />}
                          <span className="truncate">{l.reason ?? "No result linked to this order yet"}</span>
                        </span>
                      ) : (
                        <span className="truncate text-[12px] text-ink-3">{l.resultTitle ?? "—"}</span>
                      )}
                    </td>
                    <td className="hidden truncate text-[12px] text-ink-2 xl:table-cell">{l.task?.owner.name ?? <span className="text-ink-4">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
