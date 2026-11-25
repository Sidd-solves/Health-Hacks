"""Print every metric failure per case from the latest eval report.

Usage: python3 scripts/scripted-cases/fails.py [caseId ...]
"""
import glob, json, os, sys

root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
f = max(glob.glob(os.path.join(root, "evals", "results", "*.json")), key=os.path.getmtime)
d = json.load(open(f))
only = set(sys.argv[1:])
print("report:", os.path.basename(f))
for c in d["perCase"]:
    if only and c["caseId"] not in only:
        continue
    fails = [(k, m) for k, m in c["metrics"].items() if m.get("failures")]
    if not fails:
        continue
    print(f"===== {c['caseId']}")
    for k, m in fails:
        for x in m["failures"]:
            print(f"  [{k}] {x}")
for e in d.get("errors", [])[:15]:
    print("ERR", e[:240])
