"use client";
import { shortTitle } from "./Worklist";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, UserPlus } from "lucide-react";
import type { CaseState, WorklistRow } from "@/shared/types";
import { useApi } from "@/ui/api";
import { Insights } from "./Worklist";
import { DOC_TYPE, DUE, TONE_VAR, fmtDate } from "@/ui/labels";
import { ageOf, isClosed, isLate, lateness, useAllCases } from "@/ui/data";
import { unanalyzedDocs } from "@/ui/caseGaps";
import { Avatar, Chip, Segmented, Skeleton } from "./ui";
import { dueWords } from "./case/TaskPanel";

type Filter = "all" | "open" | "clear";

export function Patients() {
  const router = useRouter();
  const cases = useAllCases();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    if (!cases) return [];
    return [...cases.values()]
      .map((s) => {
        const open = s.tasks.filter((t) => !isClosed(t.outcome));
        const worst = [...open].sort((a, b) => (lateness(b, s.asOf) ?? -999) - (lateness(a, s.asOf) ?? -999))[0];
        const last = [...s.documents].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0];
        const pcp = s.patient.careTeam.find((m) => m.role === "clinician");
        return { s, open, worst, last, pcp, overdue: open.filter(isLate).length, closed: s.tasks.length - open.length, unread: unanalyzedDocs(s).length };
      })
      .sort((a, b) => b.overdue - a.overdue || b.open.length - a.open.length || a.s.patient.name.localeCompare(b.s.patient.name));
  }, [cases]);
  if (!cases) return <Skeleton className="h-[70vh]" />;
  const shown = rows.filter((r) => (filter === "open" ? r.open.length : filter === "clear" ? !r.open.length && !r.unread : true)).filter((r) => !q || r.s.patient.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Patients</h1>
          <p className="text-[12px] text-ink-3">
            {rows.length} patients with a full case (preloaded or added by you; the Lost Patients scan screens hundreds more) · {rows.filter((r) => r.open.length).length} with open follow-ups · {rows.filter((r) => !r.open.length && !r.unread).length} with nothing unfinished (no alert raised)
            {rows.some((r) => r.unread) ? ` · ${rows.filter((r) => r.unread).length} with records not read by AI yet` : ""}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <Link href="/app/upload" className="btn btn-primary">
            <UserPlus size={13} /> Add patients from a PDF
          </Link>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "open", label: "Open follow-ups" },
              { value: "clear", label: "Nothing open" },
            ]}
          />
          <span className="relative w-full sm:w-[220px]">
            <Search size={13} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-4" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a patient" aria-label="Find a patient" className="field pl-8" />
          </span>
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="scroll-thin max-h-[calc(100vh-170px)] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-[230px]">Patient</th>
                <th className="w-[90px]">Open</th>
                <th>Most urgent follow-up</th>
                <th className="w-[140px]">Due</th>
                <th className="hidden w-[260px] lg:table-cell">Latest record</th>
                <th className="hidden w-[170px] xl:table-cell">Clinician</th>
              </tr>
            </thead>
            <tbody>
              {!shown.length && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-ink-3">
                    {q ? `No patient matches “${q}”.` : filter === "open" ? "No patient has an open follow-up." : "No patient is in this group."}
                  </td>
                </tr>
              )}
              {shown.map(({ s, open, worst, last, pcp, overdue, closed, unread }: { s: CaseState; open: CaseState["tasks"]; worst?: CaseState["tasks"][number]; last?: CaseState["documents"][number]; pcp?: CaseState["patient"]["careTeam"][number]; overdue: number; closed: number; unread: number }) => (
                <tr key={s.patient.id} onClick={() => router.push(`/app/cases/${s.patient.id}`)}>
                  <td>
                    <div className="flex items-center gap-2">
                      <Avatar id={s.patient.id} name={s.patient.name} size={26} />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{s.patient.name}</div>
                        <div className="text-[11px] text-ink-3">
                          {ageOf(s.patient.dob, s.asOf)} years · {s.documents.length} record{s.documents.length === 1 ? "" : "s"}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {open.length ? (
                      <span className="flex items-center gap-1.5">
                        <b className="tabular-nums">{open.length}</b>
                        {overdue > 0 && <Chip tone="rose">{overdue} late</Chip>}
                      </span>
                    ) : unread ? (
                      <Chip tone="violet">Not read</Chip>
                    ) : (
                      <span className="text-emerald">None</span>
                    )}
                    {closed > 0 && <div className="text-[11px] text-ink-3">{closed} closed</div>}
                  </td>
                  <td className="max-w-0">
                    {worst ? <div className="line-clamp-2 font-medium leading-snug" title={worst.title}>{shortTitle(worst.title)}</div> : unread ? <div className="truncate text-[var(--violet)]">{unread} record{unread > 1 ? "s" : ""} saved but not read by AI yet, so nothing is tracked.</div> : <div className="text-ink-3">No open tracked follow-ups. CareThread raised no alert.</div>}
                  </td>
                  <td>{worst ? <span style={{ color: TONE_VAR[DUE[worst.due.state].tone] }}>{dueWords(worst, s.asOf)}</span> : <span className="text-ink-4">—</span>}</td>
                  <td className="hidden max-w-0 lg:table-cell">
                    {last && (
                      <>
                        <div className="truncate">{last.title}</div>
                        <div className="text-[11px] text-ink-3">
                          {DOC_TYPE[last.type].label} · {fmtDate(last.receivedAt)}
                        </div>
                      </>
                    )}
                  </td>
                  <td className="hidden truncate text-ink-2 xl:table-cell">{pcp?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mt-3">
        <PatientInsights />
      </div>
    </div>
  );
}

function PatientInsights() {
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const router = useRouter();
  return <Insights rows={wl.data ?? []} onPick={(id) => router.push(`/app/cases/${(wl.data ?? []).find((r) => r.taskId === id)?.patientId ?? ""}?task=${id}`)} />;
}
