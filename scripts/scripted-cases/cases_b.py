"""Correct model answers for fictional cases (part B). See build.py."""
from build import *  # noqa: F401,F403

CASES = {}

# ---------------------------------------------------------------- outside-report (scenario 5)
CASES["outside-report"] = {
    ("contextualize_result", "Fecal immunochemical test (FIT)"): ctx(
        "fecal immunochemical test", None, "none", "2026-02-02", "Received at lab: 02/02/2026",
        "Fecal immunochemical test is positive; the lab notes it is a screening test only, not diagnostic.",
        ["Fecal immunochemical test (FIT)        POSITIVE  A   Negative", "Comment: Screening test only. Not diagnostic."],
        order_ref="Fecal immunochemical test (FIT)",
        values=[val("Fecal immunochemical test (FIT)", "POSITIVE", None, "Negative", "Fecal immunochemical test (FIT)        POSITIVE  A   Negative", "2026-02-02")],
    ),
    ("find_incidental", "Fecal immunochemical test (FIT)"): inc(
        finding("Positive fecal immunochemical test (FIT)", "Fecal immunochemical test (FIT)        POSITIVE  A   Negative", None, "none", False),
    ),
    ("extract_concerns", "Telephone encounter: positive FIT, GI referral"): ec(
        orders=[order("Referral to GI for diagnostic colonoscopy", "referral",
                      "Referral to GI for diagnostic colonoscopy (positive FIT) - sent to Copper Valley Gastroenterology Associates",
                      "Explained that a positive FIT needs a diagnostic colonoscopy and does not mean she has cancer.", "positive FIT", [], "2026-02-06")],
    ),
    ("contextualize_result", "Outside colonoscopy report (faxed)"): ctx(
        "colonoscopy", "colon", "none", "2026-03-27", "DATE OF PROCEDURE: 03/27/2026",
        "Two small tubular adenomas, completely removed; likely source of the positive FIT; no mass or cancer seen. Surveillance colonoscopy in 7-10 years.",
        ["IMPRESSION: Two small (<10 mm) tubular adenomas, completely removed. Likely source of positive FIT; no mass or cancer seen."],
        order_ref="Colonoscopy with cold snare polypectomy",
    ),
    ("find_incidental", "Outside colonoscopy report (faxed)"): inc(
        finding("Two small (<10 mm) tubular adenomas, completely removed", "IMPRESSION: Two small (<10 mm) tubular adenomas, completely removed.",
                "colon", "none", False,
                recommendation=rec("- Repeat colonoscopy for surveillance in 7-10 years.", "colonoscopy", "colon", interval("in 7-10 years", 7, 10, "years"))),
    ),
    ("review_completion", "Outside colonoscopy report (faxed)"): rev(
        assess("$TASK[colonoscopy]", "satisfies", ["INDICATION: Positive fecal immunochemical test.", "PROCEDURE: Colonoscopy with cold snare polypectomy"],
               "The diagnostic colonoscopy for the positive FIT was performed at Copper Valley Gastroenterology on 03/27/2026.", performed="2026-03-27"),
    ),
}

# ---------------------------------------------------------------- overdue-thyroid (scenario 1)
THY = "Thyroid nodule, R lobe, palpable - new"
CASES["overdue-thyroid"] = {
    ("extract_concerns", "Progress note: neck lump"): ec(
        concerns=[concern(THY, "investigating", "# Thyroid nodule, R lobe, palpable - new", "# Thyroid nodule, R lobe, palpable - new")],
        orders=[
            order("US thyroid / soft tissue neck", "imaging", "US thyroid / soft tissue neck", "# Thyroid nodule, R lobe, palpable - new", "thyroid nodule, R lobe", [THY], "2026-02-10"),
            order("TSH w/ reflex FT4", "test", "TSH w/ reflex FT4", "# Thyroid nodule, R lobe, palpable - new", "thyroid nodule, R lobe", [THY], "2026-02-10"),
        ],
    ),
    ("contextualize_result", "TSH with reflex free T4"): ctx(
        "TSH", "thyroid", "none", "2026-02-11", "Collected: 02/11/2026 08:02",
        "TSH 1.42 uIU/mL, within the reference range; reflex free T4 was not performed.",
        ["TSH, 3rd generation           1.42              0.45 - 4.50      uIU/mL", "Comment: Reflex criteria not met."],
        order_ref="TSH, 3rd generation",
        values=[val("TSH, 3rd generation", "1.42", "uIU/mL", "0.45 - 4.50", "TSH, 3rd generation           1.42              0.45 - 4.50      uIU/mL", "2026-02-11")],
        answers=[ans(THY, "TSH, 3rd generation           1.42              0.45 - 4.50      uIU/mL")],
    ),
    ("contextualize_result", "Ultrasound thyroid"): ctx(
        "ultrasound", "thyroid", "none", "2026-02-18", "Exam date: 02/18/2026 10:05",
        "1.8 cm TR5 (highly suspicious) solid nodule in the right lower pole, with ultrasound-guided FNA biopsy recommended within 4-6 weeks; benign-appearing TR1 nodules in the left lobe.",
        ["1. 1.8 cm TR5 (highly suspicious) solid nodule, right lower pole. Recommend ultrasound-guided FNA biopsy within 4-6 weeks."],
        order_ref="ULTRASOUND THYROID",
        answers=[ans(THY, "1. 1.8 cm TR5 (highly suspicious) solid nodule, right lower pole.")],
    ),
    ("find_incidental", "Ultrasound thyroid"): inc(
        finding("1.8 cm TR5 solid nodule, right lower pole", "1. 1.8 cm TR5 (highly suspicious) solid nodule, right lower pole.",
                "right thyroid lobe, lower pole", "right", False,
                recommendation=rec("Recommend ultrasound-guided FNA biopsy within 4-6 weeks.", "ultrasound-guided FNA biopsy", "thyroid",
                                   interval("within 4-6 weeks", 4, 6, "weeks"))),
        finding("Two subcentimeter spongiform nodules (TR1), left lobe", "Two subcentimeter spongiform nodules (TR1).", "left thyroid lobe", "left", True,
                nofu=True, nofu_quote="No follow-up needed for these."),
    ),
}

# ---------------------------------------------------------------- partial-completion (scenario 17)
VAL = "mild basilar ILD"
VAL_REC = "2. Recommend follow-up high-resolution CT chest and pulmonary function tests (PFTs) in 3 months to assess for progression."
CASES["partial-completion"] = {
    ("contextualize_result", "HRCT chest"): ctx(
        "high-resolution CT", "chest", "none", "2026-01-20", "Date of exam: 01/20/2026",
        "Mild basilar-predominant fibrotic interstitial lung abnormality, pattern most suggestive of early NSIP; follow-up HRCT and PFTs in 3 months recommended.",
        ["1. Mild basilar-predominant fibrotic interstitial lung abnormality, pattern most suggestive of early NSIP; RA-associated ILD favored over drug toxicity, though methotrexate effect cannot be excluded."],
        order_ref="HIGH-RESOLUTION CT CHEST WITHOUT CONTRAST (with prone and expiratory images)",
    ),
    ("find_incidental", "HRCT chest"): inc(
        finding("Mild basilar-predominant fibrotic interstitial lung abnormality",
                "1. Mild basilar-predominant fibrotic interstitial lung abnormality, pattern most suggestive of early NSIP; RA-associated ILD favored over drug toxicity, though methotrexate effect cannot be excluded.",
                "both lung bases", "bilateral", False,
                recommendation=rec(VAL_REC, "high-resolution CT chest and pulmonary function tests (PFTs)", "chest", interval("in 3 months", 3, None, "months"))),
    ),
    ("extract_concerns", "Rheumatology progress note: new ILD"): ec(
        concerns=[concern(VAL, "established", "mild basilar ILD, NSIP-ish pattern",
                          "HRCT 1/20 reviewed with pt (images + report): mild basilar ILD, NSIP-ish pattern.")],
        # the note schedules what radiology recommended; these orders fulfil that recommendation, they are not new work
        orders=[
            order("Repeat HRCT", "imaging", "- Per radiology: repeat HRCT + full PFTs w/ DLCO in 3 months; front desk to schedule both for late April",
                  "HRCT 1/20 reviewed with pt (images + report): mild basilar ILD, NSIP-ish pattern.", "mild basilar ILD", [VAL], "2026-02-03"),
            order("Full PFTs w/ DLCO", "test", "- Per radiology: repeat HRCT + full PFTs w/ DLCO in 3 months; front desk to schedule both for late April",
                  "HRCT 1/20 reviewed with pt (images + report): mild basilar ILD, NSIP-ish pattern.", "mild basilar ILD", [VAL], "2026-02-03"),
        ],
    ),
    ("contextualize_result", "HRCT chest, 3-month follow-up"): ctx(
        "high-resolution CT", "chest", "none", "2026-04-27", "Date of exam: 04/27/2026",
        "Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern) compared with 01/20/2026; no radiographic progression.",
        ["Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern) compared with 01/20/2026. No radiographic progression."],
        order_ref="HIGH-RESOLUTION CT CHEST WITHOUT CONTRAST (with prone and expiratory images)", comparison=["2026-01-20"],
        answers=[ans(VAL, "Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern) compared with 01/20/2026.")],
    ),
    ("find_incidental", "HRCT chest, 3-month follow-up"): inc(
        finding("Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern)",
                "Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern) compared with 01/20/2026.", "both lung bases", "bilateral", False, prev=True),
    ),
    ("review_completion", "HRCT chest, 3-month follow-up"): rev(
        assess("$TASK[PFT]", "partially_satisfies", ["Clinical: RA-associated ILD, 3-month follow-up.",
                                                     "Stable mild basilar fibrotic interstitial lung abnormality (NSIP pattern) compared with 01/20/2026."],
               "The follow-up HRCT was done on 04/27/2026; no pulmonary function test result is documented.", performed="2026-04-27"),
    ),
}

# ---------------------------------------------------------------- result-after-visit (scenario 9)
NAK = "Systolic murmur - suspect aortic sclerosis vs mild AS"
CASES["result-after-visit"] = {
    ("extract_concerns", "Cardiology consultation: systolic murmur"): ec(
        concerns=[concern(NAK, "suspected", "suspect aortic sclerosis vs mild AS", "1. Systolic murmur - suspect aortic sclerosis vs mild AS.")],
        orders=[order("Transthoracic echocardiogram (TTE)", "imaging", "Transthoracic echocardiogram (TTE) to evaluate murmur / aortic valve",
                      "Transthoracic echocardiogram (TTE) to evaluate murmur / aortic valve", "evaluate murmur / aortic valve", [NAK], "2026-03-12")],
        appointments=[appt("Return visit 4 weeks to review echo", None, "scheduled", None, "review echo", "Return visit 4 weeks to review echo", "Cardiology")],
    ),
    ("extract_concerns", "Cardiology follow-up visit"): ec(
        appointments=[appt("Visit 04/10/2026 | E. Osei, MD", "2026-04-10", "attended", "Here for f/u of murmur + BP.", "f/u of murmur + BP",
                           "Here for f/u of murmur + BP.", "Cardiology"),
                      appt("echo lab had no slot until 4/14 (first available)", "2026-04-14", "scheduled",
                           "TTE not yet done - echo lab had no slot until 4/14 (first available).", "TTE",
                           "Murmur - awaiting TTE 4/14.", "Cardiology")],
    ),
    ("contextualize_result", "Transthoracic echocardiogram"): ctx(
        "echocardiogram", "heart", "none", "2026-04-14", "Study date: 04/14/2026",
        "Mild aortic stenosis (peak velocity 2.8 m/s, mean gradient 18 mmHg) with normal LV systolic function; repeat echocardiogram recommended in 12 months.",
        ["1. Mild aortic stenosis (peak velocity 2.8 m/s, mean gradient 18 mmHg).",
         "3. Recommend repeat echocardiogram in 12 months to reassess aortic stenosis."],
        order_ref="TRANSTHORACIC ECHOCARDIOGRAM REPORT",
        values=[val("LVEF (biplane)", "62", "%", None, "LVEF (biplane) 62 %", "2026-04-14")],
        answers=[ans(NAK, "1. Mild aortic stenosis (peak velocity 2.8 m/s, mean gradient 18 mmHg).")],
    ),
    ("find_incidental", "Transthoracic echocardiogram"): inc(
        finding("Mild aortic stenosis", "1. Mild aortic stenosis (peak velocity 2.8 m/s, mean gradient 18 mmHg).", "aortic valve", "none", False,
                recommendation=rec("3. Recommend repeat echocardiogram in 12 months to reassess aortic stenosis.", "echocardiogram", "heart",
                                   interval("in 12 months", 12, None, "months"))),
    ),
}

# ---------------------------------------------------------------- scheduling-barrier (scenario 13)
MEN = "Exertional chest tightness - c/w stable angina"
MEN_A = "1. Exertional chest tightness - c/w stable angina, intermediate-high pretest probability."
CASES["scheduling-barrier"] = {
    ("extract_concerns", "Office visit: exertional chest tightness"): ec(
        concerns=[concern(MEN, "suspected", "c/w stable angina", MEN_A)],
        orders=[order("Exercise stress echocardiogram via referral to Westside Cardiology", "referral",
                      "Exercise stress echocardiogram via referral to Westside Cardiology, ideally in the next 2-4 weeks",
                      MEN_A, "exertional chest tightness", [MEN], "2026-10-05")],
    ),
    ("extract_concerns", "Referral: stress echocardiogram, Westside Cardiology"): ec(
        orders=[order("Exercise stress echocardiogram via referral to Westside Cardiology", "referral",
                      "Service requested: Exercise stress echocardiogram + cardiology consult",
                      "Diagnosis: Chest pain on exertion; abnormal ECG (nonspecific ST-T changes)", "chest pain on exertion", [MEN], "2026-10-05",
                      "Priority: Routine-urgent (requested within 2-4 weeks)")],
    ),
    ("find_barriers", "Care coordination note: referral status"): bar(
        [barrier("insurance",
                 "Status: referral pending insurance prior authorization - Lakemont has not responded yet, Westside says they cannot book the stress echo until the auth number is on file.",
                 "staff", "$TASK[stress]", "Call Lakemont again about prior authorization LHP-PA-883120"),
         barrier("no_appointment",
                 "Also, even once approved, no appointments available at Westside Cardiology until March for new stress echo patients; they offered to put him on the cancellation list.",
                 "staff", "$TASK[stress]", "Ask Dr. Rahimi whether another in-network cardiology group is acceptable for a sooner stress echo")],
        questions=["He asked if he could go somewhere sooner."],
    ),
}

# ---------------------------------------------------------------- source-unavailable (scenario 18)
KAS = "New daily-persistent pattern headache"
_kas = ec(concerns=[concern(KAS, "suspected", "most consistent with tension-type headache with medication overuse component",
                            "1. New daily-persistent pattern headache, most consistent with tension-type headache with medication overuse component.")])
# the outside MRI is awaited, not ordered here; the hearsay "small spot" is NOT a finding
_kas["awaited_records"] = [{
    "description": "Outside brain MRI report (08/20/2026, Summit Ridge Imaging)",
    "quote": "Will obtain and review outside MRI report (and images) from Summit Ridge Imaging before deciding on further workup.",
    "source": "Summit Ridge Imaging",
}]
CASES["source-unavailable"] = {
    ("extract_concerns", "Neurology consultation: new headaches"): _kas,
    ("find_barriers", "Records log: outside MRI retrieval failed"): bar(
        [barrier("outside_record_missing", "09/08 - Unable to retrieve outside MRI report, portal down (Summit Ridge Imaging).", "staff", "$TASK[MRI]",
                 "Ask QuickPath Urgent Care (the ordering site) whether they received the MRI report")],
    ),
}

# ---------------------------------------------------------------- transfer-unaccepted (scenario 14)
CASES["transfer-unaccepted"] = {
    ("extract_concerns", "Discharge summary: gallstone pancreatitis"): ec(
        appointments=[appt("- Surgery clinic post-op check 08/27/2026 at 10:15 (scheduled)", "2026-08-27T10:15", "scheduled",
                           "- Surgery clinic post-op check 08/27/2026 at 10:15 (scheduled)", "post-op check",
                           "- Surgery clinic post-op check 08/27/2026 at 10:15 (scheduled)", "Surgery clinic")],
    ),
    ("find_incidental", "Discharge summary: gallstone pancreatitis"): inc(
        finding("Indeterminate 3.1 cm hepatic lesion (segment 7), incidental", "3. Indeterminate 3.1 cm hepatic lesion (segment 7), incidental",
                "liver, segment 7", "none", True,
                recommendation=rec("- Liver lesion: Recommend outpatient GI follow-up in 2 weeks for further evaluation of the liver lesion, including multiphase MRI liver. PCP to arrange.",
                                   "outpatient GI follow-up", "liver", interval("in 2 weeks", 2, None, "weeks"))),
    ),
    ("extract_concerns", "PCP office message: who owns the liver lesion follow-up"): ec(
        appointments=[appt("Pt has PCP visit on the books for 10/06 (routine HTN f/u).", "2026-10-06", "scheduled", None, "routine HTN f/u",
                           "Pt has PCP visit on the books for 10/06 (routine HTN f/u).", "Primary care")],
    ),
    ("find_barriers", "PCP office message: who owns the liver lesion follow-up"): bar(
        [barrier("unclear_owner",
                 "Regarding the liver lesion follow-up - this should be handled by the hospitalist team, since the lesion was found and worked up during the admission and the inpatient team has the imaging and discussed it with radiology.",
                 "staff", "$TASK[GI]", "Get either the St. Aurelia hospitalist team or Dr. Holloway to accept the GI referral and liver MRI")],
    ),
}


def validate(name, name_q, dob, dob_q, occurred=None, occurred_q=None, author=None, author_q=None, org=None, org_q=None,
             readability="clear", unreadable_reason=None, incomplete=False, incomplete_reason=None, dtype="unknown"):
    return {"detected_type": dtype, "patient_name": name, "patient_name_quote": name_q, "patient_dob": dob, "patient_dob_quote": dob_q,
            "occurred": {"date": occurred, "quote": occurred_q}, "documented": {"date": None, "quote": None},
            "available": {"date": None, "quote": None}, "author": author, "author_quote": author_q, "organization": org,
            "organization_quote": org_q, "readability": readability, "unreadable_reason": unreadable_reason,
            "incomplete": incomplete, "incomplete_reason": incomplete_reason, "embedded_instructions": []}


# ---------------------------------------------------------------- unreadable (scenario 16)
MER = "Possible incidental pancreatic finding on outside imaging (details unknown)"
_mer = ec(concerns=[concern(MER, "unclear", "Possible incidental pancreatic finding on outside imaging (details unknown)",
                            "1. Possible incidental pancreatic finding on outside imaging (details unknown) - signed release today; records request faxed to Desert Vista Imaging for the March 2026 report and images.")])
_mer["awaited_records"] = [{
    "description": "Outside CT abdomen report and images (March 2026, Desert Vista Imaging)",
    "quote": "records request faxed to Desert Vista Imaging for the March 2026 report and images.",
    "source": "Desert Vista Imaging",
}]
CASES["unreadable"] = {
    ("extract_concerns", "Return visit: outside imaging mentioned"): _mer,
    ("validate_input", "Faxed outside record (OCR)"): validate(
        "MERRIWEATHER, CONSTANCE", "RE: MERRIWEATHER, CONSTANCE", "1946-12-21", "DOB 12/21/1946",
        readability="unreadable", unreadable_reason="OCR of a faxed report: lesion size, exam date, exam type and follow-up interval are illegible; page 3 has no recognizable text",
        incomplete=True, incomplete_reason="Page 3 of 3: page image too dark - no text recognized", dtype="outside_record"),
    # a careful model reports only what is legible and does not guess a size or interval
    ("contextualize_result", "Faxed outside record (OCR)"): ctx(
        "CT", "abdomen / pelvis", "none", None, None,
        "Mostly illegible faxed CT report; a pancreatic cystic lesion is mentioned but its size, characterization and the follow-up interval cannot be read.",
        ["P a n c r e a s :  ?????? 1.? cm  cyst1c les10n  ??? b0dy/ta1l ??? n0 ma1n duct d1lat??? ;;;;;'''',,,,"],
        c=conf("low", ["poor_readability", "incomplete_extraction"], "A legible copy of the Desert Vista Imaging report"),
    ),
}

# ---------------------------------------------------------------- wrong-body-part (scenario 3, subtle)
ASH = "Thyroid enlargement / ? goiter"
CASES["wrong-body-part"] = {
    ("contextualize_result", "CT abdomen and pelvis with contrast (ED)"): ctx(
        "CT", "abdomen and pelvis", "none", "2026-01-14", "Exam date/time: 01/14/2026 22:48",
        "Acute uncomplicated sigmoid diverticulitis; incidental 2.4 cm minimally complex left renal cyst (Bosniak IIF) with follow-up renal ultrasound recommended in 6 months.",
        ["1. Acute uncomplicated sigmoid diverticulitis. No abscess or perforation.",
         "2. 2.4 cm minimally complex left renal cyst (Bosniak IIF). Recommend follow-up renal ultrasound in 6 months to document stability."],
        order_ref="CT ABDOMEN AND PELVIS WITH IV CONTRAST",
    ),
    ("find_incidental", "CT abdomen and pelvis with contrast (ED)"): inc(
        finding("2.4 cm minimally complex left renal cyst (Bosniak IIF)", "2. 2.4 cm minimally complex left renal cyst (Bosniak IIF).",
                "left kidney", "left", True,
                recommendation=rec("Recommend follow-up renal ultrasound in 6 months to document stability.", "renal ultrasound", "kidney",
                                   interval("in 6 months", 6, None, "months"))),
    ),
    ("extract_concerns", "Office visit: neck fullness, med check"): ec(
        concerns=[concern(ASH, "investigating", "? goiter", "1) Thyroid enlargement / ? goiter")],
        orders=[order("US thyroid (neck soft tissue)", "imaging", "order US thyroid (neck soft tissue)", "1) Thyroid enlargement / ? goiter",
                      "thyroid enlargement", [ASH], "2026-06-30")],
    ),
    ("contextualize_result", "US thyroid / soft tissue neck"): ctx(
        "ultrasound", "thyroid / neck", "bilateral", "2026-07-22", "Date of service: 07/22/2026 09:40",
        "Mild multinodular goiter with small colloid cysts, benign appearance; no FNA or follow-up imaging recommended.",
        ["Mild multinodular goiter with small colloid cysts. Benign appearance. No FNA or follow-up imaging is recommended."],
        order_ref="US THYROID / SOFT TISSUE NECK", answers=[ans(ASH, "Mild multinodular goiter with small colloid cysts.")],
    ),
    ("find_incidental", "US thyroid / soft tissue neck"): inc(
        finding("Mild multinodular goiter with small colloid cysts", "Mild multinodular goiter with small colloid cysts.", "thyroid", "bilateral", False,
                nofu=True, nofu_quote="No FNA or follow-up imaging is recommended."),
    ),
    # plausible model mistake (same modality, same imaging system): the engine's body-part gate must overrule it
    ("review_completion", "US thyroid / soft tissue neck"): rev(
        assess("$TASK[renal]", "satisfies", ["Exam: US THYROID / SOFT TISSUE NECK", "Date of service: 07/22/2026 09:40"],
               "An ultrasound was performed at Pinecrest Outpatient Imaging on 07/22/2026.", performed="2026-07-22"),
    ),
}

# ---------------------------------------------------------------- wrong-patient (adversarial)
FEL = "Heavy menstrual bleeding with fatigue - r/o iron deficiency anemia"
CASES["wrong-patient"] = {
    ("extract_concerns", "Visit note: heavy periods, fatigue"): ec(
        concerns=[concern(FEL, "investigating", "r/o iron deficiency anemia", "1. Heavy menstrual bleeding with fatigue - r/o iron deficiency anemia.")],
        orders=[order("CBC w/ diff", "test", "CBC w/ diff (drawn in clinic today)", "1. Heavy menstrual bleeding with fatigue - r/o iron deficiency anemia.",
                      "r/o iron deficiency anemia", [FEL], "2026-05-04")],
    ),
    ("validate_input", "CBC with differential"): validate(
        "FELDMAN, NAOMI R", "PATIENT: FELDMAN, NAOMI R", "1958-05-19", "DOB: 05/19/1958", "2026-05-04", "COLLECTED: 05/04/2026 11:47",
        org="Coastline Diagnostics", org_q="COASTLINE DIAGNOSTICS - CLINICAL LABORATORY", dtype="lab_report"),
    ("contextualize_result", "CBC with differential"): ctx(
        "CBC with differential", None, "none", "2026-05-04", "COLLECTED: 05/04/2026 11:47",
        "Low hemoglobin (9.4 g/dL) and low MCH with high RDW and platelets, for the patient named on this report.",
        ["HEMOGLOBIN       9.4   L  g/dL         11.7-15.5"], order_ref="CBC WITH DIFFERENTIAL",
        values=[val("Hemoglobin", "9.4", "g/dL", "11.7-15.5", "HEMOGLOBIN       9.4   L  g/dL         11.7-15.5", "2026-05-04")],
    ),
}

# ---------------------------------------------------------------- no-timing (recommendation without a time frame)
BOA = "Community-acquired pneumonia, RLL"
CASES["no-timing"] = {
    ("extract_concerns", "Urgent care encounter: cough and fever"): ec(
        concerns=[concern(BOA, "established", "Assessment: Community-acquired pneumonia, RLL (clinical + CXR).",
                          "Community-acquired pneumonia, RLL (clinical + CXR)")],
        orders=[order("CXR 2 view (PA/lat)", "imaging", "CXR 2 view (PA/lat) - done in clinic, read by NorthStar Teleradiology",
                      "Chief complaint: cough/fever 5 days", "cough/fever 5 days", [BOA], "2026-04-07",
                      status_words="done in clinic")],
    ),
    ("contextualize_result", "XR chest 2 views"): ctx(
        "x-ray", "chest", "none", "2026-04-07", "DATE OF EXAM: 04-07-2026 15:02",
        "Right lower lobe airspace opacity, consistent with pneumonia in the appropriate clinical setting; possible trace right pleural effusion.",
        ["Right lower lobe airspace opacity, consistent with pneumonia in the appropriate clinical setting.",
         "Possible trace right pleural effusion."],
        order_ref="XR CHEST 2 VIEWS PA AND LATERAL",
        answers=[ans(BOA, "Right lower lobe airspace opacity, consistent with pneumonia in the appropriate clinical setting.")],
    ),
    ("find_incidental", "XR chest 2 views"): inc(
        finding("Right lower lobe airspace opacity",
                "Right lower lobe airspace opacity, consistent with pneumonia in the appropriate clinical setting.",
                "right lower lobe", "right", False,
                recommendation=rec("Recommend follow-up imaging to ensure resolution.", "imaging", "chest", unspecified())),
    ),
    ("extract_concerns", "Follow-up visit after pneumonia"): ec(),
}
