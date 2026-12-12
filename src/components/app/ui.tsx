"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { TONE_VAR, hueFor, initials, type Tone } from "@/ui/labels";

export const toneStyle = (tone: Tone) => ({ "--c": TONE_VAR[tone] }) as CSSProperties;

/** Small status badge. Color only carries meaning; nothing glows. */
export function Chip({ tone = "slate", children, dot = false, title }: { tone?: Tone; children: ReactNode; dot?: boolean; pulse?: boolean; title?: string }) {
  return (
    <span className="badge" style={toneStyle(tone)} title={title ?? (typeof children === "string" ? children : undefined)}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function Avatar({ id, name, size = 24 }: { id: string; name: string; size?: number }) {
  const h = hueFor(id);
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold"
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.38), color: `hsl(${h} 22% 28%)`, background: `hsl(${h} 22% 93%)`, border: `1px solid hsl(${h} 18% 84%)` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

/** Counts up once when the number first appears (subtle; numbers only). */
export function CountUp({ value }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current;
    if (a === value) return;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 450);
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">{shown}</span>;
}

export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} />;
}

/** Themed dropdown (never a native select). Placeholder until a value is chosen. */
export function Dropdown<T extends string>({
  value,
  options,
  onChange,
  placeholder = "Select...",
  width = 200,
  align = "left",
}: {
  value: T | null;
  options: { value: T; label: string; hint?: string; tone?: Tone; icon?: ReactNode }[];
  onChange: (v: T) => void;
  placeholder?: string;
  width?: number | string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const cur = options.find((o) => o.value === value);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Keyboard: arrows move through the options, Escape closes and returns focus to the button.
  const focusOption = (i: number) => {
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [])];
    items[(i + items.length) % items.length]?.focus();
  };
  const onListKey = (e: React.KeyboardEvent) => {
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") (e.preventDefault(), focusOption(at + 1));
    else if (e.key === "ArrowUp") (e.preventDefault(), focusOption(at - 1));
    else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
  };
  return (
    <div ref={ref} className="relative" style={{ width, maxWidth: "100%" }} onKeyDown={open ? onListKey : undefined}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="btn w-full justify-between"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
            setTimeout(() => focusOption(Math.max(0, options.findIndex((o) => o.value === value))), 0);
          }
        }}
      >
        <span className={`flex min-w-0 items-center gap-2 truncate ${cur ? "" : "text-ink-3"}`}>
          {cur?.icon}
          <span className="truncate">{cur?.label ?? placeholder}</span>
        </span>
        <ChevronDown size={13} className={`shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div ref={list} role="listbox" className="card fade scroll-thin absolute z-50 mt-1 max-h-72 overflow-auto p-1 shadow-lg" style={{ width: typeof width === "number" ? Math.max(width, 220) : 240, [align]: 0 }}>
          {options.map((o) => (
            <button
              type="button"
              role="option"
              aria-selected={o.value === value}
              key={o.value}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-3)]"
              onClick={() => {
                onChange(o.value);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              {o.icon ?? (o.tone ? <span className="dot" style={toneStyle(o.tone)} /> : null)}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="block truncate text-[11px] text-ink-3">{o.hint}</span>}
              </span>
              {o.value === value && <Check size={13} className="text-[var(--accent)]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SectionTitle({ icon, children, right, count }: { icon?: ReactNode; tone?: Tone; children: ReactNode; right?: ReactNode; count?: number }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      {icon && <span className="text-ink-3">{icon}</span>}
      <h3 className="eyebrow">{children}</h3>
      {count !== undefined && <span className="text-[11px] text-ink-3 tabular-nums">{count}</span>}
      <div className="ml-auto">{right}</div>
    </div>
  );
}

/** Segmented control (e.g. Standard inbox vs CareThread). */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-lg border border-[var(--line-2)] bg-[var(--surface-3)] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-all ${value === o.value ? "bg-white text-ink shadow-sm" : "text-ink-3 hover:text-ink-2"}`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-1.5 px-6 py-12 text-center">
      <span className="text-ink-4">{icon}</span>
      <div className="text-[13px] font-semibold">{title}</div>
      {children && <div className="max-w-sm text-[12px] text-ink-3">{children}</div>}
    </div>
  );
}

/** One consistent "couldn't load" state: says what failed, in plain words, and offers a retry. */
export function LoadError({ what, message, onRetry }: { what: string; message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="card fade-up grid place-items-center gap-2 px-6 py-12 text-center">
      <div className="text-[14px] font-semibold">Couldn&apos;t load {what}</div>
      <div className="max-w-md text-[12.5px] text-ink-3">{message || "The server didn't answer. Your data is safe; nothing was changed."}</div>
      {onRetry && (
        <button className="btn mt-1" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
