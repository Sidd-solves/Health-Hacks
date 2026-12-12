/**
 * Published guidelines that commonly govern a kind of finding. Reference only: CareThread tracks the
 * report's own recommendation and never replaces it with a guideline (the radiologist's words win).
 * Each entry restates the guideline's general rule in plain words; it is not applied to the patient.
 */
export interface Guideline {
  id: string;
  name: string;
  year: number;
  /** The general rule, in plain words. */
  rule: string;
  /** Rough interval the guideline names, in days (for "sooner / later than the guideline"). */
  days?: [number, number];
}

const G: { match: RegExp; g: Guideline }[] = [
  {
    match: /thyroid nodule|ti-?rads|\bTR[1-5]\b/i,
    g: { id: "tirads", name: "ACR TI-RADS", year: 2017, rule: "TR5 (highly suspicious) nodules 1.0 cm or larger: fine-needle aspiration. TR5 from 0.5 cm: follow-up ultrasound.", days: [0, 60] },
  },
  {
    match: /lung-?rads|screening.*nodule|nodule.*screening|low-dose ct/i,
    g: { id: "lungrads", name: "ACR Lung-RADS v2022", year: 2022, rule: "Category 4A (suspicious): low-dose CT in 3 months; PET/CT may be used when the solid part is 8 mm or larger.", days: [80, 100] },
  },
  {
    match: /pulmonary nodule|lung nodule|(?:solid|subsolid|ground.?glass) nodule|nodule.*(?:lobe|lung)|(?:rul|rml|rll|lul|lll)\b.*nodule/i,
    g: { id: "fleischner", name: "Fleischner Society", year: 2017, rule: "Single solid nodule 6–8 mm in an adult: CT at 6–12 months, then consider CT at 18–24 months.", days: [180, 365] },
  },
  {
    match: /adrenal/i,
    g: { id: "acr-adrenal", name: "ACR Incidental Findings: adrenal", year: 2017, rule: "Indeterminate 1–4 cm adrenal nodule with no prior imaging: dedicated adrenal CT or MRI; if not done, imaging at 12 months.", days: [300, 400] },
  },
  {
    match: /renal cyst|bosniak|renal (?:lesion|mass)/i,
    g: { id: "bosniak", name: "Bosniak classification v2019", year: 2019, rule: "Bosniak IIF cysts: imaging at 6 and 12 months, then yearly for 5 years. Bosniak II: no follow-up.", days: [150, 210] },
  },
  {
    match: /bi-?rads (?:category )?3|probably benign/i,
    g: { id: "birads3", name: "ACR BI-RADS, category 3", year: 2013, rule: "Probably benign: short-interval follow-up, usually at 6 months, then 12 and 24 months.", days: [150, 210] },
  },
  {
    match: /abdominal aortic aneurysm|\baaa\b|infrarenal aort/i,
    g: { id: "svs-aaa", name: "SVS AAA guideline", year: 2018, rule: "AAA 4.0–4.9 cm: ultrasound every 12 months. 5.0–5.4 cm: every 6 months.", days: [330, 400] },
  },
  {
    match: /tubular adenoma|adenoma.*(?:colon|polyp)|colonoscopy.*surveil/i,
    g: { id: "usmstf", name: "US Multi-Society Task Force", year: 2020, rule: "1–2 tubular adenomas under 10 mm: repeat colonoscopy in 7–10 years.", days: [2555, 3650] },
  },
  {
    match: /aortic stenosis|aortic valve.*(?:velocity|gradient)/i,
    g: { id: "acc-as", name: "ACC/AHA valvular heart disease", year: 2020, rule: "Mild aortic stenosis: echocardiogram every 3–5 years; moderate: every 1–2 years.", days: [365, 1825] },
  },
  {
    match: /adnexal|ovarian (?:cyst|lesion)|o-?rads|mural nodul/i,
    g: { id: "orads", name: "ACR O-RADS US", year: 2022, rule: "A cyst with a solid part raises the risk category; pelvic MRI is commonly used to characterize it.", days: [0, 120] },
  },
  {
    match: /liver lesion|hepatic lesion|segment \d+ .*lesion/i,
    g: { id: "acr-liver", name: "ACR Incidental Findings: liver", year: 2017, rule: "Indeterminate liver lesion over 1 cm without benign features: characterize with multiphase MRI or CT.", days: [0, 90] },
  },
];

export const GUIDELINES = G.map((x) => x.g);

export function guidelineFor(text: string): Guideline | null {
  return G.find((x) => x.match.test(text))?.g ?? null;
}

/** "Same as", "sooner than" or "later than" the guideline, from the report's own window. */
export function compareToGuideline(g: Guideline, reportDays: [number, number] | null): "matches" | "sooner" | "later" | null {
  if (!g.days || !reportDays) return null;
  if (reportDays[1] < g.days[0]) return "sooner";
  if (reportDays[0] > g.days[1]) return "later";
  return "matches";
}
