"""
Generated fictional cases for the large accuracy run (Phase 1).

Each case is written from its answer key, never the other way round: the generator first decides the
truth (which finding, which recommendation, which timing, what happens next), then writes documents
that state it in clinical wording, then writes
  case.json      the documents and their four dates
  labels.json    the golden answers, with windows computed by the same rules as src/engine/rules/timing.ts
  scripted.json  what a correct model would answer per (step, document), so the labels can be checked
                 for free with the labeled test double before any paid run
Deterministic (seeded), so a given range of case numbers always produces the same cases.

Usage: python3 scripts/gen-cases/generate.py START END      e.g. 1 150   (writes gen-001 .. gen-150)
"""
import calendar
import datetime as dt
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
CASES = os.path.join(ROOT, "data", "fictional", "cases")
sys.path.insert(0, os.path.join(ROOT, "scripts", "scripted-cases"))
from build import ctx, inc, finding, rec, interval, unspecified, rev, assess, bar, barrier, ec, write_case  # noqa: E402

GRACE_DAYS = 30  # CONFIG.singleDateGraceDays

# ------------------------------------------------------------------ date math (mirrors rules/timing.ts)
def d(s):
    return dt.date.fromisoformat(s[:10])


def add(iso, value, unit):
    x = d(iso)
    if unit in ("days", "weeks"):
        return (x + dt.timedelta(days=value * (7 if unit == "weeks" else 1))).isoformat()
    months = value * (12 if unit == "years" else 1)
    m0 = x.month - 1 + months
    y = x.year + m0 // 12
    m = m0 % 12 + 1
    day = min(x.day, calendar.monthrange(y, m)[1])
    return dt.date(y, m, day).isoformat()


def window(anchor, t):
    if t["kind"] == "unspecified":
        return None
    lo = add(anchor, t["min"], t["unit"])
    hi = add(anchor, t["max"] if t["max"] is not None else t["min"], t["unit"])
    return lo, hi


def overdue_after(w):
    lo, hi = w
    return add(hi, GRACE_DAYS, "days") if lo == hi else hi


def due_state(now, w):
    if w is None:
        return "needs_clarification"
    lo, _ = w
    if d(now) < d(lo):
        return "upcoming"
    if d(now) <= d(overdue_after(w)):
        return "due"
    return "overdue"


def us(iso):  # 2026-03-09 -> 03/09/2026
    x = d(iso)
    return f"{x.month:02d}/{x.day:02d}/{x.year}"


# ------------------------------------------------------------------ vocab
FIRST_F = ["Maria", "Linh", "Grace", "Aisha", "Mei", "Fatima", "Olga", "Sofia", "Beatriz", "Priya", "Elena", "Hannah", "Nadia", "Lucia", "Zainab", "Ruth", "Noor", "Esther", "Ingrid", "Rosalind", "Teresa", "Yuki", "Adaeze", "Carmen"]
FIRST_M = ["James", "Ahmed", "Tomasz", "Robert", "Carlos", "Kwame", "Hiroshi", "Samuel", "Marcus", "Yusuf", "Diego", "Patrick", "Ivan", "Theo", "Andre", "Gabriel", "Malik", "Raul", "Desmond", "Arjun", "Mateo", "Sergei", "Bao", "Emeka"]
LAST = ["Alvarez", "Nguyen", "Okonkwo", "Kowalczyk", "Haddad", "Thompson", "Rossi", "Chen", "Mensah", "Ivanova", "Patel", "Garcia", "Sato", "Mbeki", "Larsen", "OBrien", "Hassan", "Silva", "Novak", "Reyes", "Abara", "Friedman", "Kaur", "Moreau", "Yilmaz", "Andersen", "Diallo", "Park", "Costa", "Whitfield", "Lindqvist", "Okafor", "Brennan", "Castillo", "Duarte", "Fischer", "Gallagher", "Huang", "Iqbal", "Jensen"]
CLINICIANS = ["Amara Chen", "Thomas Whitfield", "Lena Ortiz", "Raj Patel", "Helen Osei", "Victor Lindgren", "Sofia Marquez", "Daniel Brooks"]
RADIOLOGISTS = ["Naveen Rao", "Ellen Marchetti", "Samuel Okoro", "Ingrid Halvorsen", "Marcus Webb", "Julia Tanaka", "Omar Farouk", "Renee Dubois"]
SITES_ORG = ["Pinecrest Regional Medical Center", "Bayside Diagnostic Imaging", "Lakeview Imaging Center", "Cedar Hollow Hospital", "Northgate Medical Center", "Riverbend Outpatient Imaging"]

# A follow-up kind: the incidental finding, how the report phrases the recommendation, and what a later
# completing exam looks like. {T} is the timing phrase. kw = word that must appear in the task title.
KINDS = [
    dict(key="lung", exam="CT CHEST WITHOUT CONTRAST", title="Chest CT, noncontrast", modality="CT", site="chest", indication="Cough and fever, eval pneumonia.",
         finding="{n} mm solid nodule, {side} upper lobe", findingline="Lungs: {n} mm solid nodule in the {side} upper lobe (series 3, image {img}). No consolidation.",
         rec="Recommend follow-up chest CT {T}.", recmod="CT", recsite="chest", kw="chest CT", lat=True, sex=None,
         later_exam="CT CHEST WITHOUT CONTRAST", later_title="CT chest follow-up", later_line="Previously noted {n} mm {side} upper lobe nodule is unchanged.",
         other_exam="CT HEAD WITHOUT CONTRAST", other_title="CT head without contrast", other_line="No acute intracranial abnormality."),
    dict(key="renal", exam="CT ABDOMEN AND PELVIS WITH IV CONTRAST", title="CT abdomen and pelvis with contrast", modality="CT", site="abdomen and pelvis", indication="Left lower quadrant pain, eval diverticulitis.",
         finding="{n} cm minimally complex {side} renal cyst (Bosniak IIF)", findingline="Kidneys: {n} cm minimally complex cystic lesion in the {side} kidney with thin septations.",
         rec="Recommend follow-up renal ultrasound {T} to document stability.", recmod="ultrasound", recsite="kidney", kw="renal", lat=True, sex=None,
         later_exam="ULTRASOUND RENAL", later_title="Renal ultrasound follow-up", later_line="The {n} cm {side} renal cyst is stable in size and appearance.",
         other_exam="ULTRASOUND THYROID", other_title="Ultrasound thyroid", other_line="Mildly heterogeneous thyroid gland. No discrete nodule."),
    dict(key="adrenal", exam="CT ABDOMEN WITH IV CONTRAST", title="CT abdomen with contrast", modality="CT", site="abdomen", indication="Epigastric pain.",
         finding="{n} cm indeterminate {side} adrenal nodule", findingline="Adrenals: {n} cm indeterminate nodule of the {side} adrenal gland.",
         rec="Recommend dedicated adrenal protocol CT {T}.", recmod="CT", recsite="adrenal", kw="adrenal", lat=True, sex=None,
         later_exam="CT ADRENAL PROTOCOL", later_title="CT adrenal protocol", later_line="The {n} cm {side} adrenal nodule is stable, consistent with adenoma.",
         other_exam="CT CHEST WITHOUT CONTRAST", other_title="Chest CT, noncontrast", other_line="No pulmonary nodule or consolidation."),
    dict(key="thyroid", exam="ULTRASOUND THYROID", title="Ultrasound thyroid", modality="ultrasound", site="thyroid", indication="Palpable neck lump.",
         finding="{n} cm TI-RADS 4 nodule, {side} thyroid lobe", findingline="Thyroid: {n} cm solid hypoechoic nodule in the {side} lobe (TI-RADS 4).",
         rec="Recommend ultrasound-guided FNA biopsy {T}.", recmod="biopsy", recsite="thyroid", kw="FNA", lat=True, sex=None,
         later_exam="ULTRASOUND-GUIDED FNA, THYROID", later_title="Ultrasound-guided FNA thyroid", later_line="Ultrasound-guided fine needle aspiration of the {side} thyroid nodule performed without complication.",
         other_exam="ULTRASOUND ABDOMEN", other_title="Ultrasound abdomen", other_line="Normal liver and gallbladder."),
    dict(key="breast", exam="MAMMOGRAM, DIAGNOSTIC", title="Diagnostic mammogram", modality="mammogram", site="breast", indication="Callback from screening.",
         finding="probably benign focal asymmetry, {side} breast (BI-RADS 3)", findingline="Breast: probably benign focal asymmetry in the {side} breast, upper outer quadrant.",
         rec="Short-interval follow-up diagnostic mammogram of the {side} breast is recommended {T}.", recmod="mammogram", recsite="breast", kw="mammogram", lat=True, sex="f",
         later_exam="MAMMOGRAM, DIAGNOSTIC", later_title="Follow-up diagnostic mammogram", later_line="The {side} breast focal asymmetry is stable. BI-RADS 2.",
         other_exam="ULTRASOUND PELVIS", other_title="Ultrasound pelvis", other_line="Normal uterus and ovaries."),
    dict(key="liver", exam="CT ABDOMEN AND PELVIS WITH IV CONTRAST", title="CT abdomen and pelvis with contrast", modality="CT", site="abdomen and pelvis", indication="Right upper quadrant pain.",
         finding="{n} cm indeterminate hypodense liver lesion, segment {seg}", findingline="Liver: {n} cm indeterminate hypodense lesion in hepatic segment {seg}.",
         rec="Recommend MRI of the liver {T} for characterization.", recmod="MRI", recsite="liver", kw="liver", lat=False, sex=None,
         later_exam="MRI LIVER WITH AND WITHOUT CONTRAST", later_title="MRI liver", later_line="The segment {seg} lesion is a typical benign hemangioma.",
         other_exam="MRI LUMBAR SPINE", other_title="MRI lumbar spine", other_line="Mild degenerative disc disease at L4-L5."),
    dict(key="ovary", exam="ULTRASOUND PELVIS TRANSVAGINAL", title="Ultrasound pelvis", modality="ultrasound", site="pelvis", indication="Pelvic pain.",
         finding="{n} cm complex {side} ovarian cyst", findingline="Ovaries: {n} cm complex cyst in the {side} ovary with a thin septation.",
         rec="Recommend follow-up pelvic ultrasound {T}.", recmod="ultrasound", recsite="pelvis", kw="pelvic ultrasound", lat=True, sex="f",
         later_exam="ULTRASOUND PELVIS TRANSVAGINAL", later_title="Follow-up pelvic ultrasound", later_line="The previously seen {side} ovarian cyst has resolved.",
         other_exam="ULTRASOUND RENAL", other_title="Ultrasound renal", other_line="Normal kidneys. No hydronephrosis."),
    dict(key="aorta", exam="ULTRASOUND AORTA", title="Ultrasound abdominal aorta", modality="ultrasound", site="abdominal aorta", indication="Screening, former smoker.",
         finding="{n} cm infrarenal abdominal aortic aneurysm", findingline="Aorta: infrarenal aneurysm measuring {n} cm in maximal diameter.",
         rec="Recommend surveillance aortic ultrasound {T}.", recmod="ultrasound", recsite="aorta", kw="aortic", lat=False, sex="m",
         later_exam="ULTRASOUND AORTA", later_title="Aortic ultrasound surveillance", later_line="The infrarenal aneurysm measures {n} cm, unchanged.",
         other_exam="ULTRASOUND CAROTID", other_title="Ultrasound carotid", other_line="Mild plaque without significant stenosis."),
    dict(key="cxr", exam="XR CHEST 2 VIEWS", title="Chest x-ray, 2 views", modality="x-ray", site="chest", indication="Cough and fever.",
         finding="{side} lower lobe airspace opacity", findingline="Lungs: patchy airspace opacity in the {side} lower lobe.",
         rec="Recommend follow-up chest radiograph {T} to ensure resolution.", recmod="x-ray", recsite="chest", kw="chest radiograph", lat=True, sex=None,
         later_exam="XR CHEST 2 VIEWS", later_title="Follow-up chest x-ray", later_line="Interval resolution of the {side} lower lobe opacity.",
         other_exam="XR KNEE 3 VIEWS", other_title="X-ray knee", other_line="Mild medial compartment narrowing."),
]

# timing phrasing -> (words used in the report, interval)
TIMINGS = {
    "lung": [("in 6-12 months", 6, 12, "months"), ("in 3 months", 3, None, "months"), ("in 12 months", 12, None, "months"), ("in 6 months", 6, None, "months")],
    "renal": [("in 6 months", 6, None, "months"), ("in 6-12 months", 6, 12, "months"), ("in 1 year", 1, None, "years")],
    "adrenal": [("in 12 months", 12, None, "months"), ("in 6-12 months", 6, 12, "months")],
    "thyroid": [("within 4-6 weeks", 4, 6, "weeks"), ("in 4-6 weeks", 4, 6, "weeks")],
    "breast": [("in 6 months", 6, None, "months")],
    "liver": [("in 3 months", 3, None, "months"), ("in 1-3 months", 1, 3, "months")],
    "ovary": [("in 6-12 weeks", 6, 12, "weeks"), ("in 8 weeks", 8, None, "weeks")],
    "aorta": [("in 3 years", 3, None, "years"), ("in 2-3 years", 2, 3, "years")],
    "cxr": [("in 6-8 weeks", 6, 8, "weeks"), ("in 8 weeks", 8, None, "weeks")],
}

# words the engine's finding description must contain (matches the report's own wording)
FINDING_KW = {"lung": "nodule", "renal": "renal cyst", "adrenal": "adrenal", "thyroid": "nodule", "breast": "asymmetry", "liver": "lesion", "ovary": "ovarian cyst", "aorta": "aneurysm", "cxr": "opacity"}

BARRIERS = [
    ("transportation", "I don't have a way to get to the imaging center right now."),
    ("financial", "I can't afford the copay for another scan this month."),
    ("insurance", "My insurance denied the follow-up scan."),
    ("no_appointment", "I called twice and they had no appointments available."),
    ("language", "The letter about the scan was in English and I could not read it."),
    ("referral_not_received", "Nobody ever called me to schedule it."),
]

UNRELATED_VISITS = [
    ("Orthopedics visit: knee pain", "Reason for visit: right knee pain, worse on stairs.", "Assessment: right knee osteoarthritis. Plan: physical therapy and NSAIDs as needed."),
    ("Dermatology visit: rash", "Reason for visit: itchy rash on both forearms.", "Assessment: contact dermatitis. Plan: topical steroid for two weeks."),
    ("Primary care visit: blood pressure check", "Reason for visit: blood pressure follow-up.", "Assessment: hypertension, controlled. Plan: continue lisinopril."),
    ("Urgent care visit: sore throat", "Reason for visit: sore throat for three days.", "Assessment: viral pharyngitis. Plan: fluids, rest, acetaminophen."),
]

FAMILIES = ["overdue", "overdue", "due_now", "upcoming", "completed", "completed", "false_visit", "wrong_side", "wrong_exam", "barrier", "barrier", "no_followup", "no_timing"]


def build_case(i, rnd):
    kind = rnd.choice(KINDS)
    fam = FAMILIES[i % len(FAMILIES)] if i % 7 else rnd.choice(FAMILIES)
    if fam == "wrong_side" and not kind["lat"]:
        fam = "wrong_exam"
    sex = kind["sex"] or rnd.choice("fm")
    first = rnd.choice(FIRST_F if sex == "f" else FIRST_M)
    last = rnd.choice(LAST)
    cid = f"gen-{i:03d}"
    pid = f"pat_gen{i:03d}_{last.lower()}"
    dob = dt.date(rnd.randint(1946, 1985), rnd.randint(1, 12), rnd.randint(1, 28)).isoformat()
    mrn = f"FIC-{rnd.randint(100000, 999999)}"
    clin = rnd.choice(CLINICIANS)
    rad = rnd.choice(RADIOLOGISTS)
    org = rnd.choice(SITES_ORG)
    side = rnd.choice(["right", "left"])
    other_side = "left" if side == "right" else "right"
    n = rnd.choice(["0.8", "1.2", "1.6", "2.1", "2.4", "3.1"]) if kind["key"] != "lung" else str(rnd.choice([5, 6, 7, 8, 9]))
    if kind["key"] == "aorta":
        n = rnd.choice(["3.2", "3.6", "3.9"])
    fill = dict(n=n, side=side, img=rnd.randint(20, 80), seg=rnd.choice([4, 6, 7, 8]))

    exam_date = (dt.date(2025, 9, 1) + dt.timedelta(days=rnd.randint(0, 240))).isoformat()
    exam_time = f"{rnd.randint(8, 18):02d}:{rnd.choice(['05', '20', '35', '48'])}"
    signed = f"{exam_time[:2]}:{int(exam_time[3:]) // 2 + 10:02d}"

    if fam == "no_timing":
        tw = None
        t = {"kind": "unspecified"}
    else:
        tw, mn, mx, unit = rnd.choice(TIMINGS[kind["key"]])
        t = {"kind": "interval", "min": mn, "max": mx, "unit": unit}
    rec_text = (kind["rec"].replace(" {T}", "") if tw is None else kind["rec"].replace("{T}", tw)).format(**fill)
    finding_desc = kind["finding"].format(**fill)
    finding_line = kind["findingline"].format(**fill)
    w = window(exam_date, t)

    nofu_line = "No follow-up imaging is needed for this finding." if fam == "no_followup" else None
    impression2 = f"2. {finding_desc[0].upper() + finding_desc[1:]}. {nofu_line if nofu_line else rec_text}"
    impression1 = "1. No acute abnormality to explain the presenting symptoms."
    d1_text = "\n".join([
        "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT",
        f"Patient: {last.upper()}, {first.upper()}     MRN: {mrn}     DOB: {us(dob)}",
        "",
        f"{org.upper()} - DEPARTMENT OF RADIOLOGY",
        kind["exam"],
        f"Exam date/time: {us(exam_date)} {exam_time}",
        f"Ordering: {clin}, MD",
        f"Interpreting: {rad}, MD",
        "",
        f"CLINICAL INDICATION: {kind['indication']}",
        "COMPARISON: None.",
        "",
        "FINDINGS:",
        finding_line,
        "Other structures: Unremarkable for age.",
        "",
        "IMPRESSION:",
        impression1,
        impression2,
        "",
        f"Dictated/signed: {rad}, MD   {us(exam_date)} {signed}",
    ])
    docs = [dict(fixtureId=f"{cid}-d1", file="docs/d1-report.txt", type="imaging_report", title=kind["title"], author=f"{rad}, MD", organization=org,
                 occurredAt=f"{exam_date}T{exam_time}:00.000Z", documentedAt=f"{exam_date}T{signed}:00.000Z", availableAt=f"{exam_date}T{signed}:00.000Z",
                 receivedAt=f"{exam_date}T{signed}:30.000Z", sourceName=f"{org} (demo data)", text=d1_text)]

    script = {}
    script[("contextualize_result", kind["title"])] = ctx(kind["modality"], kind["site"], side if kind["lat"] else "none", exam_date, f"Exam date/time: {us(exam_date)} {exam_time}",
                                                          f"No acute abnormality; {finding_desc}." + (" No follow-up needed." if nofu_line else f" {rec_text}"),
                                                          [impression1, impression2], order_ref=kind["exam"])
    if nofu_line:
        script[("find_incidental", kind["title"])] = inc(finding(finding_desc, finding_line, kind["site"], side if kind["lat"] else "none", True, nofu=True, nofu_quote=nofu_line))
    else:
        timing_out = unspecified() if tw is None else interval(tw, mn, mx, unit)
        script[("find_incidental", kind["title"])] = inc(finding(finding_desc, finding_line, kind["site"], side if kind["lat"] else "none", True,
                                                                 recommendation=rec(rec_text, kind["recmod"], kind["recsite"], timing_out)))

    labels = dict(caseId=cid, labeledBy="generator", concerns=[], orders=[], resultLinks=[], evidence=[], barriers=[], conflicts=[], documentIssues=[], missingInfo=[], hedgedPhrases=[])
    label_finding = {"documentFixtureId": f"{cid}-d1", "descriptionIncludes": FINDING_KW[kind["key"]], "incidental": True}
    if nofu_line:
        label_finding["noFollowUpNeeded"] = True
    else:
        lt = {"kind": "unspecified"} if tw is None else {"kind": "interval", "min": {"value": mn, "unit": unit}, **({"max": {"value": mx, "unit": unit}} if mx else {}), "window": list(w)}
        label_finding["recommendation"] = {"quote": rec_text, "timing": lt}
    labels["findings"] = [label_finding]

    expectations = []
    key = kind["kw"]
    later_date = None
    if not nofu_line:
        first_check = add(exam_date, 7, "days")
        expectations.append({"at": first_check, "afterDocuments": [f"{cid}-d1"], "outcome": "open", "dueState": due_state(first_check, w)})

    def later_doc(fid, file, typ, title, text, date):
        return dict(fixtureId=fid, file=file, type=typ, title=title, author=f"{rnd.choice(RADIOLOGISTS if typ == 'imaging_report' else CLINICIANS)}, MD", organization=org,
                    occurredAt=f"{date}T11:00:00.000Z", documentedAt=f"{date}T13:00:00.000Z", availableAt=f"{date}T13:00:00.000Z", receivedAt=f"{date}T13:30:00.000Z",
                    sourceName=f"{org} (demo data)", text=text)

    if fam in ("completed", "wrong_side", "wrong_exam") and w:
        later_date = add(w[0], rnd.randint(0, max(1, (d(w[1]) - d(w[0])).days)), "days")
        if fam == "completed":
            exam, title, line = kind["later_exam"], kind["later_title"], kind["later_line"].format(**fill)
            nofu2 = "No further follow-up is needed."
        elif fam == "wrong_side":
            f2 = dict(fill, side=other_side)
            exam, title, line = kind["later_exam"], kind["later_title"] + f", {other_side}", kind["later_line"].format(**f2).replace("Previously noted", "Newly imaged").replace("is unchanged", "is not seen")
            line = f"Imaging of the {other_side} side only. No abnormality on the {other_side}."
            nofu2 = "No follow-up imaging is needed."
        else:
            exam, title, line = kind["other_exam"], kind["other_title"], kind["other_line"]
            nofu2 = "No follow-up imaging is needed."
        date_line = f"Exam date/time: {us(later_date)} 11:00"
        text2 = "\n".join([
            "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT", f"Patient: {last.upper()}, {first.upper()}     MRN: {mrn}     DOB: {us(dob)}", date_line, "",
            f"{org.upper()} - DEPARTMENT OF RADIOLOGY", exam, f"Ordering: {clin}, MD", "",
            f"COMPARISON: {kind['exam']} {us(exam_date)}." if fam == "completed" else "COMPARISON: None.", "", "FINDINGS:", line, "", "IMPRESSION:", f"1. {line} {nofu2}",
        ])
        docs.append(later_doc(f"{cid}-d2", "docs/d2-later.txt", "imaging_report", title, text2, later_date))
        script[("contextualize_result", title)] = ctx(kind["modality"] if fam != "wrong_exam" else exam.split(" ")[0].lower(), kind["site"] if fam != "wrong_exam" else "other",
                                                      other_side if fam == "wrong_side" else (side if kind["lat"] and fam == "completed" else "none"), later_date, date_line,
                                                      f"{line} {nofu2}", [f"1. {line} {nofu2}"], order_ref=exam)
        script[("find_incidental", title)] = inc(finding(line.rstrip("."), line, kind["site"], "none", False, nofu=True, nofu_quote=nofu2)) if fam == "completed" else inc()
        if fam == "completed":
            script[("review_completion", title)] = rev(assess(f"$TASK[{key}]", "satisfies", [exam, date_line], f"The recommended {kind['recmod']} was performed on {us(later_date)}.", performed=later_date))
            labels["evidence"].append({"taskKey": "fu", "documentFixtureId": f"{cid}-d2", "supports": "completion"})
            expectations.append({"at": add(later_date, 2, "days"), "afterDocuments": [f"{cid}-d2"], "outcome": "evidence_found"})
        else:
            script[("review_completion", title)] = rev(assess(f"$TASK[{key}]", "unrelated_or_against", [exam], "A different exam (other side or body part), not the requested follow-up."))
            labels["evidence"].append({"taskKey": "fu", "documentFixtureId": f"{cid}-d2", "supports": "against"})
            check = add(later_date, 2, "days")
            expectations.append({"at": check, "afterDocuments": [f"{cid}-d2"], "outcome": "open", "dueState": due_state(check, w)})

    if fam == "false_visit" and w:
        later_date = add(w[0], -rnd.randint(10, 40), "days")
        if d(later_date) <= d(exam_date):
            later_date = add(exam_date, 10, "days")
        vt, reason, plan = rnd.choice(UNRELATED_VISITS)
        text2 = "\n".join(["FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT", f"Patient: {last.upper()}, {first.upper()}     MRN: {mrn}     DOB: {us(dob)}", f"Date of visit: {us(later_date)}", "",
                           f"{org.upper()} - OUTPATIENT CLINIC", "VISIT NOTE", "", reason, "", plan, "", f"Signed: {clin}, MD"])
        docs.append(later_doc(f"{cid}-d2", "docs/d2-visit.txt", "visit_note", vt, text2, later_date))
        script[("review_completion", vt)] = rev(assess(f"$TASK[{key}]", "unrelated_or_against", [reason], "This visit was for a different problem, not the requested follow-up."))
        labels["evidence"].append({"taskKey": "fu", "documentFixtureId": f"{cid}-d2", "supports": "against"})
        check = add(later_date, 2, "days")
        expectations.append({"at": check, "afterDocuments": [f"{cid}-d2"], "outcome": "open", "dueState": due_state(check, w)})

    if fam == "barrier" and w:
        later_date = add(w[0], rnd.randint(0, 20), "days")
        bkind, bquote = rnd.choice(BARRIERS)
        text2 = "\n".join(["FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT", f"From: {first} {last} (patient, MRN {mrn})", f"Sent: {us(later_date)}", "", "PATIENT PORTAL MESSAGE", "Subject: follow-up scan", "",
                           f"Hello, I got the reminder about my follow-up {kind['recmod']}. {bquote} What should I do?", "", f"{first}"])
        title2 = "Portal message: follow-up scan"
        docs.append(later_doc(f"{cid}-d2", "docs/d2-message.txt", "patient_message", title2, text2, later_date))
        docs[-1]["author"] = f"{first} {last} (patient)"
        script[("find_barriers", title2)] = bar([barrier(bkind, bquote, "patient", f"$TASK[{key}]")])
        labels["barriers"].append({"kind": bkind, "provenance": "patient_reported", "quote": bquote, "documentFixtureId": f"{cid}-d2"})
        check = add(later_date, 2, "days")
        expectations.append({"at": check, "afterDocuments": [f"{cid}-d2"], "outcome": "open", "dueState": due_state(check, w)})

    # the closing checkpoint ("today" for the case)
    if not nofu_line:
        if fam == "upcoming":
            end = add(w[0], -rnd.randint(5, 25), "days")
            if d(end) <= d(exam_date):
                end = add(exam_date, 8, "days")
        elif fam == "due_now":
            end = add(w[0], 1, "days")
        elif fam == "completed":
            end = add(later_date, 10, "days")
        elif fam == "no_timing":
            end = add(exam_date, 60, "days")
        else:
            end = add(overdue_after(w), rnd.randint(5, 60), "days")
        last_exp = {"at": end, "afterDocuments": [], "outcome": "evidence_found" if fam == "completed" else "open"}
        if fam != "completed":
            last_exp["dueState"] = due_state(end, w)
        if all(e["at"] != end for e in expectations) and d(end) > d(expectations[-1]["at"]):
            expectations.append(last_exp)
        labels["tasks"] = [{"key": "fu", "kind": "follow_up_recommendation", "titleIncludes": key, "expectations": sorted(expectations, key=lambda e: e["at"])}]
        labels["expectNoAlerts"] = False
    else:
        labels["tasks"] = []
        labels["expectNoAlerts"] = True
        end = add(exam_date, 30, "days")

    case = dict(id=cid, title=f"Generated: {fam.replace('_', ' ')}, {kind['key']}", scenarios=[], split="tuning" if i % 2 else "heldout",
                demoStartClock=f"{end}T15:00:00.000Z",
                patient=dict(id=pid, name=f"{first} {last}", dob=dob,
                             careTeam=[dict(userId="usr_amara_chen", name="Dr. Amara Chen", role="clinician", team="Primary Care"),
                                       dict(userId="usr_jordan_pike", name="Jordan Pike", role="coordinator", team="Care Coordination")], caregivers=[]),
                documents=[{k: v for k, v in x.items() if k != "text"} for x in docs], notes=f"Generated case. Family: {fam}. Follow-up kind: {kind['key']}.")
    return cid, case, docs, labels, script


def main():
    a, b = int(sys.argv[1]), int(sys.argv[2])
    ok = 0
    for i in range(a, b + 1):
        rnd = random.Random(1000 + i)
        cid, case, docs, labels, script = build_case(i, rnd)
        out = os.path.join(CASES, cid)
        os.makedirs(os.path.join(out, "docs"), exist_ok=True)
        for x in docs:
            with open(os.path.join(out, x["file"]), "w") as f:
                f.write(x["text"] + "\n")
        json.dump(case, open(os.path.join(out, "case.json"), "w"), indent=1)
        json.dump(labels, open(os.path.join(out, "labels.json"), "w"), indent=1)
        if write_case(cid, script):
            ok += 1
    print(f"generated {ok}/{b - a + 1}")


if __name__ == "__main__":
    main()
