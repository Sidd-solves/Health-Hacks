"""
Merge several eval result files (one per parallel batch) into one scorecard and list every failure.

Usage: python3 scripts/gen-cases/summarize.py evals/results/A.json evals/results/B.json ...
"""
import json
import sys
from collections import defaultdict

LOWER = {"incorrectCompletion", "missedTasks", "falseTasks", "falseAlerts", "wordingViolations"}

num, den = defaultdict(int), defaultdict(int)
fails = defaultdict(list)
errors = []
cases = 0
for f in sys.argv[1:]:
    r = json.load(open(f))
    errors += r.get("errors", [])
    for c in r["perCase"]:
        cases += 1
        for k, v in c["metrics"].items():
            num[k] += v["num"]
            den[k] += v["den"]
            for x in v.get("failures", []):
                fails[k].append(f"{c['caseId']}: {x}")

print(f"cases: {cases}")
for k in num:
    if den[k]:
        pct = 100 * num[k] / den[k]
        flag = "" if (pct == 0 if k in LOWER else pct == 100) else "   <-- not perfect"
        print(f"{k:22s} {pct:6.1f}%  ({num[k]}/{den[k]}){flag}")
print()
for k, xs in fails.items():
    print(f"== {k}: {len(xs)}")
    for x in xs:
        print("   ", x)
if errors:
    print(f"\n== step errors: {len(errors)}")
    for e in errors[:40]:
        print("   ", e[:300])
