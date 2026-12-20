"""
Sample records for the CareThread demo: one FICTIONAL patient (Denise Carter), delivered the ugly
way real records arrive. Run:  python3 scripts/sample-packet/make.py

Outputs (public/samples/):
  denise-carter-records.pdf   8 pages, faxed packet: cover sheet, visit note, order requisition,
                              lab table, a SCANNED CT report (image only, no text layer: only AI
                              vision can read it), follow-up note, imaging appointment, portal message.
  denise-carter-mri-result.pdf  The later MRI result (closes the liver follow-up with proof).

The story is built so every CareThread feature has something real to find:
  - CT for pneumonia (ruled out later) buries "Recommend MRI abdomen ... in 3 months" (follow-up)
  - she goes back to the SAME imaging center, for a pelvic ultrasound (false completion)
  - portal message: insurance prior auth, $1,900, works nights (barriers)
  - celiac panel ordered, never resulted (waiting for a result)
  - recheck CBC in 3 months (a second follow-up)
All data is synthetic. Every page says so.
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
random.seed(7)
TOTAL = 8
FAKE = "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT"


def fax_header(c, page, total=TOTAL, when="SEP-10-2026 16:48"):
    c.setFont("Courier", 7.5)
    c.setFillGray(0.25)
    c.drawString(28, H - 18, f"{when}  FROM:NORTHSIDE FAM MED  (555)014-2201   TO:CARETHREAD INTAKE      P.{page:02d}/{total:02d}")
    c.setFillGray(0)


def footer(c):
    c.setFont("Helvetica", 6.5)
    c.setFillGray(0.45)
    c.drawString(36, 20, FAKE)
    c.setFillGray(0)


def stamp(c, text, x, y, angle=-8, size=13, gray=0.55):
    c.saveState()
    c.translate(x, y)
    c.rotate(angle)
    c.setStrokeGray(gray)
    c.setFillGray(gray)
    c.setLineWidth(1.4)
    w = c.stringWidth(text, "Helvetica-Bold", size) + 14
    c.roundRect(-7, -6, w, size + 10, 4)
    c.setFont("Helvetica-Bold", size)
    c.drawString(0, 0, text)
    c.restoreState()
    c.setFillGray(0)


def lines(c, x, y, rows, font="Courier", size=9.2, lead=12.2):
    c.setFont(font, size)
    for r in rows:
        if isinstance(r, tuple):  # (font, size, text)
            c.setFont(r[0], r[1])
            c.drawString(x, y, r[2])
            c.setFont(font, size)
        else:
            c.drawString(x, y, r)
        y -= lead
    return y


# ---------------------------------------------------------------- packet pages
def p1_cover(c):
    fax_header(c, 1)
    c.setFont("Helvetica-Bold", 34)
    c.drawString(54, H - 110, "FAX")
    c.setFont("Helvetica", 11)
    y = lines(c, 54, H - 150, [
        ("Helvetica-Bold", 12, "NORTHSIDE FAMILY MEDICINE - Medical Records"),
        "2200 N. Halsted Ave, Chicago IL      Ph (555) 014-2200   Fax (555) 014-2201",
        "",
        "To:      CareThread intake",
        "From:    Medical Records (M. Kowal)",
        "Date:    09/10/2026",
        "Pages:   8 (including cover)",
        "RE:      CARTER, DENISE - records as requested",
        "",
        "[ ] Urgent   [X] For review   [ ] Please reply",
    ], font="Helvetica", size=11, lead=16)
    c.setFont("Helvetica-Oblique", 8)
    c.drawString(54, 140, "CONFIDENTIALITY NOTICE: This facsimile may contain protected health information. If you received it in error,")
    c.drawString(54, 129, "notify the sender and destroy all copies. Re-disclosure is prohibited by law.")
    stamp(c, "RECEIVED SEP 10 2026", 330, 250, angle=-11)
    footer(c)


def p2_visit(c):
    fax_header(c, 2)
    y = lines(c, 40, H - 52, [
        ("Times-Bold", 13, "NORTHSIDE FAMILY MEDICINE"),
        ("Times-Roman", 8.5, "2200 N. Halsted Ave  -  Ph (555) 014-2200  -  Fax (555) 014-2201"),
        "",
        ("Courier-Bold", 10.5, "PROGRESS NOTE"),
        "Patient: Denise Carter    DOB: 07/22/1965    MRN: NFM-551903",
        "DOS: 04/06/2026     Provider: Amara Chen, MD     Visit: Acute / sick",
        "",
        "CC: \"cough and fevers\"",
        "",
        "HPI: 60 yo F c/o productive cough x 2 wks, fevers to 101.2F at home, R sided",
        "chest discomfort w/ deep breaths. Also ~3 mo of fatigue and heavy menses.",
        "Former smoker (quit 2009, 12 pk-yr). No hemoptysis. No wt loss.",
        "",
        "Vitals: T 100.6F  HR 98  BP 132/84  RR 20  SpO2 94% RA",
        "Exam: Crackles R base, egophony equivocal. Conjunctival pallor. RRR.",
        "",
        "A/P:",
        "1. Cough, fever, R pleuritic chest pain. Evaluate for community-acquired pneumonia.",
        "   Exam equivocal and former smoker, so CT chest with contrast rather than CXR.",
        "   Start doxycycline 100 mg BID x 7 days. Return precautions reviewed.",
        "2. Fatigue, pallor, heavy menses. Possible iron deficiency anemia.",
        "   CBC with differential and ferritin.",
        "",
        "RTC 2 wks or sooner if worse.",
        "",
        "e-signed: Amara Chen, MD   04/06/2026 17:02",
    ])
    footer(c)


def p3_orders(c):
    fax_header(c, 3)
    y = lines(c, 40, H - 52, [
        ("Helvetica-Bold", 12, "ORDER REQUISITION  -  NORTHSIDE FAMILY MEDICINE"),
        ("Helvetica", 9, "Patient: CARTER, DENISE    DOB: 07/22/1965    MRN: NFM-551903"),
        ("Helvetica", 9, "Ordering provider: Amara Chen, MD        Order date: 04/06/2026 16:40"),
    ], lead=15)
    # grid table
    cols = [40, 240, 420, 500, 572]
    hdr = ["TEST", "INDICATION", "PRIORITY", "STATUS"]
    rows = [
        ["CT CHEST WITH CONTRAST", "Cough, fever. Evaluate for pneumonia.", "Routine", "Requested"],
        ["CBC WITH DIFFERENTIAL", "Fatigue, pallor.", "Routine", "Requested"],
        ["FERRITIN", "Fatigue, heavy menses.", "Routine", "Requested"],
    ]
    top = y - 6
    rh = 22
    c.setLineWidth(0.6)
    for i in range(len(rows) + 2):
        c.line(cols[0], top - i * rh, cols[-1], top - i * rh)
    for x in cols:
        c.line(x, top, x, top - (len(rows) + 1) * rh)
    c.setFont("Helvetica-Bold", 8.5)
    for j, h in enumerate(hdr):
        c.drawString(cols[j] + 4, top - 15, h)
    c.setFont("Courier", 8.6)
    for i, r in enumerate(rows):
        for j, v in enumerate(r):
            c.drawString(cols[j] + 4, top - (i + 1) * rh - 15, v)
    c.setFont("Helvetica-Oblique", 8)
    c.drawString(40, top - 5 * rh, "Orders transmitted electronically. Imaging to Riverbend Imaging Center. Labs to Lakeshore Clinical Laboratory.")
    footer(c)


def p4_labs(c):
    fax_header(c, 4)
    y = lines(c, 40, H - 52, [
        ("Helvetica-Bold", 12, "LAKESHORE CLINICAL LABORATORY"),
        ("Helvetica", 8.5, "Specimen: 26-097-1184     Collected: 04/07/2026 07:55     Reported: 04/07/2026 15:20"),
        ("Helvetica", 8.5, "Patient: CARTER, DENISE   DOB: 07/22/1965   Sex: F   Ordering: CHEN, AMARA MD"),
        "",
        ("Courier-Bold", 9, "TEST                 RESULT   FLAG   UNITS          REFERENCE"),
        ("Courier", 9, "-------------------------------------------------------------"),
        "WBC                  12.1     H      x10^3/uL       4.0-11.0",
        "HEMOGLOBIN           10.6     L      g/dL           12.0-15.5",
        "HEMATOCRIT           33.1     L      %              36.0-46.0",
        "MCV                  72       L      fL             80-100",
        "RDW                  17.9     H      %              11.5-14.5",
        "PLATELETS            412      H      x10^3/uL       150-400",
        "FERRITIN             6        L      ng/mL          15-150",
        "",
        "Comment: Microcytic indices. Ferritin below reference range.",
        "",
        ("Helvetica", 7.5, "Final report. Results reviewed by laboratory director. Lakeshore Clinical Laboratory, CLIA 14D0000000 (fictional)."),
    ], size=9)
    footer(c)


def scanned_ct_image():
    """The CT report as a crooked, noisy, faxed scan: an image with no text layer."""
    txt = [
        "RIVERBEND IMAGING CENTER                                ACC# RB-2207716",
        "5100 Riverbend Pkwy, Suite 200   (555) 014-7700",
        "-----------------------------------------------------------------------",
        "PATIENT: CARTER, DENISE        DOB: 07/22/1965        SEX: F",
        "MRN: NFM-551903                REFERRING: AMARA CHEN, MD",
        "EXAM: CT CHEST WITH IV CONTRAST",
        "DATE OF EXAM: 04/09/2026 10:42",
        "",
        "CLINICAL HISTORY: Cough and fever x 2 weeks. Evaluate for pneumonia.",
        "COMPARISON: None.",
        "TECHNIQUE: Axial images of the chest after 75 mL Omnipaque 350 IV.",
        "",
        "FINDINGS:",
        "Lungs/airways: Mild bronchial wall thickening in both lower lobes.",
        "No focal consolidation, pleural effusion or pneumothorax.",
        "Mediastinum: No lymphadenopathy. Heart size normal.",
        "Upper abdomen (limited): 1.6 cm hypoattenuating lesion in segment 2",
        "of the left hepatic lobe, incompletely characterized on this exam.",
        "Bones: Mild degenerative change of the thoracic spine.",
        "",
        "IMPRESSION:",
        "1. No evidence of pneumonia. Mild bronchial wall thickening.",
        "2. Indeterminate 1.6 cm left hepatic lobe lesion.",
        "   Recommend MRI abdomen with and without contrast in 3 months.",
        "",
        "Electronically signed: Samuel Okoro, MD   04/09/2026 14:05",
        "",
        FAKE,
    ]
    S = 2  # supersample
    img = Image.new("L", (1700 * S // 2, 2200 * S // 2), 246)
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 27)
    fb = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New Bold.ttf", 27)
    fx = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 20)
    d.text((70, 40), "SEP-10-2026 16:49  FROM:NORTHSIDE FAM MED  (555)014-2201   TO:CARETHREAD INTAKE    P.05/08", font=fx, fill=60)
    y = 150
    for i, t in enumerate(txt):
        bold = t.startswith(("IMPRESSION", "FINDINGS", "EXAM:", "RIVERBEND"))
        d.text((110, y), t, font=fb if bold else f, fill=random.randint(8, 40))
        y += 50
    # fax artifacts: speckles, a dark vertical streak, a punched-hole shadow
    for _ in range(5200):
        x, yy = random.randint(0, img.width - 1), random.randint(0, img.height - 1)
        d.point((x, yy), fill=random.randint(70, 170))
    d.rectangle((img.width - 60, 0, img.width - 52, img.height), fill=205)
    d.ellipse((24, 300, 70, 346), fill=120)
    d.ellipse((24, 1900, 70, 1946), fill=120)
    img = img.rotate(-1.4, resample=Image.BICUBIC, expand=False, fillcolor=246)
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    buf = io.BytesIO()
    img.convert("L").save(buf, "JPEG", quality=58)
    buf.seek(0)
    return buf


def p5_ct_scanned(c):
    c.drawImage(ImageReader(scanned_ct_image()), 0, 0, width=W, height=H)


def p6_followup(c):
    fax_header(c, 6)
    lines(c, 40, H - 52, [
        ("Times-Bold", 13, "NORTHSIDE FAMILY MEDICINE"),
        ("Courier-Bold", 10.5, "FOLLOW-UP VISIT"),
        "Patient: Denise Carter   DOB: 07/22/1965",
        "Date of service: 04/20/2026     Provider: Amara Chen, MD",
        "",
        "S: f/u cough. Finished doxy. Cough nearly resolved, no fevers x 1 wk.",
        "   Still tired. Menses heavy, ~7 days, soaking pads overnight.",
        "O: Afebrile. Lungs clear bilaterally. Pale conjunctivae.",
        "Data: CBC 4/7 Hgb 10.6, MCV 72, ferritin 6. CT chest 4/9 - no pneumonia.",
        "",
        "A/P:",
        "1. Acute bronchitis, resolving. CT negative for pneumonia. No further w/u.",
        "2. Iron deficiency anemia, likely from heavy menstrual bleeding.",
        "   Start ferrous sulfate 325 mg PO daily w/ vit C.",
        "   Celiac panel (tTG-IgA) to evaluate for malabsorption.",
        "   Recheck CBC and ferritin in 3 months.",
        "3. Menorrhagia. Refer to gynecology (Dr. Lisa Moreno).",
        "",
        "RTC 3 months.",
        "",
        "Amara Chen, MD  04/20/2026 12:31",
    ])
    stamp(c, "COPY", 430, 150, angle=14, size=22, gray=0.7)
    footer(c)


def p7_appointment(c):
    fax_header(c, 7)
    lines(c, 40, H - 52, [
        ("Helvetica-Bold", 12, "RIVERBEND IMAGING CENTER  -  APPOINTMENT SUMMARY"),
        ("Helvetica", 8.5, "5100 Riverbend Pkwy, Suite 200    Scheduling (555) 014-7700"),
        "",
        "Patient:      Denise Carter         DOB: 07/22/1965",
        "Appt ID:      RB-APT-40918",
        "Date/time:    06/02/2026 09:15",
        "Location:     Ultrasound Suite 3",
        "Exam:         US PELVIS TRANSABDOMINAL AND TRANSVAGINAL",
        "Referring:    Lisa Moreno, MD (Gynecology)",
        "Reason:       Menorrhagia",
        "Status:       COMPLETED  (arrived 09:02, exam completed 09:48)",
        "",
        "Report sent to referring provider.",
    ])
    footer(c)


def p8_portal(c):
    fax_header(c, 8)
    lines(c, 40, H - 52, [
        ("Helvetica-Bold", 11, "PATIENT PORTAL MESSAGE  (printed)"),
        "From:     Denise Carter (patient)",
        "To:       Northside Family Medicine - Dr. Chen's team",
        "Sent:     09/08/2026 21:14",
        "Subject:  MRI letter??",
        "",
        "Hi Dr Chen, I got a letter from Riverbend saying I'm overdue for an MRI of my",
        "liver. Is something wrong with my liver?? Nobody mentioned this at my visits.",
        "",
        "Also my insurance changed in May and when I called they said the MRI needs a",
        "prior authorization first, and without it I would owe $1,900. I can't pay that.",
        "I also work nights now so I can only do weekend appointments.",
        "",
        "Thanks,",
        "Denise",
    ], font="Helvetica", size=10, lead=14)
    footer(c)


def mri_result(path):
    c = canvas.Canvas(path, pagesize=letter)
    c.setTitle("Riverbend Imaging - MRI abdomen")
    c.setFont("Courier", 7.5)
    c.setFillGray(0.25)
    c.drawString(28, H - 18, "OCT-13-2026 08:02  FROM:RIVERBEND IMAGING  (555)014-7701   TO:CARETHREAD INTAKE      P.01/01")
    c.setFillGray(0)
    lines(c, 40, H - 52, [
        ("Helvetica-Bold", 12, "RIVERBEND IMAGING CENTER"),
        ("Helvetica", 8.5, "5100 Riverbend Pkwy, Suite 200   (555) 014-7700                    ACC# RB-2291044"),
        "",
        "PATIENT: CARTER, DENISE        DOB: 07/22/1965        SEX: F",
        "REFERRING: AMARA CHEN, MD",
        "EXAM: MRI ABDOMEN WITH AND WITHOUT CONTRAST",
        "DATE OF EXAM: 10/12/2026 08:40",
        "",
        "CLINICAL HISTORY: Indeterminate 1.6 cm left hepatic lobe lesion on CT chest 04/09/2026.",
        "COMPARISON: CT chest 04/09/2026.",
        "",
        "FINDINGS:",
        "Liver: The 1.6 cm lesion in segment 2 of the left hepatic lobe is T2 hyperintense",
        "and shows peripheral nodular discontinuous enhancement with progressive centripetal",
        "fill-in on delayed images. No other focal liver lesion.",
        "Gallbladder, pancreas, spleen, adrenals and kidneys: Unremarkable.",
        "",
        "IMPRESSION:",
        "1.6 cm left hepatic lobe lesion, consistent with a hemangioma. Benign.",
        "No further imaging follow-up is needed for this finding.",
        "",
        "Electronically signed: Samuel Okoro, MD   10/12/2026 11:26",
    ])
    footer(c)
    c.showPage()
    c.save()


def main():
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "denise-carter-records.pdf")
    c = canvas.Canvas(path, pagesize=letter)
    c.setTitle("Fax - Northside Family Medicine - records")
    for page in (p1_cover, p2_visit, p3_orders, p4_labs, p5_ct_scanned, p6_followup, p7_appointment, p8_portal):
        page(c)
        c.showPage()
    c.save()
    mri_result(os.path.join(OUT, "denise-carter-mri-result.pdf"))
    print("wrote", path)


if __name__ == "__main__":
    main()
