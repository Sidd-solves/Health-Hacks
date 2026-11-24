"use client";

import { createDraggable, animate } from "animejs";
import { CalendarClock, ClipboardList, FileHeart, FileScan, FlaskConical, Globe2, Inbox, MessageSquareText, Network, Send, Stethoscope, Waypoints } from "lucide-react";
import { useEffect, useRef } from "react";

const ITEMS = [
  { icon: Stethoscope, label: "Visit notes", c: "var(--violet)" },
  { icon: ClipboardList, label: "Test orders", c: "var(--sky)" },
  { icon: FileScan, label: "Imaging reports", c: "var(--teal)" },
  { icon: FlaskConical, label: "Lab results", c: "var(--teal)" },
  { icon: Waypoints, label: "Referrals", c: "var(--sky)" },
  { icon: CalendarClock, label: "Appointments", c: "var(--amber)" },
  { icon: FileHeart, label: "Discharge instructions", c: "var(--violet)" },
  { icon: MessageSquareText, label: "Patient messages", c: "var(--orange)" },
  { icon: Send, label: "Follow-up letters", c: "var(--amber)" },
  { icon: Inbox, label: "Outside records", c: "var(--pink)" },
  { icon: Network, label: "FHIR sandbox", c: "var(--emerald)" },
  { icon: Globe2, label: "Specialist consults", c: "var(--violet)" },
];

/** An endless river of record types. Drag it, it springs back into its drift. */
export default function RecordMarquee() {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let x = 0;
    let dragging = false;
    let raf = 0;
    const half = () => el.scrollWidth / 2;
    const loop = () => {
      if (!dragging) {
        x -= 0.45;
        if (-x > half()) x += half();
        if (x > 0) x -= half();
        el.style.transform = `translateX(${x}px)`;
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    const drag = createDraggable(el, {
      y: false,
      onGrab: () => {
        dragging = true;
        animate(el, { scale: 0.985, duration: 300 });
      },
      onDrag: (d) => {
        x = d.x;
      },
      onRelease: () => {
        dragging = false;
        animate(el, { scale: 1, duration: 600, ease: "outElastic(1, .5)" });
      },
    });
    return () => {
      cancelAnimationFrame(raf);
      drag.revert();
    };
  }, []);

  const row = [...ITEMS, ...ITEMS];
  return (
    <div className="relative border-y border-white/5 bg-night-2/40 py-3">
      <div className="marquee overflow-hidden">
        <div ref={track} className="flex w-max cursor-grab gap-2.5 active:cursor-grabbing">
          {row.map((it, i) => (
            <span key={i} className="tint flex shrink-0 select-none items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-ink-2" style={{ ["--c" as string]: it.c }}>
              <it.icon size={13} style={{ color: it.c }} />
              {it.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
