"use client";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/problem", label: "The problem" },
  { href: "/features", label: "Features" },
];

/** The public site's top buttons: Home is selected on arrival. Shared by the landing story and its pages. */
export function SiteNav({ className = "" }: { className?: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Site" className={`pointer-events-auto flex items-center gap-1 rounded-full border border-white/10 bg-[#0a1024]/80 p-1 font-sans text-[13px] tracking-normal shadow-[0_8px_30px_-12px_rgba(0,0,0,.8)] backdrop-blur-md ${className}`}>
      {LINKS.map((l) => {
        const on = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <a key={l.href} href={l.href} aria-current={on ? "page" : undefined} className={`rounded-full px-3.5 py-1.5 font-medium transition-colors duration-200 ${on ? "bg-[#eef2ff] text-[#0a0f1f]" : "text-[#b9c2e6] hover:bg-white/[0.07] hover:text-[#eef2ff]"}`}>
            {l.label}
          </a>
        );
      })}
      <a href="/app/upload" className="ml-1 hidden rounded-full bg-[#4cc9ff] px-3.5 py-1.5 font-semibold text-[#04121a] transition-transform duration-200 hover:scale-[1.04] sm:block">
        Open the app
      </a>
    </nav>
  );
}
