"""Publish allowlisted evidence after the exact authenticated UI test and safe cleanup.

The caller supplies a new private mktemp workspace, isolated process exit code,
and complete teardown result; the script never emits file or exception contents.
"""
from pathlib import Path
import json
import os
import re
import stat
import sys
import xml.etree.ElementTree as ET

TEST = (
    "TestingHosting.Platform.IntegrationTests.TeacherSessionTests."
    "VideoCallsUseLessonControlsInTwoTasLiveKitBrowsers"
)
CHECKS = (
    "initialMedia", "cleanLeave", "pupilRejoin", "transientUnavailable",
    "sameBoard", "noPersistentJwt", "independentDeviceControls",
    "noAutoCapture", "remoteMuteObserved", "freshMediaAfterRestore",
)
CLEANUP = ("liveKitStopped", "postgresStopped", "namespaceRemoved")
PHASES = {
    "NETWORK_BOUNDARY", "VERSIONS", "BUILD_OFFLINE", "POSTGRES_START", "LIVEKIT_START",
    "AUTHENTICATED_TAS_UI", "AUTHENTICATED_TAS_MEDIA", "SHUTDOWN", "COMPLETE",
}
DIAGNOSTIC_STAGES = {
    "PRIVATE_PREFLIGHT", "DATABASE_FIXTURE", "AUTH_SETUP", "AUTH_BOUNDARY", "BOARD_BASELINE",
    "UI_ROUTE", "BROWSER_PROCESS", "UI_RECEIPT", "BOARD_AFTER", "PROVIDER_CLEANUP",
    "INPUT", "BROWSER", "TEACHER_PAGE", "TEACHER_BOOTSTRAP", "TEACHER_BOARD",
    "TEACHER_CREATE", "TEACHER_JOIN", "TEACHER_CONNECT", "PUPIL_PAGE", "PUPIL_BOOTSTRAP",
    "PUPIL_BOARD", "PUPIL_JOIN", "PUPIL_CONNECT", "TEACHER_DEVICE_OPT_IN", "PUPIL_DEVICE_OPT_IN",
    "TEACHER_INITIAL_MEDIA", "PUPIL_INITIAL_MEDIA", "BROWSER_STATE_AUDIT", "MICROPHONE_MUTE",
    "MICROPHONE_RESTORE", "CAMERA_MUTE", "CAMERA_RESTORE", "PUPIL_LEAVE", "TRANSIENT_UNAVAILABLE",
    "PUPIL_REJOIN", "PUPIL_RECONNECT", "PUPIL_REJOIN_DEVICE_OPT_IN", "TEACHER_REJOIN_MEDIA",
    "PUPIL_REJOIN_MEDIA", "CLEAN_LEAVE", "BROWSER_TEARDOWN",
}
DIAGNOSTIC_CODES = {
    "INPUT_REJECTED", "BROWSER_EXEC", "UI_ASSET_HTTP", "UI_BOOTSTRAP_REJECTED", "BOARD_SCOPE",
    "CALL_HTTP_REJECTED", "CALL_SCOPE", "MEDIA_CREDENTIAL", "CAPTURE_POLICY", "ADMIN_CAPABILITY",
    "STORAGE_POLICY", "PAGE_EXCEPTION", "UNAVAILABLE_NOT_EXERCISED", "TIMEOUT", "UI_ASSERTION",
    "NO_VALID_BROWSER_RECEIPT",
}


def require(condition):
    if not condition:
        raise ValueError()


def private_bytes(path, maximum):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid())
    require(info.st_mode & 0o077 == 0 and 0 < info.st_size <= maximum)
    with path.open("rb") as stream:
        raw = stream.read(maximum + 1)
    require(0 < len(raw) <= maximum)
    return raw


def private_json(path):
    data = json.loads(private_bytes(path, 8192))
    require(isinstance(data, dict))
    return data


def runner_phase(root):
    try:
        value = private_bytes(root / "phase", 128).decode("ascii").strip()
        return value if value in PHASES else "NO_PRIVATE_RUNNER_EVIDENCE"
    except (OSError, ValueError):
        return "NO_PRIVATE_RUNNER_EVIDENCE"


def verify_private_directory(root):
    info = root.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and info.st_mode & 0o077 == 0)


def failure_evidence(root):
    try:
        verify_private_directory(root)
        value = private_json(root / "ui-failure.json")
        position = value.get("stage")
        reason = value.get("errorCode")
        if value.get("status") != "FAIL" or not isinstance(position, str) or position not in DIAGNOSTIC_STAGES \
                or not isinstance(reason, str) or reason not in DIAGNOSTIC_CODES:
            return {"diagnosticCode": "INVALID_FAILURE_RECEIPT"}
        return {"diagnosticStage": position, "diagnosticCode": reason}
    except FileNotFoundError:
        return {"diagnosticCode": "NO_FAILURE_RECEIPT"}
    except (OSError, ValueError):
        return {"diagnosticCode": "INVALID_FAILURE_RECEIPT"}


def validate(root):
    verify_private_directory(root)
    cleanup = private_json(root / "cleanup.json")
    require(all(cleanup.get(key) is True for key in CLEANUP))

    raw_trx = private_bytes(root / "results/authenticated-ui.trx", 8 * 1024 * 1024)
    require(not re.search(rb"<!\s*(?:DOCTYPE|ENTITY)\b", raw_trx, re.I))
    trx = ET.fromstring(raw_trx)
    items = trx.findall(".//{*}UnitTestResult")
    require(len(items) == 1)
    require(items[0].get("testName") == TEST and items[0].get("outcome") == "Passed")
    summary = trx.find(".//{*}Counters")
    require(summary is not None)
    expected = {"total": "1", "executed": "1", "passed": "1", "failed": "0", "notExecuted": "0"}
    require(all(summary.get(key) == value for key, value in expected.items()))

    receipt = private_json(root / "ui-evidence.json")
    require(receipt.get("mode") == "tas_lesson_call_ui" and receipt.get("status") == "PASS")
    require(type(receipt.get("contexts")) is int and receipt["contexts"] == 2)
    checks = receipt["checks"]
    require(isinstance(checks, dict) and all(checks.get(key) is True for key in CHECKS))
    certified = {key: True for key in CHECKS}

    stats = {}
    for phase in ("initialCounters", "rejoinCounters"):
        stats[phase] = {}
        for role in ("teacher", "pupil"):
            counters = receipt["counters"][phase][role]
            safe = {}
            for name, minimum in (("renderedFrames", 3), ("inboundAudioPackets", 5), ("inboundVideoPackets", 5)):
                n = counters[name]
                require(type(n) is int and minimum <= n < 1_000_000_000)
                safe[name] = n
            stats[phase][role] = safe

    browser = private_bytes(root / "chromium-version", 64).decode("ascii").strip()
    require(re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,6}){3}", browser) is not None)
    return {
        "status": "PASS_ISOLATED_TAS_LESSON_CALL_UI",
        "stage": "COMPLETE",
        "testsPassed": 1,
        "contexts": 2,
        "chromium": browser,
        "checks": certified,
        "providerStopped": True,
        "databaseStopped": True,
        "namespaceRemoved": True,
        "media": stats,
    }


def emit(record):
    print(json.dumps(record, separators=(",", ":"), ensure_ascii=True))


def main(argv):
    if len(argv) != 3:
        emit({"status": "EVIDENCE_NOT_VALID", "stage": "INPUT"})
        return 1
    try:
        root = Path(argv[1])
        exit_code = int(argv[2])
        require(root.is_absolute() and 0 <= exit_code <= 255)
        phase = runner_phase(root)
        if exit_code or phase != "COMPLETE":
            payload = {"status": "NOT_CONFIRMED", "stage": phase, "exit": exit_code}
            if exit_code and phase == "AUTHENTICATED_TAS_UI":
                payload.update(failure_evidence(root))
            emit(payload)
            return 1
        emit(validate(root))
        return 0
    except (AssertionError, KeyError, TypeError, OSError, ValueError, ET.ParseError):
        emit({"status": "EVIDENCE_NOT_VALID", "stage": "EVIDENCE"})
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
