"""Publish only tightly validated synthetic counts, never paths or private output."""
from pathlib import Path
import json
import os
import stat
import sys

CODES = {
    'NETWORK', 'NETWORK_IDENTITY', 'NETWORK_ROUTES', 'NETWORK_HOSTS', 'NETWORK_PROCESS_RESOLVER', 'NETWORK_ENV', 'VERSIONS', 'OFFLINE_BUILD', 'PRIVATE_CA', 'PG_TLS', 'APP_MIGRATE', 'APP_OFF_BOOT',
    'FIXED_DRIVER_MODE', 'SYNTHETIC_TEACHER', 'SYNTHETIC_TEACHER_LOGIN', 'SYNTHETIC_GROUP', 'SYNTHETIC_PUPIL',
    'SYNTHETIC_LESSON', 'MEDIA_LOCAL', 'APP_ON_BOOT', 'CHROMIUM_TRUST',
    'TEACHER_LOGIN', 'TEACHER_LESSON_SELECTION', 'TEACHER_START_CONTROL', 'PUPIL_LOGIN',
    'PUPIL_JOIN_CONTROL', 'BOTH_ROLE_MEDIA', 'PUPIL_REJOIN', 'EXACT_DURABLE_STATE',
    'SHUTDOWN', 'COMPLETE',
}
ROLES = ('teacherInitial', 'pupilInitial', 'teacherAgain', 'pupilAgain')
THRESHOLDS = {'audioPackets':5, 'audioSamples':1, 'videoPackets':5, 'framesDecoded':4, 'renderedFrames':4}
counts = {'teacherStarts':1, 'pupilStarts':0, 'joins':3}


def read_private(path, maximum):
    seen = path.lstat()
    if (not stat.S_ISREG(seen.st_mode) or stat.S_IMODE(seen.st_mode) != 0o600
            or seen.st_uid != os.getuid() or not 0 < seen.st_size <= maximum):
        raise ValueError()
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        current = os.fstat(source.fileno())
        if ((seen.st_dev, seen.st_ino) != (current.st_dev, current.st_ino)
                or not stat.S_ISREG(current.st_mode) or stat.S_IMODE(current.st_mode) != 0o600
                or current.st_uid != os.getuid()):
            raise ValueError()
        body = source.read(maximum + 1)
        if not 0 < len(body) <= maximum:
            raise ValueError()
        return body


try:
    work, exit_code = Path(sys.argv[1]), int(sys.argv[2])
    stage = read_private(work/'phase', 128).decode('ascii').strip()
except Exception:
    print('{"status":"NOT_CONFIRMED","stage":"UNKNOWN"}')
    raise SystemExit(1)
try:
    if exit_code != 0 or stage != 'COMPLETE':
        raise ValueError()
    raw = json.loads(read_private(work/'product-browser-evidence.private.json', 2048))
    if set(raw) != set(ROLES) | set(counts):
        raise ValueError()
    for count, target in counts.items():
        if type(raw[count]) is not int or raw[count] != target:
            raise ValueError()
    for role in ROLES:
        if set(raw[role]) != set(THRESHOLDS):
            raise ValueError()
        for key, minimum in THRESHOLDS.items():
            value = raw[role][key]
            if type(value) is not int or not minimum <= value <= 10_000_000:
                raise ValueError()
except Exception:
    print(json.dumps({'status':'NOT_CONFIRMED','stage':stage if stage in CODES else 'UNKNOWN'}))
    raise SystemExit(1)
print(json.dumps({
    'status':'PASS','candidate':'361dbe68c12b2b7f79df9b22fb30fb2f4643fac6','mode':'staging_product_local_tls',
    'chromium':'141.0.7390.37','livekit':'1.14.0','postgres':'16.16','managedCleanup':True,
    'actualCabinet':True,'verifyFull':True,'trustedLocalCa':True,'wanTurnNotTested':True,
    'boardTransportNotTested':True,'metrics':raw
}, separators=(',', ':')))
