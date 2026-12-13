"""One exact Git source snapshot for the private worker payload. No transport
of repository settings, hooks, unrelated blobs, author credentials or runtime
authority. The issuer owns staging and cleanup, UID and namespace separation.
"""
import hashlib, io, os, re, stat, subprocess, zlib
from pathlib import Path

SOURCE = '1e313d50b17209f2ffce99834417bd0b56c8458b'
TREE = 'ba554a31f57696a0ea47ea6e9274080e95cedbe1'
PLATFORM = 'b17ba41b16af19793c388e9ded715426fd999c53'
LISTING = 'ae96a73ce5df68cea43142c4776a6ca02fce5cadf89890b49016c644fb234dac'
SIZE = 7806008
SHA256 = '98d1ee4970218e5219de71de437e88caf032320b3bbb60a28b6dfd063629710b'
ENV = {'GIT_NO_LAZY_FETCH':'1', 'GIT_NO_REPLACE_OBJECTS':'1', 'GIT_CONFIG_NOSYSTEM':'1',
       'GIT_CONFIG_GLOBAL':'/dev/null', 'GIT_ALLOW_PROTOCOL':'', 'GIT_TERMINAL_PROMPT':'0',
       'GIT_ASKPASS':'/bin/false', 'HOME':'/nonexistent', 'PATH':'/usr/bin:/bin', 'LANG':'C'}


def _need(x):
    if not x:
        raise ValueError('SOURCE_SNAPSHOT_UNVERIFIED')


def _git(root, *args, data=b''):
    return subprocess.check_output(['/usr/bin/git','--no-lazy-fetch','-c','core.hooksPath=/dev/null',*args],
                                   input=data, stderr=subprocess.DEVNULL, cwd=root, env=ENV, timeout=15)


def _root(p):
    _need(os.getuid() == os.geteuid() != 0 and p.is_absolute() and p == p.resolve())
    st = p.lstat()
    _need(stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and stat.S_IMODE(st.st_mode) == 0o700)


def _check(snapshot):
    _need(type(snapshot) is bytes and len(snapshot) == SIZE and hashlib.sha256(snapshot).hexdigest() == SHA256)


def capture(checkout):
    """Called by the authorized owner of the independently hash-checked checkout."""
    _root(checkout)
    _need(_git(checkout,'rev-parse','HEAD','HEAD^{tree}','HEAD:platform').decode().splitlines() ==
          [SOURCE, TREE, PLATFORM])
    listing = _git(checkout,'ls-tree','-rtz','HEAD','--','platform/','compose.yaml')
    _need(hashlib.sha256(listing).hexdigest() == LISTING)
    ids = {row.split(b'\t')[0].split()[2] for row in listing.split(b'\0')[:-1]}
    ids.update([SOURCE.encode(), TREE.encode()])
    _need(len(ids)==741)
    snapshot = _git(checkout,'cat-file','--batch',data=b''.join(oid+b'\n' for oid in sorted(ids)))
    _check(snapshot)
    return snapshot


def restore(snapshot, empty):
    """Worker service staging before Node: fresh owner-only path, not the browser cwd.
    Invoke only with the bytes from the authenticated sealed worker payload.
    """
    _need(os.getuid()==os.getgid()==os.geteuid()==os.getegid()==1650)
    for name in ('uid_map', 'gid_map'):
        rows = [tuple(map(int, row.split())) for row in Path('/proc/self', name).read_text().splitlines()]
        _need(rows[0][0] == 0 and rows[0][1] > 0 and rows[0][2] == 1
              and any(first > 0 and outer > 0 and first <= 1650 < first + count
                      for first, outer, count in rows))
    return _restore(snapshot,empty)


def _restore(snapshot, empty):
    _check(snapshot)
    _root(empty)
    _need(not any(empty.iterdir()))
    _git(empty, 'init','--quiet','--template=','--object-format=sha1')
    dot = empty/'.git'
    # Native Git loose objects. No fetch, no external packfile, no imported config.
    stream = io.BytesIO(snapshot)
    counts = {b'commit':0,b'tree':0,b'blob':0}
    for _ in range(741):
        oid, kind, n = stream.readline(100).strip().split()
        _need(kind in counts and re.fullmatch(b'[0-9a-f]{40}', oid) and n.isdigit())
        counts[kind] += 1
        data = stream.read(int(n))
        _need(len(data)==int(n) and stream.read(1)==b'\n')
        raw = kind+b' '+n+b'\0'+data
        _need(hashlib.sha1(raw).hexdigest().encode()==oid)
        p = dot/'objects'/oid[:2].decode()
        p.mkdir(mode=0o700,exist_ok=True)
        with (p/oid[2:].decode()).open('xb') as f:
            f.write(zlib.compress(raw,1))
            os.fchmod(f.fileno(),0o400)
    _need(not stream.read(1) and counts == {b'commit':1,b'tree':44,b'blob':696})
    (dot/'shallow').write_text(SOURCE+'\n')
    _git(empty,'update-ref','--no-deref','HEAD',SOURCE)
    _git(empty,'restore','--source='+SOURCE,'--staged','--worktree','--','platform/','compose.yaml')
    _need(not _git(empty,'remote') and not (dot/'hooks').exists() and capture(empty)==snapshot)
    listing = _git(empty,'ls-tree','-rz','HEAD','--','platform/','compose.yaml')
    rows = listing.split(b'\0')[:-1]
    _need(len(rows)==699 and len(_git(empty,'ls-files','-z').split(b'\0'))==700)
    for row in rows:
        meta, name = row.split(b'\t',1)
        mode, kind, oid = meta.split()
        path = empty/name.decode()
        s = path.lstat()
        _need(kind==b'blob' and mode in (b'100644', b'100755') and stat.S_ISREG(s.st_mode)
              and s.st_nlink==1 and s.st_uid==os.getuid() and path.resolve()==path
              and bool(s.st_mode & 0o100)==(mode==b'100755'))
        raw = path.read_bytes()
        _need(hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest().encode()==oid)
        path.chmod(0o500 if mode==b'100755' else 0o400)
    _need(not _git(empty,'diff','--quiet','--no-ext-diff','HEAD','--','platform/','compose.yaml')
          and not _git(empty,'ls-files','--others','--','platform/','compose.yaml'))
    return empty
