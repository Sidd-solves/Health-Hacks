"use client";
import { ArrowRight } from "lucide-react";
import { Count, Reveal, SitePage } from "./SitePage";

const STATS = [
  { n: 12, suffix: " million", label: "American adults a year experience a diagnostic error in outpatient care. That is about 1 in 20.", src: "Singh, Meyer & Thomas, BMJ Quality & Safety, 2014", c: "#ff5c7a" },
  { n: 795000, suffix: "", label: "Americans each year are estimated to die or be permanently disabled after a diagnostic error.", src: "Newman-Toker et al., BMJ Quality & Safety, 2024", c: "#ff8a3d" },
  { n: 29, suffix: "%", label: "of patients with an incidental lung nodule got the follow-up their report recommended, in one emergency-department study (19 of 65).", src: "Blagev et al., Journal of the American College of Radiology, 2014", c: "#ffb547" },
  { n: 7.7, decimals: 1, suffix: "%", label: "of critical imaging alerts had no timely follow-up, even though the alert was delivered. Acknowledged alerts did no better.", src: "Singh et al., Archives of Internal Medicine, 2009", c: "#4cc9ff" },
];

const STORY = [
  { when: "March", what: "A chest CT looks for pneumonia. There is none. But in paragraph three, the radiologist sees an 8 mm spot on her lung and writes one sentence: “Recommend follow-up chest CT in 6–12 months.”" },
  { when: "March", what: "The ER doctor reads the part about pneumonia. Rosa goes home relieved. The sentence goes into her chart." },
  { when: "May", what: "Rosa sees a specialist about her knee. The chart now shows a recent visit, so to anyone glancing at it, she is “being seen.”" },
  { when: "August", what: "Her daughter, who drove her to every appointment, moves to another state." },
  { when: "September", what: "Rosa writes to the clinic: she got a letter about another scan, but she has no way to get across town. The message sits in a shared inbox." },
  { when: "October", what: "Seven months have passed. Half her window is gone. Nobody has booked the scan, and nobody has asked why she hasn't come in." },
];

const CRACKS = [
  { t: "It is buried", d: "The recommendation is one sentence inside a report written to answer a different question." },
  { t: "It arrives late", d: "Results come back after the patient has left the ER, the hospital, or the doctor who ordered them." },
  { t: "Nobody owns it", d: "The ordering doctor assumes primary care will follow up. Primary care assumes the specialist will. Both are reasonable. Neither does." },
  { t: "Life gets in the way", d: "No ride. No time off work. A letter in the wrong language. A bill they are afraid of." },
  { t: "The systems don't talk", d: "The scan, the visit, the message and the referral live in different places. No one sees them side by side." },
  { t: "Alerts become noise", d: "Clinicians get hundreds of notifications a day. An alert that is acknowledged is not the same as an action that is taken." },
];

export function ProblemPage() {
  return (
    <SitePage>
      {/* 1 · the sentence */}
      <section className="mx-auto max-w-[980px] px-5 pt-[10vh] pb-[14vh] sm:px-8">
        <Reveal>
          <div className="font-mono text-[11px] tracking-[0.18em] text-[#ff5c7a]">THE PROBLEM</div>
          <h1 className="mt-5 text-[clamp(40px,7vw,92px)] leading-[0.98] font-semibold tracking-[-0.045em]">
            Somewhere right now, a test result is waiting for someone <span className="font-serif font-normal text-[#ffb547] italic">who will never read it.</span>
          </h1>
        </Reveal>
        <Reveal delay={200}>
          <p className="mt-8 max-w-[640px] text-[18px] leading-relaxed text-[#b9c2e6]">
            A scan finds something small. A doctor writes down what should happen next. Everyone involved does their job. And still, months later, the follow-up never happened, and nobody knows.
          </p>
        </Reveal>
        <Reveal delay={350}>
          <p className="mt-6 max-w-[640px] text-[18px] leading-relaxed text-[#eef2ff]">It is not one person&apos;s mistake. It is what happens in the space between people.</p>
        </Reveal>
      </section>

      {/* 2 · scale */}
      <section className="border-y border-white/10 bg-[#0a1024] px-5 py-[12vh] sm:px-8">
        <div className="mx-auto max-w-[1180px]">
          <Reveal>
            <div className="font-mono text-[11px] tracking-[0.18em] text-[#ff8a3d]">HOW BIG IT IS</div>
            <h2 className="mt-4 max-w-[760px] text-[clamp(30px,4.4vw,56px)] leading-[1.02] font-semibold tracking-[-0.04em]">This isn&apos;t rare. It is one of the most common ways care fails.</h2>
          </Reveal>
          <div className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2">
            {STATS.map((s, i) => (
              <Reveal key={s.src} delay={i * 90} className="h-full">
                <div className="flex h-full flex-col bg-[#0a1024] p-7">
                  <div className="text-[clamp(44px,5.4vw,72px)] leading-none font-semibold tracking-[-0.04em]" style={{ color: s.c }}>
                    <Count to={s.n} decimals={s.decimals} suffix={s.suffix} />
                  </div>
                  <p className="mt-4 text-[16px] leading-relaxed text-[#eef2ff]">{s.label}</p>
                  <p className="mt-auto pt-4 font-mono text-[10.5px] tracking-[0.1em] text-[#5d6a90]">{s.src}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <Reveal delay={200}>
            <p className="mt-8 max-w-[760px] text-[16px] leading-relaxed text-[#9aa6c8]">
              Across 19 studies, between 6.8% and 62% of lab results were not followed up (Callen et al., Journal of General Internal Medicine, 2012). The range is wide because hospitals rarely measure it. What gets measured is the harm, afterward.
            </p>
          </Reveal>
        </div>
      </section>

      {/* 3 · one person */}
      <section className="mx-auto max-w-[880px] px-5 py-[14vh] sm:px-8">
        <Reveal>
          <div className="font-mono text-[11px] tracking-[0.18em] text-[#ffb547]">ONE PERSON · A FICTIONAL CASE BUILT FROM COMMON PATTERNS</div>
          <h2 className="mt-4 text-[clamp(30px,4.4vw,56px)] leading-[1.02] font-semibold tracking-[-0.04em]">Behind every percentage is someone like Rosa.</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-[#9aa6c8]">Rosa is 58. She is not a real patient, but every step of her story happens every day.</p>
        </Reveal>
        <ol className="relative mt-12 border-l border-white/15 pl-8">
          {STORY.map((s, i) => (
            <Reveal key={i} delay={i * 60}>
              <li className="relative pb-10">
                <span className={`absolute top-1.5 -left-[39px] h-3.5 w-3.5 rounded-full border-2 border-[#060914] ${i === STORY.length - 1 ? "bg-[#ff5c7a] shadow-[0_0_18px_#ff5c7a]" : "bg-[#4a5679]"}`} />
                <div className="font-mono text-[11px] tracking-[0.16em] text-[#7c87b3]">{s.when.toUpperCase()}</div>
                <p className={`mt-1.5 text-[18px] leading-relaxed ${i === STORY.length - 1 ? "font-semibold text-[#eef2ff]" : "text-[#c7d0ea]"}`}>{s.what}</p>
              </li>
            </Reveal>
          ))}
        </ol>
        <Reveal>
          <p className="text-[clamp(24px,3vw,36px)] leading-snug font-semibold tracking-tight">
            Every record in her chart is correct. <span className="text-[#7c87b3]">Not one of them is connected to the others.</span>
          </p>
          <p className="mt-6 text-[18px] leading-relaxed text-[#b9c2e6]">Now picture your mother. Your father. You. The letter you didn&apos;t understand. The appointment you meant to book. The scan you assumed someone else was tracking.</p>
        </Reveal>
      </section>

      {/* 4 · why */}
      <section className="border-t border-white/10 px-5 py-[12vh] sm:px-8">
        <div className="mx-auto max-w-[1180px]">
          <Reveal>
            <div className="font-mono text-[11px] tracking-[0.18em] text-[#a08cff]">WHY IT HAPPENS</div>
            <h2 className="mt-4 max-w-[760px] text-[clamp(30px,4.4vw,56px)] leading-[1.02] font-semibold tracking-[-0.04em]">Nobody drops it on purpose. Six cracks, every day.</h2>
          </Reveal>
          <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CRACKS.map((c, i) => (
              <Reveal key={c.t} delay={i * 70} className="h-full">
                <div className="h-full rounded-2xl border border-white/10 bg-white/[0.03] p-6 transition-transform duration-300 hover:-translate-y-1">
                  <div className="font-mono text-[11px] text-[#5d6a90]">0{i + 1}</div>
                  <div className="mt-2 text-[19px] font-semibold tracking-tight">{c.t}</div>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#9aa6c8]">{c.d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 5 · who carries it */}
      <section className="bg-[#0a1024] px-5 py-[12vh] sm:px-8">
        <div className="mx-auto grid max-w-[1180px] gap-10 lg:grid-cols-3">
          {[
            ["The patient", "finds out late, when the options are fewer and the news is worse. Or never finds out at all."],
            ["The family", "spends years asking the question that has no good answer: why didn't anyone call?"],
            ["The clinician", "did everything right, and still carries the case that slipped through. Often for years."],
          ].map(([who, what], i) => (
            <Reveal key={who} delay={i * 120}>
              <div className="text-[26px] font-semibold tracking-tight">{who}</div>
              <p className="mt-2 text-[17px] leading-relaxed text-[#b9c2e6]">{what}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* 6 · turn */}
      <section className="mx-auto max-w-[900px] px-5 py-[16vh] text-center sm:px-8">
        <Reveal>
          <p className="text-[clamp(32px,5vw,64px)] leading-[1.02] font-semibold tracking-[-0.04em]">
            The information was always there. <span className="text-[#3be48b]">Someone just had to connect it.</span>
          </p>
          <p className="mx-auto mt-6 max-w-[620px] text-[18px] leading-relaxed text-[#b9c2e6]">
            CareThread reads every record, finds each follow-up that was recommended but never finished, shows the exact sentence that proves it, and helps the right person close it.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <a href="/features" className="group flex h-12 items-center gap-2 rounded-full bg-[#eef2ff] px-6 text-[15px] font-semibold text-[#0a0f1f] transition-transform hover:scale-[1.03]">
              See how it works <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
            </a>
            <a href="/app/scan" className="flex h-12 items-center rounded-full border border-white/20 px-6 text-[15px] font-medium transition-colors hover:bg-white/5">
              Find the lost patients
            </a>
          </div>
        </Reveal>
      </section>
    </SitePage>
  );
}
