"""
Builds data/fictional/cases/<case>/scripted.json: what a CORRECT model would answer for each
(step, document) of a fictional case. Used by the labeled scripted test double so every case runs
end to end through the real post-checks, rules and projector (rule bugs surface separately from
model mistakes). Every quote is verified to appear verbatim in its document before writing.

Usage: python3 scripts/scripted-cases/build.py            (builds all cases defined in cases_*.py)
"""
import importlib, json, os, pkgutil, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CASES = os.path.join(ROOT, "data", "fictional", "cases")


def conf(level="high", uncertainty=None, would=None):
    return {"level": level, "uncertainty": uncertainty or [], "would_resolve": would}


# ---------- extract_concerns ----------
def concern(label, status, status_words, quote, c=None):
    return {"label": label, "status": status, "status_words": status_words, "quote": quote, "confidence": c or conf()}


def order(label, kind, quote, reason_quote=None, reason=None, concerns=(), date=None, status_words=None, cr="no"):
    return {"label": label, "kind": kind, "quote": quote, "reason_quote": reason_quote, "reason": reason,
            "concern_labels": list(concerns), "ordered_date": date, "status_words": status_words, "canceled_or_replaced": cr}


def appt(quote, date, status, status_quote=None, purpose=None, purpose_quote=None, department=None, performed=None):
    return {"quote": quote, "date": date, "status": status, "status_quote": status_quote, "purpose": purpose,
            "purpose_quote": purpose_quote, "department": department, "procedure_performed": performed}


def ec(concerns=(), orders=(), appointments=(), suggested=()):
    return {"concerns": list(concerns), "orders": list(orders), "appointments": list(appointments),
            "suggested_reasons": list(suggested), "embedded_instructions": []}


# ---------- contextualize_result ----------
def ctx(modality, body_site, laterality, exam_date, exam_date_quote, summary, summary_quotes, order_ref=None,
        comparison=(), amend=False, amend_quote=None, values=(), clin=None, answers=(), incons=(), c=None):
    return {
        "descriptor": {"modality": modality, "body_site": body_site, "laterality": laterality, "exam_date": exam_date,
                       "exam_date_quote": exam_date_quote, "order_reference": order_ref, "comparison_dates": list(comparison),
                       "is_amendment": amend, "amendment_quote": amend_quote},
        "summary": summary, "summary_quotes": list(summary_quotes), "values": list(values), "clinician_interpretation": clin,
        "answers_concerns": list(answers), "inconsistencies": list(incons), "confidence": c or conf(), "embedded_instructions": [],
    }


def val(name, value, unit, ref, quote, at=None):
    return {"name": name, "value": value, "unit": unit, "ref_range": ref, "collected_at": at, "quote": quote}


def ans(concern_label, report_words):
    return {"concern_label": concern_label, "report_words": report_words}


# ---------- find_incidental ----------
def interval(words, mn, mx, unit, anchor=None):
    return {"kind": "interval", "timing_words": words, "date": None, "range_from": None, "range_to": None,
            "min_value": mn, "max_value": mx, "unit": unit, "anchor_words": anchor, "condition": None}


def unspecified(words=None):
    return {"kind": "unspecified", "timing_words": words, "date": None, "range_from": None, "range_to": None,
            "min_value": None, "max_value": None, "unit": None, "anchor_words": None, "condition": None}


def on_date(words, iso):
    return {"kind": "date", "timing_words": words, "date": iso, "range_from": None, "range_to": None,
            "min_value": None, "max_value": None, "unit": None, "anchor_words": None, "condition": None}


def conditional(words, condition):
    return {"kind": "conditional", "timing_words": words, "date": None, "range_from": None, "range_to": None,
            "min_value": None, "max_value": None, "unit": None, "anchor_words": None, "condition": condition}


def rec(text, modality, body_site, timing, conditions=()):
    return {"text": text, "modality": modality, "body_site": body_site, "timing": timing, "conditions": list(conditions)}


def finding(desc, quote, location, laterality, incidental, prev=None, nofu=False, nofu_quote=None, recommendation=None, c=None):
    return {"description": desc, "quote": quote, "location": location, "laterality": laterality, "incidental": incidental,
            "previously_documented": prev, "no_follow_up_needed": nofu, "no_follow_up_quote": nofu_quote,
            "recommendation": recommendation, "confidence": c or conf()}


def inc(*findings):
    return {"findings": list(findings), "embedded_instructions": []}


# ---------- find_barriers ----------
def barrier(kind, quote, speaker="patient", task="$TASK", next_action=None):
    return {"kind": kind, "quote": quote, "speaker": speaker, "task_id": task, "next_action": next_action}


def bar(barriers=(), done=(), questions=()):
    return {"barriers": list(barriers), "patient_says_already_done": [{"quote": q, "task_id": t} for q, t in done],
            "patient_questions": [{"quote": q} for q in questions], "embedded_instructions": []}


# ---------- review_completion ----------
def assess(task, relation, quotes, explanation, performed=None, review=None):
    return {"task_id": task, "relation": relation, "quotes": list(quotes), "explanation": explanation,
            "performed_date": performed, "review_date": review}


def rev(*assessments):
    return {"assessments": list(assessments), "embedded_instructions": []}


# ---------- verification + writing ----------
QUOTE_KEYS = {"quote", "status_words", "reason_quote", "exam_date_quote", "amendment_quote", "report_words",
              "no_follow_up_quote", "status_quote", "purpose_quote", "text"}


def _norm(s):
    for a, b in {"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-"}.items():
        s = s.replace(a, b)
    return " ".join(s.split())


def _check(obj, text, where, errors, parent=None):
    if isinstance(obj, dict):
        for k, v in obj.items():
            # recommendation.text is a verbatim sentence; clinician_interpretation.text too
            if k in QUOTE_KEYS and isinstance(v, str) and not (k == "text" and parent == "suggested"):
                if _norm(v) not in _norm(text):
                    errors.append(f"{where}: {k} not verbatim: {v!r}")
            elif k in ("summary_quotes", "quotes") and isinstance(v, list):
                for q in v:
                    if _norm(q) not in _norm(text):
                        errors.append(f"{where}: {k} item not verbatim: {q!r}")
            else:
                _check(v, text, where, errors, parent=k if k == "suggested_reasons" else parent)
    elif isinstance(obj, list):
        for x in obj:
            _check(x, text, where, errors, parent)


def write_case(case_id, script):
    """script: { (step, document_title): output } ; titles must match case.json."""
    manifest = json.load(open(os.path.join(CASES, case_id, "case.json")))
    docs = {d["title"]: open(os.path.join(CASES, case_id, d["file"])).read() for d in manifest["documents"]}
    errors, out = [], {}
    for (step, title), output in script.items():
        if title not in docs:
            errors.append(f"unknown document title {title!r}")
            continue
        _check(output, docs[title], f"{step}|{title}", errors)
        out[f"{step}|{title}"] = output
    if errors:
        print(f"[{case_id}] {len(errors)} problem(s):\n  " + "\n  ".join(errors))
        return False
    # Fingerprints: two cases can share a document title, so each answer also names a passage of its
    # own document; the loader only applies it when that passage is in the prompt.
    out["__fingerprints__"] = {t: " ".join(docs[t].split())[60:180] for (_, t) in script.keys()}
    with open(os.path.join(CASES, case_id, "scripted.json"), "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"[{case_id}] wrote {len(out)} scripted outputs")
    return True


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(__file__))
    ok = True
    for m in sorted(n for _, n, _ in pkgutil.iter_modules([os.path.dirname(__file__)]) if n.startswith("cases_")):
        mod = importlib.import_module(m)
        for case_id, script in mod.CASES.items():
            ok = write_case(case_id, script) and ok
    sys.exit(0 if ok else 1)
