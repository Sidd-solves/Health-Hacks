/**
 * Live catcher for Visit mode: finds tests, referrals and plans said out loud, line by line, while
 * the visit is still going. Plain rules, no AI, so it works offline and costs nothing. Claude reads
 * the whole conversation afterwards (and live, when live AI is on); this keeps the room honest
 * in the meantime.
 *
 * Every catch quotes the exact words heard. Timing is copied as said ("in one month"), and turned
 * into a date only when the words give a clear number and unit.
 */

export type Caught = {
  key: string;
  kind: "imaging" | "lab" | "referral" | "procedure" | "visit" | "medication";
  what: string;
  when?: string;
  dueInDays?: number;
  quote: string;
  time: string;
  line: number;
  by: "rules" | "claude";
};

const T = (re: string) => new RegExp(re, "i");

/** [label, kind, pattern]. Longer, more specific names first. */
const THINGS: [string, Caught["kind"], RegExp][] = [
  ["PET scan", "imaging", T("\\bpet(?:[- ]ct)? scans?\\b")],
  ["CT scan", "imaging", T("\\b(?:ct|cat)(?: scans?)?\\b|\\bcomputed tomography\\b")],
  ["MRI", "imaging", T("\\bmri'?s?\\b|\\bm\\.r\\.i\\.?|\\bmagnetic resonance\\b")],
  ["X-ray", "imaging", T("\\bx[- ]?rays?\\b")],
  ["Ultrasound", "imaging", T("\\bultrasounds?\\b|\\bsonogram\\b")],
  ["Mammogram", "imaging", T("\\bmammograms?\\b")],
  ["Echocardiogram", "imaging", T("\\becho(?:cardiogram)?s?\\b")],
  ["DEXA scan", "imaging", T("\\bdexa\\b|\\bbone density\\b")],
  ["Colonoscopy", "procedure", T("\\bcolonoscop(?:y|ies)\\b")],
  ["Endoscopy", "procedure", T("\\bendoscop(?:y|ies)\\b|\\begd\\b")],
  ["Biopsy", "procedure", T("\\bbiops(?:y|ies)\\b")],
  ["EKG", "procedure", T("\\be[kc]gs?\\b|\\belectrocardiogram\\b")],
  ["Stress test", "procedure", T("\\bstress tests?\\b")],
  ["Sleep study", "procedure", T("\\bsleep study\\b")],
  ["Pulmonary function test", "procedure", T("\\bpulmonary function\\b|\\bpfts?\\b|\\bspirometry\\b")],
  ["Thyroid test", "lab", T("\\bthyroid\\b(?! (?:gland|nodules?|cancer|surgery))|\\btsh\\b")],
  ["A1c", "lab", T("\\ba1c\\b|\\bhemoglobin a1c\\b")],
  ["Cholesterol panel", "lab", T("\\b(?:cholesterol|lipid)(?: panel| test| levels?)?\\b")],
  ["PSA", "lab", T("\\bpsa\\b")],
  ["CBC", "lab", T("\\bcbc\\b|\\bblood count\\b")],
  ["Urine test", "lab", T("\\burine (?:test|sample)\\b|\\burinalysis\\b")],
  ["Blood work", "lab", T("\\bblood ?work\\b|\\bblood (?:tests?|draw|panel)\\b|\\blabs?\\b(?! ?coat)")],
  ["Physical therapy", "referral", T("\\bphysical therapy\\b|\\bphysio(?:therapy)?\\b|\\bpt referral\\b")],
  ["Referral", "referral", T("\\breferr?(?:al|ing|ed)?\\b|\\b(?:see|seeing) (?:a|the|an) ((?:[a-z]+ )?(?:[a-z]+(?:ologist|ist)|surgeon|specialist))\\b")],
  ["Vaccine", "medication", T("\\b(?:vaccine|flu shot|booster|tetanus shot|shingles shot)s?\\b")],
  ["Follow-up visit", "visit", T("\\b(?:follow[- ]?up (?:visit|appointment)|come back (?:in|and see)|see you (?:again )?(?:in|next)|recheck|re-check|check (?:it|that|this) again)\\b")],
];

/** Words that make it a plan, not small talk ("my MRI last year was fine" is not a plan). */
const PLAN = T("\\b(?:need(?:s|ed)?|should|must|going to|gonna|i'?ll|we'?ll|let'?s|want (?:you )?to|order(?:ing|ed)?|schedul(?:e|ing)|book|get|getting|set (?:you )?up|refer|recheck|repeat|come back|follow[- ]?up|have (?:a|an|your)|due|plan|send(?:ing)?|put (?:in|the)|do (?:a|an|the|some)|start|arrange|request)\\b");
const PAST_ONLY = T("\\b(?:last (?:year|month|week|time)|years? ago|months? ago|already had|had (?:a|an|my) .* (?:before|ago))\\b");

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2, few: 3 };
const UNIT: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };
const numOf = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUM[s.toLowerCase()]);

/** "in one month", "in 6 to 12 months", "next week", "within two weeks", "tomorrow". */
export function timingOf(text: string): { when: string; dueInDays?: number } | undefined {
  const range = text.match(/\b(?:in|within|after)\s+(?:about\s+|around\s+|roughly\s+)?(\d+|[a-z]+)\s*(?:to|-|or)\s*(\d+|[a-z]+)\s+(day|week|month|year)s?\b/i);
  if (range) {
    const a = numOf(range[1]);
    const b = numOf(range[2]);
    if (a && b) return { when: range[0].trim(), dueInDays: Math.round(b * UNIT[range[3].toLowerCase()]) };
  }
  const one = text.match(/\b(?:in|within|after|for)\s+(?:about\s+|around\s+|roughly\s+|another\s+|the next\s+)?(?:a\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few)\s+(day|week|month|year)s?\b/i);
  if (one) {
    const n = numOf(one[1].replace(/\s+of$/i, ""));
    if (n) return { when: one[0].trim(), dueInDays: Math.round(n * UNIT[one[2].toLowerCase()]) };
  }
  const next = text.match(/\b(?:next|in a)\s+(day|week|month|year)\b/i);
  if (next) return { when: next[0].trim(), dueInDays: UNIT[next[1].toLowerCase()] };
  if (/\btomorrow\b/i.test(text)) return { when: "tomorrow", dueInDays: 1 };
  const m = text.match(/\b(?:today|right away|this (?:week|month|year)|as soon as possible|asap|soon)\b/i);
  if (m) return { when: m[0], dueInDays: /week/i.test(m[0]) ? 7 : /month/i.test(m[0]) ? 30 : /year/i.test(m[0]) ? 365 : /soon/i.test(m[0]) ? undefined : 0 };
  return undefined;
}

const BODY = /\b(?:of|on|for)\s+(?:your|the|his|her|their)\s+((?:right|left|lower|upper)\s+)?(shoulder|knee|hip|back|spine|neck|head|brain|chest|lungs?|abdomen|belly|stomach|pelvis|heart|thyroid|liver|kidneys?|ankle|wrist|elbow|hand|foot|breasts?|colon|prostate|skin|eyes?)\b/i;

export function catchLine(text: string, line: number, time: string): Caught[] {
  const clean = text.trim();
  if (!clean || !PLAN.test(clean) || (PAST_ONLY.test(clean) && !/\b(?:again|repeat|another)\b/i.test(clean))) return [];
  const whole = timingOf(clean);
  // Where each thing is named, so each gets the timing said next to it, not another item's.
  const at = THINGS.filter(([l]) => l !== "Follow-up visit").map(([, , re]) => clean.search(re)).filter((i) => i >= 0).sort((a, b) => a - b);
  const body = clean.match(BODY);
  const out: Caught[] = [];
  const seen = new Set<string>();
  for (const [label, kind, re] of THINGS) {
    const m = clean.match(re);
    if (!m) continue;
    // "CT" inside "ECG"-style overlaps and generic matches that a specific one already covers.
    if (label === "Blood work" && out.some((o) => o.kind === "lab")) continue;
    if (label === "Referral" && out.some((o) => o.kind === "referral")) continue;
    if (label === "Follow-up visit" && out.length) continue;
    let what = label;
    if (label === "Referral" && m[1]) what = `Referral to ${m[1].toLowerCase()}`;
    else if (label === "Referral") {
      const to = clean.match(/\breferr?(?:al|ing|ed)?\s+(?:you\s+)?to\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z ]{2,30}?)(?=[,.;!?]|\s+(?:in|for|next|within|and|so|to)\b|$)/i);
      what = to ? `Referral to ${to[1].trim().toLowerCase()}` : "Referral";
    }
    if (kind === "imaging" && body) what = `${label} of the ${(body[1] ?? "").toLowerCase()}${body[2].toLowerCase()}`;
    if (seen.has(what)) continue;
    const from = m.index ?? 0;
    const next = at.find((i) => i > from) ?? clean.length;
    const prev = [...at].reverse().find((i) => i < from) ?? 0;
    const timing = timingOf(clean.slice(from, next)) ?? (prev === 0 && from === at[0] ? timingOf(clean.slice(0, from)) : undefined) ?? (at.length <= 1 ? whole : undefined);
    seen.add(what);
    out.push({ key: `${line}:${what}`, kind, what, when: timing?.when, dueInDays: timing?.dueInDays, quote: clean, time, line, by: "rules" });
  }
  return out;
}

/** Same thing said twice, or caught by both Claude and the rules, shows once (Claude's wording wins). */
export function mergeCaught(all: Caught[]): Caught[] {
  const tidy = (c: Caught): Caught => (c.by === "claude" && c.kind === "referral" && !/^referr/i.test(c.what) ? { ...c, what: `Referral to ${c.what.replace(/^(?:an?|the)\s+/i, "")}` } : { ...c, what: c.what.charAt(0).toUpperCase() + c.what.slice(1) });
  const base = (w: string) => w.toLowerCase().replace(/ of the .*/, "").replace(/^referral to /, "");
  const words = (w: string) => new Set(base(w).split(/[^a-z0-9]+/).filter((x) => x.length > 2));
  const same = (a: Caught, b: Caught) => {
    if (base(a.what) === base(b.what)) return true;
    if (a.line !== b.line || a.kind !== b.kind) return false;
    const wa = words(a.what);
    return [...words(b.what)].some((x) => wa.has(x));
  };
  const out: Caught[] = [];
  for (const raw of all) {
    const c = tidy(raw);
    const i = out.findIndex((o) => same(o, c));
    if (i < 0) {
      out.push(c);
      continue;
    }
    const prev = out[i];
    if (c.by === "claude" && prev.by === "rules") out[i] = { ...c, when: c.when ?? prev.when, dueInDays: c.dueInDays ?? prev.dueInDays };
    else if (!prev.when && c.when) out[i] = { ...prev, when: c.when, dueInDays: c.dueInDays, quote: c.quote, time: c.time, line: c.line };
  }
  return out;
}
