"""Verify the exact stock ordinary-close receipt without publishing private logs."""
from pathlib import Path
import json
import os
import stat
import sys
from xml.etree import ElementTree as ET

TEST = 'TestingHosting.Platform.IntegrationTests.TeacherSessionTests.StockCabinetOrdinaryCloseDisconnectsBothAuthorizedBrowsers'
CODES = {
    'NETWORK_IDENTITY', 'NETWORK_ROUTES', 'NETWORK_HOSTS', 'NETWORK_PROCESS_RESOLVER', 'NETWORK_ENV',
    'VERSIONS', 'OFFLINE_BUILD', 'PRIVATE_CA', 'PG_TLS', 'APP_MIGRATE', 'APP_OFF_BOOT', 'FIXED_DRIVER_MODE',
    'SYNTHETIC_TEACHER', 'SYNTHETIC_TEACHER_LOGIN', 'SYNTHETIC_GROUP', 'SYNTHETIC_PUPIL', 'SYNTHETIC_LESSON',
    'MEDIA_LOCAL', 'AUTHENTICATED_STOCK_CLOSE', 'CHROMIUM_TRUST', 'TEACHER_LOGIN', 'TEACHER_LESSON_SELECTION',
    'TEACHER_START_CONTROL', 'PUPIL_LOGIN', 'PUPIL_JOIN_CONTROL', 'BOTH_ROLE_MEDIA',
    'STOCK_CLOSE_ARM', 'STOCK_CLOSE_SERVER', 'STOCK_CLOSE_EVENTS', 'RESULT_PERMISSIONS', 'SHUTDOWN', 'COMPLETE',
}
SERVER = {
    'schema':1, 'exactBoundRoom':True, 'joinedRoles':2, 'closeRequests':2, 'deleteDispatches':1,
    'typedDeleteOk':True, 'exactRoomAbsent':True, 'durableEnded':True, 'sameLessonBoardPermits':True,
    'browserRoomDeleted':2, 'boardPermitSamples':3, 'boardDrawingNotTested':True,
}
BROWSER = {'schema':1, 'teacherStarts':1, 'pupilStarts':0, 'joins':2, 'roomDeleted':2, 'remoteMediaDetached':2}
ROLES = ('teacherInitial', 'pupilInitial')
MINIMUM = {'audioPackets':5, 'audioSamples':1, 'videoPackets':5, 'framesDecoded':4, 'renderedFrames':4}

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



def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


def validate_exact(actual, expected, extra=()):
    if type(actual) is not dict or set(actual) != set(expected) | set(extra):
        raise ValueError()
    for name, value in expected.items():
        if type(actual[name]) is not type(value) or actual[name] != value:
            raise ValueError()


def validate_trx(body):
    if b'<!' in body:
        raise ValueError()
    xml = ET.fromstring(body)
    results, counters = xml.findall('.//{*}UnitTestResult'), xml.findall('.//{*}Counters')
    expected = {'total':'1','executed':'1','passed':'1','failed':'0','notExecuted':'0'}
    if len(results) != 1 or len(counters) != 1 or any(counters[0].get(k) != v for k,v in expected.items()):
        raise ValueError()
    if results[0].get('testName') != TEST or results[0].get('outcome') != 'Passed':
        raise ValueError()


def run(work, result, outer_cleanup):
    stage='UNKNOWN'
    try:
        label=read_private(work/'phase',128).decode('ascii').strip()
        if label in CODES:
            stage=label
        if stage!='COMPLETE' or result!='0' or outer_cleanup!='YES':
            raise ValueError()
        if read_private(work/'inner-cleanup',32) != b'COMPLETE\n':
            raise ValueError()
        validate_trx(read_private(work/'results'/'stock-ordinary-close.trx',4*1024*1024))
        server=json.loads(read_private(work/'stock-ordinary-close-server.private.json',2048), object_pairs_hook=unique_keys)
        validate_exact(server,SERVER)
        browser=json.loads(read_private(work/'stock-ordinary-close-browser.private.json',4096), object_pairs_hook=unique_keys)
        validate_exact(browser,BROWSER,ROLES)
        for role in ROLES:
            values=browser[role]
            if type(values) is not dict or set(values) != set(MINIMUM):
                raise ValueError()
            for k, lower in MINIMUM.items():
                if type(values[k]) is not int or not lower <= values[k] <= 10_000_000:
                    raise ValueError()
    except (OSError, ValueError, TypeError, ET.ParseError):
        print(json.dumps({'status':'NOT_CONFIRMED','stage':stage},separators=(',',':')))
        return 1
    print(json.dumps({
        'status':'PASS','mode':'stock_authenticated_ordinary_close_local_tls',
        'actualCabinet':True,'verifyFull':True,'trustedLocalCa':True,
        'managedCleanup':True,'namespaceRemoved':True,'wanTurnNotTested':True,
        **SERVER,'media':{k:browser[k] for k in ROLES},'remoteMediaDetached':BROWSER['remoteMediaDetached']
    },separators=(',',':')))
    return 0


if __name__ == '__main__':
    if len(sys.argv)!=4:
        raise SystemExit(2)
    raise SystemExit(run(Path(sys.argv[1]),sys.argv[2],sys.argv[3]))
