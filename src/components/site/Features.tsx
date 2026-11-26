"use client";
import { ArrowUpRight, BadgeCheck, CalendarCheck2, Cable, FileSearch, GitCompareArrows, History, Languages, ListChecks, MessageCircleQuestion, Mic, PhoneCall, Radar, Route, ShieldCheck, Users } from "lucide-react";
import { Reveal, SitePage } from "./SitePage";

type F = { icon: typeof Radar; name: string; what: string; why: string; href: string; c: string };
const GROUPS: { title: string; lead: string; c: string; items: F[] }[] = [
  {
    title: "Find what slipped",
    lead: "Read every record and surface each follow-up that was recommended but never finished.",
    c: "#ff8a3d",
    items: [
      { icon: Radar, name: "Lost Patients scan", what: "Reads a whole population of records in seconds and lists everyone with an unfinished follow-up, ranked, each with the sentence that proves it.", why: "Shows how big the problem is in one hospital, not just one chart.", href: "/app/scan", c: "#ff8a3d" },
      { icon: ListChecks, name: "Worklist", what: "Every unfinished follow-up across patients, sorted by how late it is. Each role sees its own queue.", why: "The doctor sees decisions, the coordinator sees scheduling, the supervisor sees risk.", href: "/app", c: "#ff8a3d" },
      { icon: Mic, name: "Visit mode", what: "Listens to a visit and compares what the doctor said with what was written down.", why: "Catches the MRI that was promised out loud and never ordered.", href: "/app/visit", c: "#ff8a3d" },
      { icon: GitCompareArrows, name: "Proof check", what: "Puts the recommendation next to the later visit that looks like follow-up, and shows why it isn't.", why: "A knee appointment does not close a lung scan, even if the chart says “seen.”", href: "/app/scan", c: "#ff8a3d" },
    ],
  },
  {
    title: "Understand the case",
    lead: "One patient's whole story in one place, with every statement tied to its source.",
    c: "#4cc9ff",
    items: [
      { icon: FileSearch, name: "Case page with sources", what: "Why each test was ordered, what came back, and what is still open. Click any line to see the exact passage.", why: "No guessing. Missing information is shown as missing.", href: "/app/cases/pat_rosa_delgado", c: "#4cc9ff" },
      { icon: MessageCircleQuestion, name: "Ask the case", what: "Ask a plain question and get an answer that quotes the record. If the record doesn't say, it says so.", why: "Faster than reading six documents, and it never makes things up.", href: "/app/cases/pat_rosa_delgado", c: "#4cc9ff" },
      { icon: History, name: "Time machine", what: "Replay a case day by day and see the day CareThread would have flagged the miss, next to the day it was actually caught.", why: "Turns “it was missed” into “it sat unbooked for 7 months, and here is the day we would have flagged it.”", href: "/app/cases/pat_rosa_delgado?timemachine=1", c: "#4cc9ff" },
    ],
  },
  {
    title: "Move it forward",
    lead: "Help the right person take the next step, with a human approving everything.",
    c: "#a08cff",
    items: [
      { icon: CalendarCheck2, name: "Morning briefing", what: "A coordinator's top five for today: what to do, why it's first, and the one-click next step.", why: "Makes CareThread part of the workday, not just a report.", href: "/app/today", c: "#a08cff" },
      { icon: Languages, name: "Explain to patient", what: "A plain-language message in the patient's language. Nothing reaches them until a clinician approves it.", why: "Patients act on what they understand.", href: "/app/cases/pat_dennis_kowalski", c: "#a08cff" },
      { icon: PhoneCall, name: "Call patient", what: "A simulated call that reads the approved message and records what the patient says back.", why: "“Nobody ever called me” becomes a barrier the team can fix.", href: "/app/cases/pat_dennis_kowalski", c: "#a08cff" },
      { icon: Users, name: "Patient replies", what: "The patient taps “I need a ride” or “Cost worries me,” and it appears on the staff worklist right away.", why: "Barriers are the most common reason follow-up fails.", href: "/app/patient-view", c: "#a08cff" },
    ],
  },
  {
    title: "Close it with proof",
    lead: "A follow-up only closes when a record shows it happened.",
    c: "#3be48b",
    items: [
      { icon: BadgeCheck, name: "Closed with evidence", what: "When the new report arrives, CareThread matches it to the original request and a clinician signs off.", why: "Scheduled is not attended. Attended is not done.", href: "/app/cases/pat_rosa_delgado", c: "#3be48b" },
      { icon: Route, name: "Open loops", what: "Every test ordered, and whether its result came back and was reviewed.", why: "See every loop that is still open at a glance.", href: "/app/loops", c: "#3be48b" },
      { icon: ShieldCheck, name: "Measured quality", what: "Accuracy scored against hand-labeled answers on 25 fictional cases. Every score shows its sample size.", why: "Measured, not claimed.", href: "/app/quality", c: "#3be48b" },
      { icon: Cable, name: "Connects to other tools", what: "MCP tools for AI agents, FHIR task export, and an A2A agent card.", why: "Fits into the systems a hospital already runs.", href: "/app/integrations", c: "#3be48b" },
    ],
  },
];

export function FeaturesPage() {
  return (
    <SitePage>
      <section className="mx-auto max-w-[980px] px-5 pt-[8vh] pb-[8vh] sm:px-8">
        <Reveal>
          <div className="font-mono text-[11px] tracking-[0.18em] text-[#4cc9ff]">FEATURES</div>
          <h1 className="mt-5 text-[clamp(38px,6vw,80px)] leading-[0.98] font-semibold tracking-[-0.045em]">Everything CareThread does, in plain words.</h1>
          <p className="mt-6 max-w-[640px] text-[18px] leading-relaxed text-[#b9c2e6]">Four jobs: find what slipped, understand the case, move it forward, and close it with proof. Every feature below opens in the live app with fictional patients.</p>
        </Reveal>
        <Reveal delay={150}>
          <div className="mt-8 flex flex-wrap gap-2">
            {GROUPS.map((g) => (
              <a key={g.title} href={`#${g.title.split(" ")[0].toLowerCase()}`} className="rounded-full border border-white/15 px-4 py-1.5 text-[13.5px] text-[#c7d0ea] transition-colors hover:bg-white/5" style={{ borderColor: `${g.c}55` }}>
                {g.title}
              </a>
            ))}
          </div>
        </Reveal>
      </section>

      {GROUPS.map((g, gi) => (
        <section key={g.title} id={g.title.split(" ")[0].toLowerCase()} className={`scroll-mt-20 px-5 py-[9vh] sm:px-8 ${gi % 2 ? "bg-[#0a1024]" : ""}`}>
          <div className="mx-auto max-w-[1180px]">
            <Reveal>
              <div className="font-mono text-[11px] tracking-[0.18em]" style={{ color: g.c }}>
                0{gi + 1} · {g.title.toUpperCase()}
              </div>
              <h2 className="mt-3 max-w-[720px] text-[clamp(26px,3.4vw,42px)] leading-[1.05] font-semibold tracking-[-0.035em]">{g.lead}</h2>
            </Reveal>
            <div className="mt-10 grid gap-3 md:grid-cols-2">
              {g.items.map((f, i) => (
                <Reveal key={f.name} delay={i * 70} className="h-full">
                  <a href={f.href} className="group flex h-full flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-6 transition-all duration-300 hover:-translate-y-1 hover:border-white/25 hover:bg-white/[0.05]">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: `${f.c}1f`, color: f.c }}>
                        <f.icon size={19} />
                      </span>
                      <span className="text-[19px] font-semibold tracking-tight">{f.name}</span>
                      <ArrowUpRight size={17} className="ml-auto text-[#5d6a90] transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#eef2ff]" />
                    </div>
                    <p className="mt-4 text-[15.5px] leading-relaxed text-[#dfe4f7]">{f.what}</p>
                    <p className="mt-2 text-[14px] leading-relaxed text-[#8a95bb]">
                      <span className="font-medium" style={{ color: f.c }}>
                        Why it matters:{" "}
                      </span>
                      {f.why}
                    </p>
                    <span className="mt-auto pt-4 text-[13px] font-medium text-[#9aa6c8] group-hover:text-[#eef2ff]">Try it →</span>
                  </a>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      ))}

      <section className="px-5 py-[12vh] text-center sm:px-8">
        <Reveal>
          <p className="mx-auto max-w-[760px] text-[clamp(28px,4vw,48px)] leading-[1.05] font-semibold tracking-[-0.035em]">AI reads. Rules decide. A clinician signs off.</p>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#9aa6c8]">All patients are fictional. Every message is simulated. CareThread supports clinical judgment; it is not a medical device.</p>
          <a href="/app" className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-[#4cc9ff] px-6 text-[15px] font-semibold text-[#04121a] transition-transform hover:scale-[1.03]">
            Open the app <ArrowUpRight size={16} />
          </a>
        </Reveal>
      </section>
    </SitePage>
  );
}
