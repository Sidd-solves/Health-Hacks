"""Scripted (correct) answers for the Promise Catcher case: spoken promises in a visit conversation."""
from build import ec, concern, order, inc, finding, rec, interval, bar, barrier, conf

CASES = {}

# ---------------------------------------------------------------- spoken-promise (Promise Catcher)
SHOULDER = "Right shoulder pain - suspect rotator cuff tendinopathy"
FATIGUE = "Fatigue - TSH mildly elevated"
PT = "Referral to physical therapy"
CASES["spoken-promise"] = {
    ("extract_concerns", "Office visit: right shoulder pain, fatigue"): ec(
        concerns=[
            concern(SHOULDER, "suspected", "suspect rotator cuff tendinopathy", "1. Right shoulder pain - suspect rotator cuff tendinopathy."),
            concern(FATIGUE, "investigating", "Fatigue - TSH mildly elevated; discussed with patient.", "2. Fatigue - TSH mildly elevated; discussed with patient."),
        ],
        orders=[order(PT, "referral", "Referral to physical therapy (Lakeside Physical Therapy) placed today.",
                      "1. Right shoulder pain - suspect rotator cuff tendinopathy.", "suspected rotator cuff tendinopathy", [SHOULDER], "2026-10-14")],
    ),
    ("extract_concerns", "Visit conversation (ambient transcript)"): ec(
        concerns=[concern(SHOULDER, "suspected", "maybe a partial tear", "The exam looks like the rotator cuff is irritated, maybe a partial tear.")],
        orders=[
            order(PT, "referral", "I'm sending a referral to physical therapy.", None, None, [SHOULDER], "2026-10-14"),
            order("MRI right shoulder", "imaging", "I also want to get an MRI of your right shoulder to make sure there's no tear we need a surgeon for.",
                  "I also want to get an MRI of your right shoulder to make sure there's no tear we need a surgeon for.", "to make sure there's no tear",
                  [SHOULDER], "2026-10-14"),
        ],
    ),
    ("find_incidental", "Visit conversation (ambient transcript)"): inc(
        finding("Thyroid level (TSH) a little high, 4.9", "Your thyroid number came back a little high today, 4.9.", None, "none", False,
                recommendation=rec("We'll recheck your thyroid level in about three months, and if it's still up we'll talk about treatment.", "TSH", None,
                                   interval("in about three months", 3, None, "months"))),
    ),
    ("find_barriers", "Phone call (simulated): PT referral, not scheduled"): bar(
        [barrier("referral_not_received", "Nobody from physical therapy ever called me.", "patient", "$TASK[physical therapy]",
                 "Call Lakeside Physical Therapy to confirm they received the referral, then help Dennis book the first visit")],
    ),
    ("find_barriers", "Phone call (simulated): PT referral, already started"): bar(
        done=[("I already had my first physical therapy session at Lakeside Physical Therapy last Thursday.", "$TASK[physical therapy]")],
    ),
}
_ = conf
