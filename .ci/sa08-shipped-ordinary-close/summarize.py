"""Allowlisted stock application evidence. Never expose receipts, IDs or raw logs."""
from pathlib import Path
import json
import os
import stat
import sys

PHASES={
    'NETWORK_IDENTITY','NETWORK_ROUTES','NETWORK_HOSTS','NETWORK_PROCESS_RESOLVER','NETWORK_ENV','VERSIONS',
    'OFFLINE_BUILD','PRIVATE_CA','PG_TLS','APP_MIGRATE','APP_OFF_BOOT','FIXED_DRIVER_MODE','SYNTHETIC_TEACHER',
    'SYNTHETIC_TEACHER_LOGIN','SYNTHETIC_GROUP','SYNTHETIC_PUPIL','SYNTHETIC_LESSON','MEDIA_LOCAL',
    'APP_ON_BOOT','SHIPPED_SUPERVISOR','SHIPPED_PRECALL','CHROMIUM_TRUST','TEACHER_LOGIN',
    'TEACHER_LESSON_SELECTION','TEACHER_START_CONTROL','PUPIL_LOGIN','PUPIL_JOIN_CONTROL','BOTH_ROLE_MEDIA',
    'SHIPPED_BROWSER_READY','SHIPPED_ACTIVE_PROOF','SHIPPED_END_POST','SHIPPED_SDK_EVENTS','SHIPPED_FINAL_PROOF',
    'RESULT_PERMISSIONS','SHUTDOWN','COMPLETE'
}
SERVER={
    'schema':1,'providerCreateCompleted':1,'providerDeleteCompleted':1,'providerDelete200':1,
    'sameProviderNode':True,'exactRoomBound':True,'exactRoomAbsent':True,'postgresEnded':True,
    'boardPermitSamples':3,'sameBoardPermits':True,'boardDrawingNotTested':True,
}
BROWSER={
    'schema':1,'joins':2,'teacherStarts':1,'pupilStarts':0,'teacherEndPosts':1,'pupilDisconnectReason':'ROOM_DELETED',
    'remoteMediaDetached':2,'bothShowEnded':True,'cabinetsStayedOpen':True,
}
ROLES=('teacherInitial','pupilInitial')
MEDIA={'audioPackets':5,'audioSamples':1,'videoPackets':5,'framesDecoded':4,'renderedFrames':4}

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
    out={}
    for k,v in pairs:
        if k in out:
            raise ValueError()
        out[k]=v
    return out


def exact(obj, expected, extra=()):
    if type(obj) is not dict or set(obj)!=set(expected)|set(extra):
        raise ValueError()
    if any(type(obj[k]) is not type(v) or obj[k]!=v for k,v in expected.items()):
        raise ValueError()


def run(work,code,outer_cleanup):
    stage='UNKNOWN'
    try:
        observed=read_private(work/'phase',128).decode('ascii').strip()
        if observed in PHASES:
            stage=observed
        if code!='0' or outer_cleanup!='YES' or stage!='COMPLETE':
            raise ValueError()
        if read_private(work/'inner-cleanup',32)!=b'COMPLETE\n':
            raise ValueError()
        server=json.loads(read_private(work/'shipped-close-server.private.json',2048),object_pairs_hook=unique_keys)
        browser=json.loads(read_private(work/'shipped-close-browser.private.json',4096),object_pairs_hook=unique_keys)
        exact(server,SERVER)
        exact(browser,BROWSER,(*ROLES,'teacherDisconnectReason','browserRoomDeleted'))
        modes={'ROOM_DELETED':2,'CLIENT_INITIATED_AFTER_BOUND_200':1}
        reason=browser['teacherDisconnectReason']
        if type(reason) is not str or reason not in modes or type(browser['browserRoomDeleted']) is not int or browser['browserRoomDeleted']!=modes[reason]:
            raise ValueError()
        for role in ROLES:
            obj=browser[role]
            if type(obj) is not dict or set(obj)!=set(MEDIA):
                raise ValueError()
            if any(type(obj[k]) is not int or not lower<=obj[k]<=10_000_000 for k,lower in MEDIA.items()):
                raise ValueError()
    except (OSError,TypeError,ValueError):
        print(json.dumps({'status':'NOT_CONFIRMED','stage':stage},separators=(',',':')))
        return 1
    print(json.dumps({
        'status':'PASS','mode':'shipped_ordinary_close_local_tls',
        'applicationTree':'e0b078e838decafaa5268c0e5701c67a79b6152f',
        'actualProductEndRoute':True,'cabinetOffElsewhere':True,'managedCleanup':True,
        'namespaceRemoved':True,'postgresVerifyFull':True,'wanTurnNotTested':True,
        **SERVER,**BROWSER,'teacherDisconnectReason':reason,'browserRoomDeleted':modes[reason],
        'media':{r:browser[r] for r in ROLES}
    },separators=(',',':')))
    return 0


if __name__=='__main__':
    if len(sys.argv)!=4:
        raise SystemExit(2)
    raise SystemExit(run(Path(sys.argv[1]),sys.argv[2],sys.argv[3]))
