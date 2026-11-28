"use client";
import { useState, type CSSProperties, type DragEvent } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Inbox, Loader2, ShieldAlert } from "lucide-react";
import type { Document, DocumentType, Patient } from "@/shared/types";
import { apiPost, useAction, useApi } from "@/ui/api";
import { DOC_TYPE, fmtDate } from "@/ui/labels";
import { Avatar, Chip, Dropdown, Skeleton } from "./ui";
import { DemoModeBanner } from "./DemoModeBanner";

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
  const pending = (inbox.data ?? []).filter((d) => d.status !== "ready");
  const pOpts = (patients.data ?? []).map((p) => ({ value: p.id, label: p.name, icon: <Avatar id={p.id} name={p.name} size={18} /> }));

  return (
    <div className="mx-auto max-w-[1300px]">
      <div className="page-head mb-3">
        <h1 className="text-[18px] font-semibold tracking-tight">Intake</h1>
        <p className="text-[12px] text-ink-3">New records wait here until a person confirms the patient, type and dates. Records that look wrong are held, not guessed.</p>
      </div>
      <DemoModeBanner what="A new upload" />
    <div className="grid gap-4 lg:grid-cols-[420px_1fr]">
      <div className="flex flex-col gap-4">
      <div className="card h-fit p-4">
        <div className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
          <FileUp size={16} className="text-sky" /> Add a record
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
            placeholder="Paste a note, report or message (fictional data only)"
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
                if (!file) return apiPost("/api/documents", a, { text, title: title || undefined, patientId: pid ?? undefined, type: type ?? undefined, sourceName: "Uploaded in demo" });
                const fd = new FormData();
                fd.set("file", file);
                fd.set("actor", JSON.stringify(a));
                if (title) fd.set("title", title);
                if (pid) fd.set("patientId", pid);
                if (type) fd.set("type", type);
                fd.set("sourceName", "Uploaded in demo");
                return uploadFile(fd);
              },
              "Received. Checking it before it can join a case.",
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
            ["Checked", "Patient name and birth date compared with the chart; mismatches are held here, never merged."],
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
            <InboxItem key={d.id} d={d} i={i} pOpts={pOpts} />
          ))}
        </div>
      </div>
    </div>
    </div>
  );
}

function InboxItem({ d, i, pOpts }: { d: Document; i: number; pOpts: { value: string; label: string; icon: React.ReactNode }[] }) {
  const { run, busy } = useAction();
  const [pid, setPid] = useState<string | null>(d.patientId);
  const [type, setType] = useState<DocumentType | null>(d.type);
  const working = d.status === "received" || d.status === "validating" || d.status === "extracting";
  return (
    <div className="card p-3" style={{ "--i": i } as CSSProperties}>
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
      <pre className="scroll-thin mb-2 max-h-24 overflow-auto rounded-md bg-[var(--surface-2)] p-2 font-mono text-[11px] whitespace-pre-wrap text-ink-3">{d.text.slice(0, 600)}</pre>
      {!working && (
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown value={pid} placeholder="Select patient..." width={200} options={pOpts} onChange={setPid} />
          <Dropdown value={type} placeholder="Select type..." width={170} options={TYPES.map(([k, v]) => ({ value: k, label: v.label, tone: v.tone }))} onChange={setType} />
          <button className="btn btn-primary ml-auto" disabled={!pid || !!busy} onClick={() => run("c", (a) => apiPost(`/api/documents/${d.id}/confirm`, a, { patientId: pid, type: type ?? undefined }), "Confirmed into the case.")}>
            <CheckCircle2 size={13} /> Confirm into case
          </button>
        </div>
      )}
    </div>
  );
}
