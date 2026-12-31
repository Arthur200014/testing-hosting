#!/usr/bin/env python3
"""Publish bounded observed vstest outcomes from the disposable SA10 CI fixture.

The raw TRX is never uploaded. Keep only actual test names, outcome, duration,
and failure ErrorInfo; discard stdout, stderr, test settings, attachments and
all arbitrary runner metadata. This is diagnostic evidence, not a test result
substitute; the original vstest command still determines the job outcome.
"""
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

NS = "http://microsoft.com/schemas/VisualStudio/TeamTest/2010"
ET.register_namespace("", NS)

def tag(name):
    return f"{{{NS}}}{name}"


def safe(value, limit, redact_long=True):
    value = value or ""
    # Synthetic test messages still must not publish credentials or bearer data.
    value = re.sub(r"(?im)^.*\b(?:Authorization|Cookie|Set-Cookie)\s*[:=].*$", "[redacted header]", value)
    value = re.sub(r"(?i)\bBearer\s+\S+", "Bearer [redacted]", value)
    value = re.sub(r"(?i)\b(?:password|passwd|pwd|token|secret|signature|api[_-]?key|connection[_ ]?string)\s*[:=]\s*[^;\r\n]+", "[redacted credential]", value)
    value = re.sub(r"(?i)\b(?:Host|Server|Database|Username|User ID|Port)\s*=\s*[^;\r\n]+", "[redacted connection field]", value)
    value = re.sub(r"https?://[^\s'\"<>]+", "[redacted URL]", value)
    value = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[redacted email]", value)
    value = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[redacted token]", value)
    if redact_long:
        value = re.sub(r"[A-Za-z0-9+/=_-]{48,}", "[redacted long identifier]", value)
    return value[:limit] + ("… [truncated]" if len(value) > limit else "")


def digest(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    output = ET.Element(tag("TestRun"), {"name": "SA10 synthetic test diagnostics (redacted subset)"})
    rows = ET.SubElement(output, tag("Results"))
    summary = ET.SubElement(output, tag("ResultSummary"))
    try:
        if source.stat().st_size > 64 * 1024 * 1024:
            raise ValueError("TRX size limit")
        raw = ET.parse(source).getroot()
        source_rows = raw.findall(".//" + tag("UnitTestResult"))
        counts = raw.find(".//" + tag("Counters"))
        if counts is not None:
            ET.SubElement(summary, tag("Counters"), {key: value for key, value in counts.attrib.items() if value.isdecimal()})
        failure_count = 0
        # Put failures first so a pathological result count cannot conceal them.
        for item in sorted(source_rows, key=lambda x: x.get("outcome") != "Failed")[:2000]:
            outcome = item.get("outcome", "Unknown")
            status = outcome if outcome in {"Passed", "Failed", "NotExecuted", "Inconclusive", "Timeout", "Error", "Aborted", "Warning"} else "Unknown"
            # xUnit display names can contain supplied parameter values; keep
            # the full method identity but omit arguments from report.
            name = (item.get("testName") or "").split("(", 1)[0]
            row = ET.SubElement(rows, tag("UnitTestResult"), {"testName": safe(name, 500, redact_long=False), "outcome": status})
            duration = item.get("duration", "")
            if re.fullmatch(r"\d{1,3}:\d{2}:\d{2}(?:\.\d{1,9})?", duration):
                row.set("duration", duration)
            if status in {"Failed", "Error", "Timeout", "Aborted"} and failure_count < 40:
                failure_count += 1
                error = item.find(tag("Output") + "/" + tag("ErrorInfo"))
                if error is not None:
                    info = ET.SubElement(ET.SubElement(row, tag("Output")), tag("ErrorInfo"))
                    for part, limit in (("Message", 2000), ("StackTrace", 3000)):
                        origin = error.find(tag(part))
                        if origin is not None:
                            ET.SubElement(info, tag(part)).text = safe(origin.text, limit, redact_long=part == "Message")
        summary.set("observedResults", str(len(source_rows)))
        summary.set("includedResults", str(len(rows)))
        summary.set("diagnosticStatus", "parsed")
    except (OSError, ValueError, ET.ParseError):
        summary.set("diagnosticStatus", "raw-trx-unavailable-or-invalid")
    ET.indent(output)
    ET.ElementTree(output).write(target, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    digest(Path(sys.argv[1]), Path(sys.argv[2]))
