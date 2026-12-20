"""
A clinic's batch: TWENTY fictional patients' records in ONE ugly PDF, the way a practice's
"records to review" fax or scan stack really arrives. Run:  python3 scripts/sample-packet/make_clinic.py

Output: public/samples/clinic-batch-20-patients.pdf (26 pages)
  - a fax cover sheet (set aside)
  - 24 records for 20 people, in no useful order, mixed formats: typed notes, lab tables,
    imaging reports, an ED discharge, portal messages, an appointment slip
  - 2 pages that are only a scanned image (no text layer: only AI vision can read them)
  - 1 page that is a blank scan (speckles only: vision finds nothing, the split sets it aside)
  - 1 patient (Rosa Delgado) who is already in CareThread: her record joins her existing case

Every story is built for a CareThread feature: buried recommendations nobody acted on, results
that never came back, referrals never completed, a "no follow-up needed" that must raise nothing,
a later record in the same file that proves a follow-up was done, a visit at the same imaging
center for a different test, and patient messages with real barriers (cost, rides, insurance).
Dates are set for the demo clock (Oct 15, 2026). All data is synthetic. Every page says so.
"""
import io
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "samples")
W, H = letter
random.seed(20)
FAKE = "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT"
TOTAL = 26
FAX = "OCT-14-2026 07:12  FROM:MAPLE ST PRIMARY CARE  (555)019-3300   TO:CARETHREAD INTAKE"

# Each record: (style, letterhead, lines). Styles vary the look; a few pages are scans.
RECORDS = [
    ("typed", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "CT ABDOMEN AND PELVIS WITH CONTRAST",
        "Patient: BELL, MARCUS     DOB: 03/02/1961     MRN: FIC-310442",
        "Exam date: 08/21/2025     Ordering: Amara Chen, MD",
        "Indication: Right lower quadrant pain. Evaluate for appendicitis.",
        "",
        "FINDINGS: Normal appendix. No free fluid. Incidental 1.4 cm left adrenal",
        "nodule, 24 HU, indeterminate. Kidneys, liver and spleen unremarkable.",
        "",
        "IMPRESSION:",
        "1. No acute abnormality. Normal appendix.",
        "2. Indeterminate 1.4 cm left adrenal nodule. Recommend adrenal protocol",
        "   CT in 12 months.",
        "Signed: Helen Vargas, MD  08/21/2025",
    ]),
    ("helv", "NORTHGATE BREAST IMAGING", [
        "DIAGNOSTIC MAMMOGRAM, LEFT",
        "Name: Priya Natarajan    Date of birth: 07/19/1983",
        "Date of service: March 3, 2026",
        "History: Palpable area of concern, left breast 2 o'clock.",
        "Findings: 6 mm oval circumscribed mass, left breast 2 o'clock, 4 cm from nipple.",
        "Assessment: BI-RADS 3, probably benign.",
        "Recommendation: Short-interval follow-up diagnostic mammogram and ultrasound",
        "of the left breast in 6 months.",
        "Interpreting radiologist: Owen Park, MD",
    ]),
    ("typed", "MAPLE STREET PRIMARY CARE - PROGRESS NOTE", [
        "Patient: Tomas Rivera   DOB 11/30/1958   Visit: 05/12/2026",
        "Provider: Amara Chen, MD",
        "S: Fatigue x 2 months. No GI bleeding noticed.",
        "O: Hgb 10.1 (L), ferritin 7 (L). Stool guaiac positive.",
        "A: Iron deficiency anemia, positive FOBT. Evaluate for GI source.",
        "P: Referral to gastroenterology for colonoscopy and EGD.",
        "   Start ferrous sulfate 325 mg daily. Recheck CBC in 8 weeks.",
        "Electronically signed Amara Chen, MD 05/12/2026",
    ]),
    ("scan", "RIDGEWAY DERMATOPATHOLOGY", [
        "SURGICAL PATHOLOGY REPORT                     ACC# RD-26-1187",
        "PATIENT: BROOKS, DANIEL      DOB: 09/09/1979",
        "COLLECTED: 04/28/2026        RECEIVED: 04/29/2026",
        "SPECIMEN: Skin, left upper back, shave biopsy",
        "",
        "DIAGNOSIS:",
        "Compound dysplastic nevus with severe atypia.",
        "Lesion extends to the peripheral margin.",
        "",
        "COMMENT: Re-excision with 5 mm margins is recommended.",
        "",
        "Signed out: Lena Ortiz, MD   05/01/2026",
    ]),
    ("helv", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "THYROID ULTRASOUND",
        "Patient: Leon Fischer   DOB: 1974-01-08   Exam date: 2026-02-10",
        "Findings: Right lobe 1.8 cm solid hypoechoic nodule, smooth margins,",
        "no calcifications. ACR TI-RADS TR4.",
        "Impression: TR4 nodule, 1.8 cm. Fine needle aspiration (FNA) recommended.",
        "Radiologist: Helen Vargas, MD",
    ]),
    ("blank", "", []),
    ("typed", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "CT CHEST WITHOUT CONTRAST",
        "Patient: OKONKWO, GRACE     DOB: 05/27/1970     Exam date: 06/03/2026",
        "Indication: Chronic cough. Former smoker, quit 2015.",
        "Findings: 5 mm solid nodule, right middle lobe. No adenopathy.",
        "IMPRESSION: 5 mm solid pulmonary nodule. Low-risk patient.",
        "Per Fleischner Society guidelines, no routine follow-up is needed.",
        "Signed: Owen Park, MD",
    ]),
    ("helv", "MAPLE STREET PRIMARY CARE", [
        "LAB RESULTS                 Collected: 04/14/2026",
        "Patient: Hannah Lindqvist   DOB: 12/02/1966",
        "Test                 Result    Flag   Ref range",
        "Hemoglobin A1c       8.9 %     H      4.0-5.6",
        "Glucose, fasting     188 mg/dL H      70-99",
        "Creatinine           0.9 mg/dL        0.6-1.1",
        "Clinician note (A. Chen, MD 04/16/2026): A1c above goal. Metformin increased.",
        "Recheck A1c in 3 months.",
    ]),
    ("typed", "ST. BRIGID EMERGENCY DEPARTMENT - DISCHARGE", [
        "Patient: Samuel Adeyemi    DOB 02/14/1988    Seen: 08/30/2026",
        "Chief complaint: palpitations, near-fainting at work.",
        "ECG: sinus rhythm with frequent PVCs. Troponin negative x2.",
        "Diagnosis: Palpitations, frequent PVCs. Syncope workup incomplete.",
        "Discharge plan: Follow up with cardiology within 2 weeks for an",
        "echocardiogram and a 14-day heart monitor.",
        "ED physician: Mark Ellison, MD",
    ]),
    ("portal", "PATIENT PORTAL MESSAGE", [
        "From: Samuel Adeyemi (DOB 02/14/1988)   Sent: 09/22/2026 23:40",
        "To: Maple Street Primary Care",
        "Subject: heart doctor appt",
        "Hi, the cardiology office is only open 8 to 4 and I can't miss",
        "another shift or I lose my job. Also my car broke down so I'd need",
        "a ride there. Is there any way to do this later or closer? - Sam",
    ]),
    ("helv", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "RENAL ULTRASOUND",
        "Patient: Mei-Ling Zhou   DOB: 10/03/1957   Exam date: 03/18/2026",
        "Findings: Left kidney upper pole 2.1 cm complex cyst with one thin septation",
        "and minimal wall thickening. Right kidney normal.",
        "Impression: Bosniak IIF complex cyst, left kidney.",
        "Recommend follow-up renal CT or MRI in 6 months.",
        "Radiologist: Owen Park, MD",
    ]),
    ("appt", "LAKESIDE RADIOLOGY ASSOCIATES - APPOINTMENT RECORD", [
        "Patient: ZHOU, MEI-LING    DOB 10/03/1957",
        "Appointment: 09/24/2026 09:30    Status: COMPLETED (arrived 09:18)",
        "Exam: DEXA bone density scan, hip and spine",
        "Ordered by: Amara Chen, MD   Reason: osteoporosis screening",
    ]),
    ("typed", "MAPLE STREET PRIMARY CARE - LAB", [
        "Patient: Robert Kowal    DOB: 06/21/1955",
        "Collected: 07/07/2026",
        "PSA, total     6.8 ng/mL   H   (0.0-4.0)   previous 3.9 (07/2025)",
        "Note (A. Chen, MD): Rise from 3.9. Repeat PSA in 6 weeks; refer to",
        "urology if still elevated.",
    ]),
    ("helv", "LAKEVIEW IMAGING CENTER", [
        "CT CHEST LOW DOSE (FOLLOW-UP)",
        "Patient: Rosa Delgado   DOB: 04/17/1968   Exam date: 10/08/2026",
        "Comparison: CT chest 03/09/2026.",
        "Findings: 8 mm solid nodule, right upper lobe, unchanged in size and",
        "appearance. No new nodules.",
        "Impression: Stable 8 mm right upper lobe nodule since 03/09/2026.",
        "Recommend low-dose CT chest in 12 months to confirm 2-year stability.",
        "Radiologist: Samuel Okoro, MD",
    ]),
    ("typed", "WESTFIELD WOMEN'S HEALTH", [
        "CERVICAL CYTOLOGY + HPV",
        "Patient: Sofia Marquez   DOB 01/25/1992   Collected 06/16/2026",
        "Cytology: Atypical squamous cells of undetermined significance (ASC-US).",
        "HPV high-risk: POSITIVE (other high-risk types).",
        "Recommendation: Colposcopy.",
        "Reviewed: Lisa Moreno, MD",
    ]),
    ("portal", "PATIENT PORTAL MESSAGE", [
        "From: Sofia Marquez   Sent: 08/02/2026 14:05",
        "Subject: colposcopy",
        "The office said the colposcopy is about $650 without insurance and I",
        "lost my coverage when I changed jobs. I can't pay that right now.",
        "Can it wait until I have insurance again? Thanks, Sofia",
    ]),
    ("typed", "HARBOR HEART & VASCULAR - ECHOCARDIOGRAM", [
        "Patient: William Tran   DOB: 08/12/1949   Study date: 09/15/2025",
        "LVEF 60%. Aortic valve: calcified, peak velocity 3.4 m/s, mean gradient",
        "26 mmHg, AVA 1.2 cm2.",
        "Conclusion: Moderate aortic stenosis.",
        "Recommend repeat echocardiogram in 1 year.",
        "Reading cardiologist: Raj Patel, MD",
    ]),
    ("helv", "NORTHGATE SLEEP CENTER - SCHEDULING", [
        "Patient: Nadia Haddad   DOB 03/30/1977",
        "Referral received 06/05/2026 from Amara Chen, MD: in-lab polysomnography,",
        "suspected obstructive sleep apnea.",
        "Appointment 07/21/2026 20:00 - NO SHOW. Left voicemail 07/22/2026.",
        "Not rescheduled.",
    ]),
    ("typed", "MAPLE STREET PRIMARY CARE - LAB", [
        "Patient: George Whitfield    DOB: 11/11/1963    Collected: 07/20/2026",
        "Vitamin B12     148 pg/mL   L   (200-900)",
        "Note (A. Chen, MD 07/22/2026): Start B12 1000 mcg daily. Recheck B12 in 8 weeks.",
    ]),
    ("helv", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "THYROID FINE NEEDLE ASPIRATION",
        "Patient: Leon Fischer   DOB: 1974-01-08   Procedure date: 2026-03-04",
        "Target: right lobe 1.8 cm TR4 nodule (ultrasound 2026-02-10).",
        "Cytology: Benign follicular nodule (Bethesda II).",
        "Recommendation: Repeat thyroid ultrasound in 12-24 months.",
        "Performed by: Helen Vargas, MD",
    ]),
    ("scan", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "CT CHEST LOW DOSE LUNG CANCER SCREENING       ACC# LR-2280415",
        "PATIENT: GRANT, OLIVIA        DOB: 12/14/1960",
        "EXAM DATE: 05/06/2026",
        "",
        "FINDINGS: 9 mm part-solid nodule, left upper lobe, solid",
        "component 7 mm. New since 2025.",
        "",
        "IMPRESSION: Lung-RADS 4A, suspicious.",
        "Recommend PET/CT.",
        "",
        "Signed: Owen Park, MD   05/06/2026",
    ]),
    ("typed", "MAPLE STREET PRIMARY CARE - PROGRESS NOTE", [
        "Patient: Aisha Rahman   DOB 04/04/1990   Visit 09/02/2026",
        "Fatigue and weight gain. Exam normal.",
        "Plan: TSH, free T4.",
        "-- Result 09/05/2026: TSH 2.1 mIU/L (0.4-4.5), free T4 1.2 ng/dL. Normal.",
        "Reviewed and discussed with patient by phone 09/06/2026. No further testing.",
        "Amara Chen, MD",
    ]),
    ("helv", "LAKESIDE RADIOLOGY ASSOCIATES", [
        "ABDOMINAL AORTA ULTRASOUND (SCREENING)",
        "Patient: Kenji Watanabe   DOB: 05/05/1953   Exam date: 08/11/2026",
        "Infrarenal aorta maximal diameter 3.4 cm.",
        "Impression: Small abdominal aortic aneurysm, 3.4 cm.",
        "Recommend surveillance ultrasound in 3 years.",
        "Radiologist: Helen Vargas, MD",
    ]),
    ("typed", "MAPLE STREET PRIMARY CARE - PROGRESS NOTE", [
        "Patient: Elena Petrova   DOB 02/18/1981   Visit 09/29/2026",
        "Liver US 09/20/2026: mild hepatic steatosis, otherwise normal.",
        "A: Fatty liver, normal liver enzymes.",
        "P: Diet and exercise counseling. No follow-up imaging needed.",
        "Amara Chen, MD",
    ]),
    ("typed", "EASTSIDE GI - COLONOSCOPY REPORT", [
        "Patient: Jamal Carter   DOB 07/07/1970   Procedure date: 11/04/2025",
        "Findings: three tubular adenomas, 4-7 mm, removed completely.",
        "Recommendation: Repeat colonoscopy in 3 years.",
        "Endoscopist: Priya Shah, MD",
    ]),
]


def fax_header(c, page):
    c.setFont("Courier", 7.5)
    c.setFillGray(0.3)
    c.drawString(26 + random.randint(-4, 4), H - 17, f"{FAX}   P.{page:02d}/{TOTAL:02d}")
    c.setFillGray(0)


def footer(c):
    c.setFont("Helvetica", 6.5)
    c.setFillGray(0.45)
    c.drawString(36, 20, FAKE)
    c.setFillGray(0)


def cover(c):
    fax_header(c, 1)
    c.setFont("Helvetica-Bold", 30)
    c.drawString(60, H - 110, "FAX")
    c.setFont("Helvetica", 11)
    y = H - 160
    for a, b in [("To:", "CareThread intake"), ("From:", "Maple Street Primary Care, records desk"), ("Date:", "10/14/2026"), ("Pages:", f"{TOTAL} including cover"), ("Re:", "Records to review - multiple patients (batch)")]:
        c.setFont("Helvetica-Bold", 11)
        c.drawString(60, y, a)
        c.setFont("Helvetica", 11)
        c.drawString(130, y, b)
        y -= 22
    c.setFont("Helvetica-Oblique", 9)
    c.drawString(60, y - 20, "CONFIDENTIALITY NOTICE: This fax may contain protected health information.")
    c.drawString(60, y - 34, "If received in error, notify the sender and destroy all copies.")
    footer(c)


def typed_page(c, n, style, head, rows):
    fax_header(c, n)
    font = {"typed": "Courier", "helv": "Helvetica", "portal": "Helvetica", "appt": "Courier"}[style]
    x = 44 + random.randint(-6, 10)
    y = H - 64
    c.setFont("Helvetica-Bold" if style != "typed" else "Courier-Bold", 12 if style != "portal" else 11)
    c.drawString(x, y, head)
    c.setLineWidth(0.6)
    c.line(x, y - 6, W - 50, y - 6)
    y -= 26
    c.setFont(font, 9.6 if font == "Courier" else 10)
    for r in rows:
        c.drawString(x, y, r)
        y -= 14.5 if font == "Courier" else 15
    if style == "appt":
        c.saveState()
        c.translate(W - 210, y - 30)
        c.rotate(-9)
        c.setStrokeGray(0.5)
        c.setFillGray(0.5)
        c.roundRect(-6, -6, 150, 26, 4)
        c.setFont("Helvetica-Bold", 13)
        c.drawString(0, 0, "CHECKED IN")
        c.restoreState()
    if style == "portal":
        c.setFont("Helvetica-Oblique", 8)
        c.setFillGray(0.4)
        c.drawString(x, y - 10, "Printed from MyMaple patient portal")
        c.setFillGray(0)
    footer(c)


def scan_image(n, head, rows, blank=False):
    S = 2
    img = Image.new("L", (1700 * S // 2, 2200 * S // 2), 246)
    d = ImageDraw.Draw(img)
    if not blank:
        f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 27)
        fb = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New Bold.ttf", 28)
        fx = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 20)
        d.text((70, 40), f"{FAX}   P.{n:02d}/{TOTAL:02d}", font=fx, fill=60)
        d.text((110, 150), head, font=fb, fill=20)
        y = 230
        for t in rows + ["", FAKE]:
            d.text((110, y), t, font=fb if t.startswith(("DIAGNOSIS", "IMPRESSION", "COMMENT")) else f, fill=random.randint(8, 40))
            y += 50
        d.rectangle((img.width - 60, 0, img.width - 52, img.height), fill=205)
    for _ in range(5200 if not blank else 2600):
        x, yy = random.randint(0, img.width - 1), random.randint(0, img.height - 1)
        d.point((x, yy), fill=random.randint(70, 170))
    d.ellipse((24, 300, 70, 346), fill=120)
    d.ellipse((24, 1900, 70, 1946), fill=120)
    img = img.rotate(-1.6 if not blank else 0.8, resample=Image.BICUBIC, expand=False, fillcolor=246)
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    buf = io.BytesIO()
    img.convert("L").save(buf, "JPEG", quality=55)
    buf.seek(0)
    return buf


def main():
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "clinic-batch-20-patients.pdf")
    c = canvas.Canvas(path, pagesize=letter)
    c.setTitle("Fax - Maple Street Primary Care - records to review (batch)")
    cover(c)
    c.showPage()
    for i, (style, head, rows) in enumerate(RECORDS):
        n = i + 2
        if style in ("scan", "blank"):
            c.drawImage(ImageReader(scan_image(n, head, rows, blank=style == "blank")), 0, 0, width=W, height=H)
        else:
            typed_page(c, n, style, head, rows)
        c.showPage()
    c.save()
    assert len(RECORDS) + 1 == TOTAL, (len(RECORDS) + 1, TOTAL)
    people = {r[2][1].split("DOB")[0] for r in RECORDS if r[2]}
    print("wrote", path, "pages:", TOTAL)


if __name__ == "__main__":
    main()
