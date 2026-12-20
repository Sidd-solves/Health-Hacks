/** Read the patient's name and birth date from a record's header, so a person can start a new case from it. */
const MONTHS = "january february march april may june july august september october november december".split(" ");

export function readDob(text: string): string | null {
  const m = /\b(?:DOB|D\.O\.B\.?|Date of birth|Birth ?date|Born)\s*[:#-]?\s*([0-9]{1,4}[/.-][0-9]{1,2}[/.-][0-9]{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4})/i.exec(text);
  if (!m) return null;
  const v = m[1];
  let y: number, mo: number, d: number;
  const iso = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(v);
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(v);
  const word = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(v);
  if (iso) [y, mo, d] = [+iso[1], +iso[2], +iso[3]];
  else if (us) [mo, d, y] = [+us[1], +us[2], +us[3] < 100 ? 1900 + +us[3] : +us[3]];
  else if (word) {
    mo = MONTHS.findIndex((x) => x.startsWith(word[1].toLowerCase().slice(0, 3))) + 1;
    [d, y] = [+word[2], +word[3]];
  } else return null;
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 1900)) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function readName(text: string): string | null {
  const m = /\b(?:Patient(?: name)?|Name)\s*:\s*([A-Za-z][A-Za-z.'-]*(?:,? [A-Za-z][A-Za-z.'-]*){0,3})/i.exec(text);
  if (!m) return null;
  let n = m[1].replace(/\s+(DOB|MRN|Sex|Age|Date|D\.O\.B)\b.*$/i, "").trim();
  if (/,/.test(n)) {
    const [last, first] = n.split(",").map((x) => x.trim());
    n = `${first} ${last}`;
  }
  n = n.replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b([A-Z])([A-Z]+)\b/g, (_, a, b) => a + b.toLowerCase());
  return n.length >= 3 ? n : null;
}

export function readIdentity(text: string) {
  return { name: readName(text), dob: readDob(text) };
}

/** A first guess at the record's type from its own headings, shown preselected so a person can change it. */
export function guessType(text: string): import("@/shared/types").DocumentType | null {
  const t = text.slice(0, 1500);
  const rules: [RegExp, import("@/shared/types").DocumentType][] = [
    [/\b(discharge summary|discharged on|discharge diagnos)/i, "discharge"],
    [/\b(consult(ation)? note|reason for consult(ation)?)\b/i, "consult_note"],
    [/\b(IMPRESSION|FINDINGS)\b|\b(CT|MRI|ULTRASOUND|X-RAY|MAMMOGRA\w*|PET)\b.*\b(chest|abdomen|pelvis|brain|head|thyroid|breast|spine|knee|shoulder)\b/i, "imaging_report"],
    [/\b(reference range|ref range|specimen|collected:|result(ed)?:)\b|\b(CBC|BMP|CMP|A1C|TSH|lipid panel)\b.*\b(H|L|normal|high|low)\b/i, "lab_report"],
    [/\b(progress note|office visit|clinic note|HPI|history of present illness|assessment( and plan)?:|A\/P:)/i, "visit_note"],
    [/\b(referral (to|for)|referring provider|reason for referral)\b/i, "referral"],
    [/\b(appointment (scheduled|confirmed|reminder)|your appointment|check-?in time)\b/i, "appointment"],
    [/\b(portal message|patient message|from: .*patient|sent from my)\b/i, "patient_message"],
    [/\b(orders?:|order(ed)? (date|by)|requisition)\b/i, "order"],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? null;
}

/** A title from the record's own first heading ("PROGRESS NOTE" -> "Progress note"), skipping the patient header. */
export function guessTitle(text: string): string | null {
  const line = text
    .split(/\n/)
    .map((l) => l.trim())
    .find((l) => l.length >= 4 && l.length <= 70 && !/^(patient|name|dob|mrn|date|signed|fictional)\b/i.test(l) && !/:\s*\S/.test(l));
  if (!line) return null;
  const t = line.replace(/[:#*=_-]+$/g, "").trim();
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
}
