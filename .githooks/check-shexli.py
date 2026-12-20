"""Report Shexli findings and fail when any finding is an error."""

import json
import sys

report = json.load(sys.stdin)
summary = report["summary"]
print(f"shexli: {summary['status']} ({summary['finding_count']} findings)")
for finding in report["findings"]:
    print(f"{finding['severity']} {finding['rule_id']}: {finding['message']}")
    for evidence in finding.get("evidence", []):
        location = evidence["path"]
        if evidence.get("line") is not None:
            location += f":{evidence['line']}"
        print(f"  {location}")

sys.exit(int(summary["severity_counts"].get("error", 0) > 0))
