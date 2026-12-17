#!/usr/bin/env python3
import json
import os
from pathlib import Path
import stat
import sys
from xml.etree import ElementTree

TEST = (
    "TestingHosting.Platform.IntegrationTests.TeacherSessionTests."
    "VideoCallsOrdinaryCloseDisconnectsTwoAuthorizedLiveKitBrowsers"
)
EXPECTED = {
    "schema": 1, "authenticatedRoles": 2, "browsersConnected": 2, "browsersRoomDeleted": 2,
    "createDispatches": 1, "deleteDispatches": 1, "typedDeleteOk": True, "exactRoomAbsent": True,
    "durableEnded": True, "sameLessonBoardPermits": True, "boardDrawingNotTested": True,
}
STAGES = {
    "PRIVATE_NAMESPACE", "PINNED_VERSIONS", "BUILD_OFFLINE", "TLS_TRUST", "POSTGRES_TLS",
    "LIVEKIT_PRIVATE_TLS", "AUTHENTICATED_CLOSE", "TEARDOWN", "COMPLETE",
}


def own_private(path, limit):
    # No symbolic links, pipes or collision with another job's file.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or
                stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > limit):
            raise ValueError
        data = stream.read(limit + 1)
        if not data or len(data) > limit:
            raise ValueError
        return data


def unique_pairs(pairs):
    decoded = {}
    for key, value in pairs:
        if key in decoded:
            raise ValueError
        decoded[key] = value
    return decoded


def run(work, exit_code, namespace_removed):
    phase = "UNKNOWN"
    try:
        observed = own_private(work / "phase", 96).decode("ascii").strip()
        if observed in STAGES:
            phase = observed
        if exit_code != "0" or namespace_removed != "YES" or phase != "COMPLETE":
            raise ValueError
        if own_private(work / "inner-cleanup", 32) != b"COMPLETE\n":
            raise ValueError
        report = json.loads(own_private(work / "ordinary-close-evidence.json", 2048), object_pairs_hook=unique_pairs)
        if not isinstance(report, dict) or report != EXPECTED:
            raise ValueError
        if any(type(report[name]) is not type(value) for name, value in EXPECTED.items()):
            raise ValueError
        trx = ElementTree.fromstring(own_private(work / "results" / "ordinary-close.trx", 4 * 1024 * 1024))
        counters = trx.find(".//{*}Counters")
        cases = trx.findall(".//{*}UnitTestResult")
        if counters is None or any(counters.get(k) != v for k, v in {
            "total": "1", "executed": "1", "passed": "1", "failed": "0", "notExecuted": "0"
        }.items()):
            raise ValueError
        if len(cases) != 1 or cases[0].get("testName") != TEST or cases[0].get("outcome") != "Passed":
            raise ValueError
    except (OSError, ValueError, TypeError, ElementTree.ParseError):
        print(json.dumps({"status": "NOT_CONFIRMED", "stage": phase}, separators=(",", ":")))
        return 1
    print(json.dumps({"status": "PASS", "scope": "isolated_authenticated_fixture", **EXPECTED}, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(2)
    raise SystemExit(run(Path(sys.argv[1]), sys.argv[2], sys.argv[3]))
