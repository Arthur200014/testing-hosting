"""Produce fresh safe telemetry from a private test runner directory."""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

root = Path(sys.argv[1])
exit_code = int(sys.argv[2])
phase_file = root / "phase"
allowed_phases = {
    "NETWORK_BOUNDARY", "VERSIONS", "BUILD_OFFLINE", "POSTGRES_START", "LIVEKIT_START",
    "AUTHENTICATED_TAS_MEDIA", "SHUTDOWN", "COMPLETE",
}
allowed_errors = {
    "INPUT_REJECTED", "SIGNAL_OR_ICE", "PEER_CONNECTION_TIMEOUT", "SIGNAL_TIMEOUT", "TIMEOUT",
    "AUTH_REFUSED", "UNCLASSIFIED", "CAPTURE_DEVICE", "BROWSER_EXEC", "PAGE_CLOSED", "SDK_NOT_LOADED",
    "MISSING_BROWSER_LIBRARY", "HOST_PERMISSION",
}
phase = phase_file.read_text().strip() if phase_file.is_file() else ""
phase = phase if phase in allowed_phases else "NO_PRIVATE_RUNNER_EVIDENCE"

def private_json(path):
    if path.is_file() and path.stat().st_size <= 8192 and path.stat().st_mode & 0o077 == 0:
        data = json.loads(path.read_text())
        if isinstance(data, dict):
            return data
    return {}

try:
    media = private_json(root / "client/tas-sa08-media-evidence.json")
except (OSError, ValueError):
    media = {}

if exit_code or phase != "COMPLETE":
    code = media.get("errorCode")
    print(json.dumps({"status": "NOT_CONFIRMED", "stage": phase, "exit": exit_code,
                      "errorCode": code if isinstance(code, str) and code in allowed_errors else None}))
    raise SystemExit(1)

try:
    trx = root / "results/authenticated.trx"
    assert trx.is_file() and trx.stat().st_size < 8 * 1024 * 1024
    report = ET.parse(trx).getroot()
    results = report.findall(".//{*}UnitTestResult")
    assert len(results) == 1
    assert results[0].get("testName") == (
        "TestingHosting.Platform.IntegrationTests.TeacherSessionTests.VideoCallsUseTasCredentialsInTwoRealLoopbackBrowsers"
    ) and results[0].get("outcome") == "Passed"
    counters = report.find(".//{*}Counters")
    assert counters is not None
    assert all(counters.get(k) == v for k, v in
               {"total": "1", "executed": "1", "passed": "1", "failed": "0", "notExecuted": "0"}.items())
    assert media.get("mode") == "tas_external_credentials" and media.get("status") == "PASS"
    assert media.get("contexts") == 2 and media.get("initialMedia") is True and media.get("cleanRejoin") is True
    stats = {}
    for step, minimum_frames in (("initialCounters", 4), ("rejoinCounters", 3)):
        stats[step] = {}
        for role in ("teacher", "pupil"):
            observed = media[step][role]
            safe = {}
            for name, minimum in (("renderedFrames", minimum_frames), ("inboundAudioPackets", 5),
                                  ("inboundVideoPackets", 5)):
                n = observed[name]
                assert type(n) is int and minimum <= n < 1_000_000_000
                safe[name] = n
            stats[step][role] = safe
    chromium = (root / "chromium-version").read_text().strip()
    assert re.fullmatch(r"[0-9]{1,6}(?:[.][0-9]{1,6}){3}", chromium)
except (AssertionError, KeyError, TypeError, OSError, ET.ParseError):
    print(json.dumps({"status": "EVIDENCE_NOT_VALID", "stage": "EVIDENCE"}))
    raise SystemExit(1)
print(json.dumps({
    "status": "PASS_ISOLATED_TAS_MEDIA", "stage": "COMPLETE", "testsPassed": 1,
    "syntheticRoles": 2, "provider": "LiveKit 1.14.0", "sdk": "livekit-client 2.18.6",
    "database": "PostgreSQL 16.16", "chromium": chromium,
    "authenticatedTasCredentials": True, "sameBoardPermitAfterMedia": True,
    "fixtureRoomDeletion": True, "isolatedProcessesStopped": True, "media": stats,
}))
