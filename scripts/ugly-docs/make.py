"""
Phase 3: 30 deliberately ugly real-world documents (6 kinds x 5 levels, neat -> horrible),
all fictional, all for the demo patient Daniel Okafor. Writes data/ugly/<kind>-<level>.<ext>
plus data/ugly/truth.json (what a correct engine must do: read it, or flag it).

Usage: python3 scripts/ugly-docs/make.py
"""
import json
import os
import random
import textwrap

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

OUT = "data/ugly"
os.makedirs(OUT, exist_ok=True)
R = random.Random(7)
FICT = "FICTIONAL RECORD - SYNTHETIC DEMO DATA - NOT A REAL PATIENT"
NAME, DOB = "Daniel Okafor", "11/02/1979"
truth = {}


# ---------------------------------------------------------------- ugliness tools
def typos(s, rate):
    swaps = {"recommend": "reccomend", "nodule": "nodlue", "follow-up": "folow-up", "months": "monhts", "impression": "impresion"}
    for a, b in swaps.items():
        if R.random() < rate:
            s = s.replace(a, b, 1)
    return s


def ocr_noise(s, rate):
    out = []
    for ch in s:
        r = R.random()
        if r < rate and ch in "lIO0S5":
            ch = {"l": "1", "I": "l", "O": "0", "0": "O", "S": "5", "5": "S"}[ch]
        elif r < rate * 0.4 and ch == " ":
            ch = "  "
        out.append(ch)
    return "".join(out)


def break_lines(s, width):
    return "\n".join(textwrap.wrap(s, width, break_long_words=False)) if width else s


def uglify(text, level):
    """Level 1 neat ... 5 horrible. Never removes the key sentence, only damages its form."""
    if level >= 2:
        text = text.replace("Impression:", "IMPRESSION:").replace("Findings:", "FINDINGS:")
    if level >= 3:
        text = "\n".join(l + ("   " if R.random() < 0.3 else "") for l in text.split("\n"))
        text = typos(text, 0.5)
    if level >= 4:
        fax = f"FAX 07/14/2026 09:4{R.randint(0,9)} FROM: 555-0143  TO: NORTHGATE IM  P.{R.randint(1,3)}/3"
        text = fax + "\n" + "\n".join(break_lines(l, R.choice([38, 52, 61])) for l in text.split("\n")) + "\n" + fax
    if level >= 5:
        text = ocr_noise(text, 0.06)
    return text


def write_pdf(path, pages, level, font_size=10):
    c = canvas.Canvas(path, pagesize=letter)
    for p in pages:
        y = 750
        c.setFont("Courier" if level >= 3 else "Helvetica", font_size)
        for line in [w for raw in p.split("\n") for w in (textwrap.wrap(raw, 92) or [""])]:
            x = 50 + (R.randint(-6, 14) if level >= 4 else 0)
            c.drawString(x, y, line)
            y -= font_size + (R.randint(0, 5) if level >= 5 else 3)
            if y < 50:
                c.showPage()
                y = 750
        c.showPage()
    c.save()


def write_scan(path, text, level):
    """An image of a printed page: no text layer at all (a real scan)."""
    W, H = 1275, 1650
    img = Image.new("L", (W, H), 250 - level * 8)
    d = ImageDraw.Draw(img)
    try:
        f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 26)
    except OSError:
        f = ImageFont.load_default()
    y = 80
    for raw in text.split("\n"):
        for line in textwrap.wrap(raw, 68) or [""]:
            d.text((90 + R.randint(-3, 3) * level, y), line, fill=20 + level * 12, font=f)
            y += 34
    if level >= 2:
        img = img.rotate(R.uniform(-1.5, 1.5) * level, expand=False, fillcolor=240)
    if level >= 3:
        img = img.filter(ImageFilter.GaussianBlur(0.5 * (level - 2)))
    if level >= 4:
        px = img.load()
        for _ in range(9000 * (level - 3)):
            px[R.randrange(W), R.randrange(H)] = R.choice([0, 255])
    img = img.convert("RGB")
    if path.endswith(".pdf"):
        img.save(path, "PDF", resolution=150)
    else:
        img.save(path, quality=max(20, 90 - level * 14))


# ---------------------------------------------------------------- source documents
CT = f"""{FICT}

Lakeshore Imaging Center
CT CHEST WITHOUT CONTRAST
Patient: {NAME}    DOB: {DOB}    MRN: FIC-551902
Exam date: 07/10/2026    Accession: LIC-7741203
Ordering: Maria Alvarez, NP    Radiologist: Owen Park, MD

Clinical history: Chronic cough, former smoker (12 pack-years). Evaluate for bronchiectasis.

Findings: No bronchiectasis. Airways are patent. There is a 7 mm solid nodule in the left lower lobe (series 4, image 88), not seen on prior imaging. No consolidation or effusion. Heart size normal. Visualized upper abdomen unremarkable.

Impression:
1. No bronchiectasis to explain the cough.
2. 7 mm solid left lower lobe nodule. Recommend follow-up chest CT in 6-12 months.

Electronically signed: Owen Park, MD 07/10/2026 15:02"""

MRI_PAGES = [
    f"""{FICT}

Northgate Radiology - MRI ABDOMEN WITH AND WITHOUT CONTRAST
Patient: {NAME}    DOB: {DOB}
Exam date: 07/10/2026    Accession: NGR-55219
Ordering: Maria Alvarez, NP    Radiologist: Helen Brandt, MD

Clinical history: Follow-up of known hepatic hemangioma. Right upper quadrant discomfort.

Technique: Multiplanar multisequence MRI of the abdomen before and after IV gadolinium.
Comparison: Ultrasound 04/06/2026, MRI 07/08/2026.

Page 1 of 3""",
    """FINDINGS (continued on page 3):

Liver: The known 1.6 cm segment 6 lesion again shows peripheral nodular enhancement with
centripetal fill-in, consistent with hemangioma. Unchanged. No new hepatic lesion.
Gallbladder and bile ducts: Normal. Pancreas: Normal. Spleen: Normal.
Kidneys: Simple 9 mm cyst in the right kidney, no follow-up needed for this cyst.
Adrenal glands: There is a 1.4 cm left adrenal nodule with signal loss on opposed-phase
imaging. Given its size and that no prior adrenal imaging is available, recommend dedicated
adrenal protocol CT in 12 months to confirm stability.

Page 2 of 3""",
    """Lymph nodes: None enlarged. Bones: No suspicious lesion.

IMPRESSION:
1. Stable hepatic hemangioma. No further imaging is needed for the liver lesion.
2. Simple right renal cyst.
3. Left adrenal nodule, likely adenoma (see findings).

Electronically signed: Helen Brandt, MD 07/10/2026 17:40
Page 3 of 3""",
]

PATH = f"""{FICT}

Riverside Pathology Associates
SURGICAL PATHOLOGY REPORT
Patient: {NAME}    DOB: {DOB}    Case: S26-08812
Procedure date: 07/10/2026    Procedure: Colonoscopy with polypectomy
Submitting: Raj Patel, MD (Gastroenterology)

Specimens:
A. Ascending colon polyp, cold snare
B. Sigmoid colon polyp, cold snare

Diagnosis:
A. Tubular adenoma, 6 mm. Negative for high-grade dysplasia.
B. Tubular adenoma, 4 mm. Negative for high-grade dysplasia.

Comment: Two small tubular adenomas, completely removed. Per current guidelines, recommend surveillance colonoscopy in 7-10 years.

Electronically signed: Grace Liu, MD 07/12/2026"""

REFERRAL = f"""{FICT}

Northgate Internal Medicine
REFERRAL LETTER

Date: 07/10/2026
To: Dr. Raj Patel, Gastroenterology, Riverside GI
Re: {NAME}, DOB {DOB}

Dear Dr. Patel,

Thank you for seeing Mr. Okafor. He has new iron deficiency anemia (hemoglobin 10.9, ferritin 6) without an obvious source. He has no GI bleeding symptoms. I am referring him for GI evaluation including upper endoscopy and colonoscopy. Please see him within 4 weeks if possible.

Sincerely,
Maria Alvarez, NP"""


def referral_level(level):
    t = REFERRAL
    if level >= 2:
        t = t.replace("Dear Dr. Patel,\n\n", "Dr Patel -\n").replace("Sincerely,\n", "thx\n")
    if level >= 3:
        t = t.replace(". ", " - ").replace("iron deficiency anemia", "IDA (iron def anemia)")
    if level >= 4:
        t = t.replace("Please see him within 4 weeks if possible", "pls see w/in 4 wks if poss")
    if level >= 5:
        t = t.replace(f"Re: {NAME}", "Re: Danial Okafur")  # name misspelled: identity must be checked
    return uglify(t, level)


# ---------------------------------------------------------------- write all 30
for lv in range(1, 6):
    # 1. single-page report
    p = f"{OUT}/single-{lv}.pdf"
    write_pdf(p, [uglify(CT, lv)], lv)
    truth[os.path.basename(p)] = {"kind": "single", "level": lv, "type": "imaging_report", "expect": "read_or_flag",
                                 "read": {"modality": "CT", "timing": {"kind": "interval", "min": 6, "max": 12, "unit": "months"}}}
    # 2. multi-page report (the recommendation sits on page 2; at level 5 the sentence is split by a page footer)
    pages = [uglify(x, lv) for x in MRI_PAGES]
    if lv == 5:
        a, b = pages[1].split("recommend dedicated", 1)
        pages[1], pages[2] = a + "recommend dedicated\n\nPage 2 of 3", "adrenal protocol CT" + b.split("adrenal protocol CT", 1)[1] + "\n" + pages[2]
    p = f"{OUT}/multi-{lv}.pdf"
    write_pdf(p, pages, lv)
    truth[os.path.basename(p)] = {"kind": "multi", "level": lv, "type": "imaging_report", "expect": "read_or_flag",
                                  "read": {"modality": "CT", "site": "adrenal", "timing": {"kind": "interval", "min": 12, "max": None, "unit": "months"}},
                                  "no_follow_up": ["liver", "cyst"]}
    # 3. scanned page: no text layer. Until vision lands (Phase 4) the only correct outcome is "flagged unreadable".
    p = f"{OUT}/scan-{lv}." + ("png" if lv in (1, 3, 5) else "pdf")
    write_scan(p, CT if lv < 4 else uglify(CT, 3), lv)
    truth[os.path.basename(p)] = {"kind": "scan", "level": lv, "type": "imaging_report", "expect": "read_or_flag",
                                  "read": {"modality": "CT", "timing": {"kind": "interval", "min": 6, "max": 12, "unit": "months"}}}
    # 4. messy referral letter
    p = f"{OUT}/referral-{lv}.txt"
    open(p, "w").write(referral_level(lv))
    truth[os.path.basename(p)] = {"kind": "referral", "level": lv, "type": "referral", "expect": "read_or_flag",
                                  "read": {"order": "GI", "concern": "iron"}}
    # 5. pathology report
    p = f"{OUT}/report-{lv}.pdf"
    write_pdf(p, [uglify(PATH, lv)], lv)
    truth[os.path.basename(p)] = {"kind": "report", "level": lv, "type": "lab_report", "expect": "read_or_flag",
                                  "read": {"modality": "colonoscopy", "timing": {"kind": "interval", "min": 7, "max": 10, "unit": "years"}}}
    # 6. duplicate: the neat CT first, then a copy that is progressively uglier (exact, re-faxed, reflowed, OCR'd, truncated)
    dup = {1: CT, 2: "FAX 07/11/2026 08:12 FROM: LAKESHORE IMAGING  P.1/1\n" + CT, 3: uglify(CT, 3), 4: uglify(CT, 5),
           5: CT.split("Impression:")[0] + "Impression:\n1. No bronchiectasis to explain the cough.\n[remainder of page not received]"}[lv]
    p = f"{OUT}/duplicate-{lv}.txt"
    open(p, "w").write(dup)
    truth[os.path.basename(p)] = {"kind": "duplicate", "level": lv, "type": "imaging_report", "expect": "one_task", "original": CT}

json.dump(truth, open(f"{OUT}/truth.json", "w"), indent=1)
print(f"wrote {len(truth)} documents to {OUT}")
