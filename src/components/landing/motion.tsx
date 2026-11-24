"use client";

import { animate, createTimer, splitText, stagger, utils } from "animejs";
import { useEffect, useRef, useState, type ReactNode, type CSSProperties, type ElementType } from "react";

/** True when the visitor asked the OS for less motion. We calm motion down, never remove it. */
export function useCalm() {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setCalm(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  return calm;
}

export const calmFactor = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.35 : 1;

/** Fires once when the element scrolls into view. */
export function useInView<T extends Element>(threshold = 0.2) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

type RevealVariant = "rise" | "blur" | "left" | "right" | "scale" | "tilt";

const VARIANTS: Record<RevealVariant, Record<string, [number | string, number | string]>> = {
  rise: { opacity: [0, 1], translateY: [28, 0] },
  blur: { opacity: [0, 1], filter: ["blur(14px)", "blur(0px)"], translateY: [12, 0] },
  left: { opacity: [0, 1], translateX: [-40, 0] },
  right: { opacity: [0, 1], translateX: [40, 0] },
  scale: { opacity: [0, 1], scale: [0.86, 1] },
  tilt: { opacity: [0, 1], rotateX: [24, 0], translateY: [30, 0] },
};

/**
 * Staggers every [data-reveal] child in as the block enters the viewport.
 * Each child can pick its own entrance with data-reveal="blur|left|right|scale|tilt".
 */
export function Reveal({
  children,
  className,
  as: Tag = "div",
  delay = 0,
  gap = 90,
  style,
  id,
}: {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  delay?: number;
  gap?: number;
  style?: CSSProperties;
  id?: string;
}) {
  const [ref, seen] = useInView<HTMLElement>(0.15);
  useEffect(() => {
    if (!seen || !ref.current) return;
    const k = calmFactor();
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>("[data-reveal]"));
    items.forEach((el, i) => {
      const v = (el.dataset.reveal as RevealVariant) || "rise";
      const props = VARIANTS[v] ?? VARIANTS.rise;
      const scaled: Record<string, unknown> = {};
      for (const [key, [a, b]] of Object.entries(props)) {
        scaled[key] = typeof a === "number" && key !== "opacity" && key !== "scale" ? [a * k, b] : [a, b];
      }
      animate(el, {
        ...scaled,
        duration: 900 * (0.6 + 0.4 * k),
        delay: delay + i * gap * k,
        ease: "outExpo",
      });
    });
  }, [seen, delay, gap, ref]);
  return (
    <Tag ref={ref} className={className} style={style} id={id}>
      {children}
    </Tag>
  );
}

/** Animated number that counts up when visible. */
export function CountUp({
  to,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 2000,
  className,
}: {
  to: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const [ref, seen] = useInView<HTMLSpanElement>(0.4);
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const o = { n: 0 };
    const a = animate(o, {
      n: to,
      duration: duration * (0.5 + 0.5 * calmFactor()),
      ease: "outExpo",
      onUpdate: () => setV(o.n),
    });
    return () => {
      a.pause();
    };
  }, [seen, to, duration]);
  return (
    <span ref={ref} className={className}>
      {prefix}
      {v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}

/** Headline whose characters rise out of a clip mask, word by word, when visible. */
export function SplitHeadline({
  children,
  className,
  as: Tag = "h2",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  delay?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const split = splitText(el, { words: { wrap: "clip" }, chars: true });
    const chars = split.chars as HTMLElement[];
    utils.set(chars, { translateY: "110%", opacity: 0 });
    el.style.opacity = "1";
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        animate(chars, {
          translateY: ["110%", "0%"],
          opacity: [0, 1],
          rotate: [{ from: 8 * calmFactor(), to: 0 }],
          duration: 1000,
          delay: stagger(18 * calmFactor(), { start: delay }),
          ease: "outExpo",
        });
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      split.revert();
    };
  }, [delay]);
  return (
    <Tag ref={ref} className={className} style={{ opacity: 0 }}>
      {children}
    </Tag>
  );
}

/**
 * Calls onProgress(0..1) as an element travels through the viewport:
 * 0 when its top reaches `start` (fraction of viewport height from the top),
 * 1 when its bottom reaches `end`.
 */
export function useScrollProgress<T extends HTMLElement>(onProgress: (p: number, el: T) => void, start = 0.85, end = 0.6) {
  const ref = useRef<T>(null);
  const cb = useRef(onProgress);
  useEffect(() => {
    cb.current = onProgress;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const from = r.top - vh * start;
      const to = r.bottom - vh * end;
      const p = Math.min(1, Math.max(0, -from / Math.max(1, to - from)));
      cb.current(p, el);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [start, end]);
  return ref;
}

/** Element that leans toward the cursor and springs back. */
export function Magnetic({ children, strength = 0.3, className }: { children: ReactNode; strength?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) * strength;
      const y = (e.clientY - r.top - r.height / 2) * strength;
      animate(el, { translateX: x, translateY: y, duration: 400, ease: "outQuint" });
    };
    const leave = () => animate(el, { translateX: 0, translateY: 0, duration: 900, ease: "outElastic(1, .45)" });
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [strength]);
  return (
    <div ref={ref} className={className} style={{ display: "inline-block" }}>
      {children}
    </div>
  );
}

/** Tracks the cursor inside an element and writes --mx/--my for the .spot spotlight. */
export function useSpotlight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    el.addEventListener("pointermove", move);
    return () => el.removeEventListener("pointermove", move);
  }, []);
  return ref;
}

/** Card that tilts in 3D toward the cursor. */
export function useTilt<T extends HTMLElement>(max = 7) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      animate(el, { rotateY: px * max, rotateX: -py * max, translateY: -4, duration: 500, ease: "outQuart" });
    };
    const leave = () => animate(el, { rotateY: 0, rotateX: 0, translateY: 0, duration: 1000, ease: "outElastic(1, .5)" });
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [max]);
  return ref;
}

/** A live counter that really ticks every second (e.g. days/hours since a recommendation). */
export function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = createTimer({ frameRate: 4, onUpdate: () => setNow(Date.now()) });
    return () => {
      t.pause();
    };
  }, []);
  return now;
}
