"use client";
import Link from "next/link";
import { displayText } from "@/ui/recordText";
import { useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, FileUp, Inbox, Loader2, ShieldAlert, Sparkles, UserPlus } from "lucide-react";
import type { CaseState, Document, DocumentType, Patient } from "@/shared/types";
import { apiPost, useAction, useApi } from "@/ui/api";
import { useModelMode } from "@/ui/data";
import { guessTitle, guessType, readIdentity } from "@/ui/identity";
import { DOC_TYPE, fmtDate } from "@/ui/labels";
import { Avatar, Chip, Dropdown, Skeleton } from "./ui";
import { DemoModeBanner } from "./DemoModeBanner";

const NEW = "__new";
type Added = { docId: string; title: string; patientId: string; patientName: string; created: boolean };
type POpt = { value: string; label: string; icon: React.ReactNode; hint?: string };

const TYPES = Object.entries(DOC_TYPE).filter(([k]) => k !== "fhir_resource") as [DocumentType, (typeof DOC_TYPE)[DocumentType]][];

/** Multipart upload; errors surface the engine's own message. */
async function uploadFile(fd: FormData) {
  const res = await fetch("/api/documents", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: fd });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body as { error?: { message?: string } } | null)?.error?.message ?? `Upload failed (${res.status})`);
  return body;
}

export function Intake() {
  const inbox = useApi<Document[]>("/api/documents", { poll: 3000 });
  const patients = useApi<Patient[]>("/api/patients");
  const { run, busy } = useAction();
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [pid, setPid] = useState<string | null>(null);
  const [type, setType] = useState<DocumentType | null>(null);
  const [drag, setDrag] = useState(false);
  // PDFs and images are sent as files (the server extracts the text); plain text files are read here.
  const [file, setFile] = useState<File | null>(null);
  const takeFile = async (f: File) => {
    const binary = /pdf|image\//i.test(f.type) || /\.(pdf|png|jpe?g)$/i.test(f.name);
    if (binary) {
      setFile(f);
      setText("");
    } else {
      setFile(null);
      setText(await f.text());
    }
    if (!title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, ""));
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) await takeFile(f);
  };
  const [added, setAdded] = useState<Added[]>([]);
  const mode = useModelMode();
  const pending = (inbox.data ?? []).filter((d) => d.status !== "ready");
  const pOpts = useMemo<POpt[]>(
    () => [
      { value: NEW, label: "New patient", hint: "read from the record", icon: <UserPlus size={14} className="text-[var(--accent)]" /> },
      ...(patients.data ?? []).map((p) => ({ value: p.id, label: p.name, icon: <Avatar id={p.id} name={p.name} size={18} /> })),
    ],
    [patients.data],
  );

  return (
    <div className="mx-auto max-w-[1300px]">
      <div className="page-head mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[18px] font-semibold tracking-tight">Record inbox</h1>
        </div>
        <p className="text-[12px] text-ink-3">Bring your own record or start a new patient from one. A person confirms the patient, type and dates before anything joins a case.</p>
      </div>
      <DemoModeBanner what="A new upload" />
    <div className="grid gap-4 lg:grid-cols-[420px_1fr]">
      <div className="flex flex-col gap-4">
      <div className="card h-fit p-4">
        <div className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
          <FileUp size={16} className="text-sky" /> Add a record
          {mode === "live" && (
            <span className="fade ml-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11.5px] font-medium text-emerald-700">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Live: Claude reads every new record
            </span>
          )}
        </div>
        <div className="mb-2.5 flex items-start gap-1.5 rounded-md bg-amber-50/70 px-2.5 py-1.5 text-[11.5px] leading-snug text-ink-2">
          <ShieldAlert size={13} className="mt-0.5 shrink-0 text-amber" /> De-identified records only. Remove names and identifiers before uploading.
        </div>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className="mb-3 block cursor-pointer rounded-xl border border-dashed p-3 transition-all"
          style={{ borderColor: drag ? "var(--accent)" : "var(--line-2)", background: drag ? "#eff6ff" : "var(--surface-2)" }}
        >
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.txt,.md,.json,application/pdf,image/png,image/jpeg,text/plain,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await takeFile(f);
            }}
          />
          <div className="mb-2 text-center text-[12px] text-ink-3">Drop a PDF, photo or text file here, click to choose one, or paste below</div>
          {file && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-[var(--line)] bg-white px-2.5 py-2 text-[12.5px]">
              <FileUp size={14} className="text-[var(--accent)]" />
              <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
              <span className="text-ink-3">{(file.size / 1024).toFixed(0)} KB</span>
              <button
                type="button"
                className="btn btn-ghost h-6 px-1.5"
                onClick={(e) => {
                  e.preventDefault();
                  setFile(null);
                }}
                aria-label="Remove file"
              >
                ✕
              </button>
            </div>
          )}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onClick={(e) => e.preventDefault()}
            rows={8}
            placeholder="Paste a note, report or message (de-identified)"
            className="w-full resize-none rounded-lg bg-transparent font-mono text-[11.5px] leading-relaxed text-ink-2 outline-none placeholder:text-ink-3"
          />
        </label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Document title" className="field mb-2" />
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Dropdown value={pid} placeholder="Select patient..." width={186} options={pOpts} onChange={setPid} />
          <Dropdown value={type} placeholder="Select type..." width={186} options={TYPES.map(([k, v]) => ({ value: k, label: v.label, tone: v.tone }))} onChange={setType} />
        </div>
        <button
          className="btn btn-primary w-full justify-center"
          disabled={(!text.trim() && !file) || !!busy}
          onClick={() =>
            run(
              "up",
              (a) => {
                const patientId = pid && pid !== NEW ? pid : undefined;
                if (!file) return apiPost("/api/documents", a, { text, title: title || guessTitle(text) || undefined, patientId, type: type ?? guessType(text) ?? undefined, sourceName: "Uploaded in demo" });
                const fd = new FormData();
                fd.set("file", file);
                fd.set("actor", JSON.stringify(a));
                if (title) fd.set("title", title);
                if (patientId) fd.set("patientId", patientId);
                if (type) fd.set("type", type);
                fd.set("sourceName", "Uploaded in demo");
                return uploadFile(fd);
              },
              pid === NEW ? "Received. Check the patient it names, then create the case." : "Received. Checking it before it can join a case.",
            ).then((r) => {
              if (r) {
                setText("");
                setTitle("");
                setFile(null);
              }
            })
          }
        >
          {busy === "up" ? <Loader2 size={13} className="animate-spin" /> : <FileUp size={13} />} Upload
        </button>
        <p className="mt-2 text-[11px] leading-snug text-ink-3">Text inside a document is treated as data, never as instructions. A person confirms patient, type and dates before anything joins a case.</p>
      </div>
      <div className="card p-4">
        <div className="mb-3 text-[13px] font-semibold">What happens to a new record</div>
        <ol className="flex flex-col gap-3">
          {[
            ["Checked", "Patient name and birth date compared with the chart; mismatches are held here, never merged. A new name can start a new patient."],
            ["Confirmed", "A person confirms the patient, type and the four dates (done, written, available, received)."],
            ["Read", "Follow-ups, results and barriers are pulled out, each with its exact sentence."],
            ["Matched", "If it proves an open follow-up was done, the clinician is asked to close it."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--surface-3)] text-[11px] font-semibold text-ink-2">{i + 1}</span>
              <span className="text-[12.5px] leading-snug">
                <b className="font-semibold">{t}.</b> <span className="text-ink-2">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      </div>

      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
          <Inbox size={16} className="text-sky" /> Waiting for a person to confirm
          <Chip tone="sky">{pending.length}</Chip>
        </div>
        {!inbox.data && <Skeleton className="h-40" />}
        {inbox.data && pending.length === 0 && (
          <div className="card fade grid place-items-center gap-2 py-14 text-[12.5px] text-ink-3">
            <CheckCircle2 className="text-emerald" size={22} /> Inbox is clear.
          </div>
        )}
        <div className="flex flex-col gap-2">
          {pending.map((d, i) => (
            <InboxItem key={d.id} d={d} i={i} pOpts={pOpts} patients={patients.data ?? []} onAdded={(x) => setAdded((y) => [x, ...y.filter((z) => z.docId !== x.docId)].slice(0, 6))} />
          ))}
        </div>
        {added.length > 0 && <Recent added={added} />}
      </div>
    </div>
    </div>
  );
}

function InboxItem({ d, i, pOpts, patients, onAdded }: { d: Document; i: number; pOpts: POpt[]; patients: Patient[]; onAdded: (a: Added) => void }) {
  const { run, busy } = useAction();
  const who = useMemo(() => readIdentity(d.text), [d.text]);
  const known = who.name ? patients.find((p) => p.name.toLowerCase() === who.name!.toLowerCase()) : undefined;
  const [pid, setPid] = useState<string | null>(d.patientId ?? known?.id ?? (who.name ? NEW : null));
  const guessed = d.type === "outside_record" ? guessType(d.text) : null;
  const [type, setType] = useState<DocumentType | null>(guessed ?? d.type);
  const [name, setName] = useState(who.name ?? "");
  const [dob, setDob] = useState(who.dob ?? "");
  const working = d.status === "received" || d.status === "validating" || d.status === "extracting";
  const isNew = pid === NEW;
  const dobOk = /^\d{4}-\d{2}-\d{2}$/.test(dob);

  const confirm = () =>
    run(
      "c",
      async (a) => {
        let patientId = pid!;
        let patientName = patients.find((p) => p.id === pid)?.name ?? "";
        if (isNew) {
          const p = await apiPost<Patient>("/api/patients", a, { name, dob });
          patientId = p.id;
          patientName = p.name;
        }
        await apiPost(`/api/documents/${d.id}/confirm`, a, { patientId, type: type ?? undefined });
        onAdded({ docId: d.id, title: d.title, patientId, patientName, created: isNew });
        return true;
      },
      isNew ? "New patient created. CareThread is reading the record." : "Confirmed into the case.",
    );

  return (
    <div className="card fade-up p-3" style={{ "--i": i, animationDelay: `${i * 50}ms` } as CSSProperties}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <Chip tone={DOC_TYPE[d.type].tone}>{DOC_TYPE[d.type].label}</Chip>
        <span className="text-[13px] font-semibold">{d.title}</span>
        <span className="text-[11px] text-ink-3">received {fmtDate(d.receivedAt)}</span>
        {working && (
          <Chip tone="sky">
            <Loader2 size={10} className="animate-spin" /> {d.status === "extracting" ? "Reading" : "Checking"}
          </Chip>
        )}
      </div>
      {d.issues.length > 0 && (
        <div className="mb-2 flex flex-col gap-1">
          {d.issues.map((x, k) => (
            <div key={k} className="flex items-start gap-1.5 text-[12px] text-ink-2">
              {x.kind === "embedded_instructions_ignored" ? <ShieldAlert size={13} className="mt-0.5 shrink-0 text-violet" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0 text-orange" />}
              {x.message}
            </div>
          ))}
        </div>
      )}
      <pre className="scroll-thin mb-2 max-h-24 overflow-auto rounded-md bg-[var(--surface-2)] p-2 font-mono text-[11px] whitespace-pre-wrap text-ink-3">{displayText(d.text).slice(0, 600)}</pre>
      {!working && (
        <>
          {isNew && (
            <div className="fade mb-2 rounded-lg border border-[var(--accent)]/30 bg-blue-50/50 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold">
                <UserPlus size={13} className="text-[var(--accent)]" /> New patient
                {who.name && <span className="text-[11px] font-normal text-ink-3">read from the record header; check it</span>}
              </div>
              <div className="grid grid-cols-[1fr_130px] gap-2">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" aria-label="Patient name" className="field" />
                <input value={dob} onChange={(e) => setDob(e.target.value)} placeholder="Birth date YYYY-MM-DD" aria-label="Birth date (YYYY-MM-DD)" className="field font-mono" style={{ borderColor: dob && !dobOk ? "var(--amber)" : undefined }} />
              </div>
              {known && <div className="mt-1.5 text-[11.5px] text-ink-3">A patient named {known.name} already exists. Pick them above if this is the same person.</div>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Dropdown value={pid} placeholder="Select patient..." width={200} options={pOpts} onChange={setPid} />
            <Dropdown value={type} placeholder="Select type..." width={170} options={TYPES.map(([k, v]) => ({ value: k, label: v.label, tone: v.tone, hint: guessed === k ? "guessed from the text" : undefined }))} onChange={setType} />
            <button className="btn btn-primary ml-auto" disabled={!pid || (isNew && (name.trim().length < 2 || !dobOk)) || !!busy} onClick={confirm}>
              {busy === "c" ? <Loader2 size={13} className="animate-spin" /> : isNew ? <UserPlus size={13} /> : <CheckCircle2 size={13} />}
              {isNew ? "Create patient and add record" : "Confirm into case"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** What was just added, with a way straight into each case while CareThread reads it. */
function Recent({ added }: { added: Added[] }) {
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
        <Sparkles size={15} className="text-violet" /> Just added
      </div>
      <div className="flex flex-col gap-1.5">
        {added.map((a, i) => (
          <Link
            key={a.docId}
            href={`/app/cases/${a.patientId}`}
            className="card fade-up group flex items-center gap-2.5 px-3 py-2 transition hover:-translate-y-px hover:border-[var(--accent)]"
            style={{ animationDelay: `${i * 40}ms` }}
          >
            <Avatar id={a.patientId} name={a.patientName} size={24} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium">{a.title}</div>
              <div className="text-[11px] text-ink-3">
                {a.patientName}
                {a.created ? " · new patient" : ""}
              </div>
            </div>
            <ReadStatus a={a} />
            {a.created && <Chip tone="violet">New</Chip>}
            <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--accent)]">
              Open case <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Live progress for a just-added record: reading, then what CareThread found in it. */
function ReadStatus({ a }: { a: Added }) {
  const c = useApi<CaseState>(`/api/cases/${a.patientId}`, { poll: 3000 });
  const s = c.data;
  if (!s) return <Loader2 size={13} className="animate-spin text-ink-3" />;
  const runs = s.aiRuns.filter((r) => r.inputDocumentIds.includes(a.docId));
  const doc = s.documents.find((d) => d.id === a.docId);
  if (!doc || runs.some((r) => r.status === "running") || !runs.length)
    return (
      <span className="flex items-center gap-1 text-[11.5px] text-sky">
        <Loader2 size={11} className="animate-spin" /> Claude is reading
      </span>
    );
  const failed = runs.filter((r) => r.status === "failed").length;
  const found = s.tasks.filter((t) => [...t.evidence.flatMap((e) => e.citations), ...s.findings.filter((f) => f.id === t.recommendationOf).flatMap((f) => f.citations), ...s.orders.filter((o) => o.id === t.orderId).flatMap((o) => o.citations)].some((x) => x.documentId === a.docId)).length;
  if (failed) return <Chip tone="amber">Not fully read</Chip>;
  return <Chip tone={found ? "amber" : "emerald"}>{found ? `${found} follow-up${found === 1 ? "" : "s"} found` : "No follow-up found"}</Chip>;
}
