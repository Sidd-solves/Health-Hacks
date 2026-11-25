"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, Check } from "lucide-react";
import { TONE_VAR, hueFor, initials, type Tone } from "@/ui/labels";

export const toneStyle = (tone: Tone) => ({ "--c": TONE_VAR[tone] }) as CSSProperties;

export function Chip({ tone = "slate", children, dot = true, pulse = false, title }: { tone?: Tone; children: ReactNode; dot?: boolean; pulse?: boolean; title?: string }) {
  return (
    <span className={`chip ${pulse ? "glow-pulse" : ""}`} style={toneStyle(tone)} title={title}>
      {dot && <span className="chip-dot" />}
      {children}
    </span>
  );
}

export function Avatar({ id, name, size = 26 }: { id: string; name: string; size?: number }) {
  const h = hueFor(id);
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: `linear-gradient(135deg, hsl(${h} 80% 62%), hsl(${(h + 50) % 360} 75% 48%))`,
        boxShadow: `0 0 0 1.5px rgba(6,9,20,.9), 0 4px 14px -4px hsl(${h} 80% 55% / .7)`,
      }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

/** Counts up to the value when it first appears and whenever it changes. */
export function CountUp({ value, duration = 900 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * e));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className="tabular-nums">{shown}</span>;
}

/** Progress ring that fills on mount. */
export function Ring({ value, max, tone, size = 44, stroke = 4, children }: { value: number; max: number; tone: Tone; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const [p, setP] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setP(max ? value / max : 0));
    return () => cancelAnimationFrame(t);
  }, [value, max]);
  return (
    <span className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(160,180,255,.12)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={TONE_VAR[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(.16,1,.3,1)", filter: `drop-shadow(0 0 4px ${TONE_VAR[tone]})` }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[11px] font-semibold">{children}</span>
    </span>
  );
}

export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} />;
}

/** Themed dropdown (never a native select). Shows a "Select..." placeholder until chosen. */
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
  return (
    <div ref={ref} className="relative">
      <button type="button" className="btn w-full justify-between" style={{ width }} onClick={() => setOpen((o) => !o)}>
        <span className={`flex min-w-0 items-center gap-2 truncate ${cur ? "" : "text-ink-3"}`}>
          {cur?.icon}
          {cur?.label ?? placeholder}
        </span>
        <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          className="panel fade scroll-thin absolute z-50 mt-1.5 max-h-72 overflow-auto p-1.5 shadow-2xl"
          style={{ width: typeof width === "number" ? Math.max(width, 220) : 240, [align]: 0, background: "rgba(12,18,44,.97)" }}
        >
          {options.map((o, i) => (
            <button
              type="button"
              key={o.value}
              className="rise flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] hover:bg-white/6"
              style={{ "--i": i } as CSSProperties}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
            >
              {o.icon ?? (o.tone ? <span className="chip-dot" style={toneStyle(o.tone)} /> : null)}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="block truncate text-[11px] text-ink-3">{o.hint}</span>}
              </span>
              {o.value === value && <Check size={13} className="text-teal" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Small labeled section heading with a colored icon. */
export function SectionTitle({ icon, tone, children, right }: { icon: ReactNode; tone: Tone; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <span className="grid h-5 w-5 place-items-center rounded-md" style={{ color: TONE_VAR[tone], background: `color-mix(in oklab, ${TONE_VAR[tone]} 16%, transparent)` }}>
        {icon}
      </span>
      <h3 className="text-[12px] font-semibold tracking-wide text-ink-2 uppercase">{children}</h3>
      <div className="ml-auto">{right}</div>
    </div>
  );
}
