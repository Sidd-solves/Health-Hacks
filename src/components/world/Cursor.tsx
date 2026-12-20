"use client";

import { useEffect, useRef } from "react";

/**
 * A dot that sits exactly on the pointer and a ring that follows with weight.
 * The ring opens over anything clickable and says DRAG over draggable things.
 * Mouse and trackpad only: touch devices keep their normal behaviour.
 */
export default function Cursor() {
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.add("ct-cursor");
    const d = dot.current!;
    const r = ring.current!;
    d.style.opacity = "1";
    r.style.opacity = "1";
    let x = -100,
      y = -100,
      rx = -100,
      ry = -100,
      scale = 1,
      targetScale = 1,
      down = false;
    let mode: "" | "link" | "drag" = "";

    const move = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      const t = e.target as HTMLElement | null;
      const drag = t?.closest?.(".cursor-grab, [data-drag]");
      const link = t?.closest?.("a, button, [role=button], [data-hover]");
      const next = drag ? "drag" : link ? "link" : "";
      if (next !== mode) {
        mode = next;
        targetScale = mode === "drag" ? 2.6 : mode === "link" ? 2.1 : 1;
        r.dataset.mode = mode;
        if (label.current) label.current.textContent = mode === "drag" ? "DRAG" : "";
      }
    };
    const press = () => (down = true);
    const release = () => (down = false);
    const leave = () => {
      d.style.opacity = "0";
      r.style.opacity = "0";
    };
    const enter = () => {
      d.style.opacity = "1";
      r.style.opacity = "1";
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", press);
    window.addEventListener("pointerup", release);
    document.addEventListener("pointerleave", leave);
    document.addEventListener("pointerenter", enter);

    let raf = 0;
    const tick = () => {
      const k = calm ? 0.35 : 0.16;
      rx += (x - rx) * k;
      ry += (y - ry) * k;
      scale += ((down ? targetScale * 0.8 : targetScale) - scale) * 0.18;
      d.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${mode ? 0 : down ? 0.6 : 1})`;
      r.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) scale(${scale})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("ct-cursor");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", press);
      window.removeEventListener("pointerup", release);
      document.removeEventListener("pointerleave", leave);
      document.removeEventListener("pointerenter", enter);
    };
  }, []);

  return (
    <>
      <div ref={dot} className="pointer-events-none fixed left-0 top-0 z-[200] h-[6px] w-[6px] rounded-full bg-[#eef2ff] opacity-0 transition-[opacity] duration-300" style={{ mixBlendMode: "difference" }} aria-hidden />
      <div
        ref={ring}
        className="ct-ring pointer-events-none fixed left-0 top-0 z-[199] grid h-[34px] w-[34px] place-items-center rounded-full border border-[#eef2ff]/40 opacity-0 transition-[background,border-color,opacity] duration-300"
        aria-hidden
      >
        <span ref={label} className="font-mono text-[5px] font-semibold tracking-[0.16em] text-[#04060c]" />
      </div>
    </>
  );
}
