"""Moby 28 VFS image-only lifecycle. Not a DB or live-admission issuer.

Bind entries from the original fresh root directory FD, never from a supplied
filesystem path. Witness the exact IID, seven layerdb ChainIDs and their seven
VFS cache roots. No host tree removal or traversal of rootfs contents.
"""
from contextlib import ExitStack, closing
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import stat
import struct
import time
from types import ModuleType

stage = ModuleType('_scale07_import')
src = Path(__file__).with_name('scale07-image-import.py')
raw = src.read_bytes()
if hashlib.sha256(raw).hexdigest() != '16e8c4aa1ada46aad9d6da994b5ddb15f0ca713790501763ea5efaebc60d4edf':
    raise ImportError('wrong import stage')
stage.__file__ = str(src)
exec(compile(raw, str(src), 'exec'), vars(stage))
net, require = stage.net, stage.require

IMAGE = ('data', 'image', 'vfs')
LAYERDB = IMAGE + ('layerdb',)
CHAINS = LAYERDB + ('sha256',)
CONTENT = IMAGE + ('imagedb', 'content', 'sha256')
META = IMAGE + ('imagedb', 'metadata', 'sha256')
DRIVER = ('data', 'vfs')
CACHE = DRIVER + ('dir',)
BASE = 'sha256:fe9cddca9c54322de8ec07f1538368bca464a07566edd8d02d37d5778b14b112'
PG = 'sha256:7ca836c067afa3803fd1bdfe759372265d0b1918a1cae475a16f4490034b3408'


def _hash(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


def _chains(image):
    # layer/layer.go:CreateChainID. Except the first, NOT the diff IDs.
    require(type(image) is stage._Identity and image.base_iid == BASE and len(image.layers) == 7
            and stage._digest(image.iid) not in (BASE, PG) and len(set(image.layers)) == 7,
            'RUNTIME_ONLY')
    ids = []
    for diff in image.layers:
        stage._digest(diff)
        ids.append(_hash((ids[-1] + ' ' + diff).encode('ascii')) if ids else diff)
    require(len(set(ids + [image.iid])) == 8, 'CHAIN_COLLISION')
    return tuple(ids)


def _mount(fd):
    rows = (Path('/proc/self/fdinfo') / str(fd)).read_text().splitlines()
    mount, = [int(x.split()[1]) for x in rows if x.startswith('mnt_id:')]
    require(mount > 0, 'MOUNT_ID')
    return mount


class _Roots:
    """Hold directory and metadata FDs across an engine-owned release.

    Captures names and metadata only at the VFS/dir boundary. A surviving FD
    with st_nlink=0 is evidence for its own inode, not for unobserved files.
    The separate exclusive supervisor must attest no alias or nested mount in
    the daemon namespace, no outside writers, and actual whole-scope cleanup.
    """
    def __init__(self, parent, image):
        self._stack = ExitStack()
        self.image, self.chains = image, _chains(image)
        self.root, self.mount = os.fstat(parent), _mount(parent)
        require(stat.S_ISDIR(self.root.st_mode) and self.root.st_uid == os.getuid()
                and self.root.st_nlink and not self.root.st_mode & 0o077, 'UNOWNED_ROOT')
        self.pins = {(): (parent, self.root)}
        self.subject = set()
        self.phase = 'INITIAL'

    def close(self):
        self._stack.close()

    def _open(self, path, *, file=False, subject=False):
        if path not in self.pins:
            require(self.phase in ('INITIAL', 'CAPTURING'), 'UNEXPECTED_ENTRY')
            parent = self._open(path[:-1], subject=path[:-1] in self.subject) if path[:-1] else self.pins[()][0]
            name = path[-1]
            require(re.fullmatch('[a-z0-9][a-z0-9.-]{0,80}', name), 'NON_COMPONENT')
            flags = os.O_CLOEXEC | os.O_NOFOLLOW | (os.O_PATH if file else os.O_RDONLY | os.O_DIRECTORY)
            fd = os.open(name, flags, dir_fd=parent)
            self._stack.callback(os.close, fd)
            st = os.fstat(fd)
            require(_mount(fd) == self.mount and st.st_dev == self.root.st_dev
                    and st.st_uid == os.getuid() and st.st_gid == os.getgid()
                    and not st.st_mode & 0o022 and st.st_nlink > 0
                    and ((stat.S_ISREG(st.st_mode) and st.st_nlink == 1) if file else stat.S_ISDIR(st.st_mode))
                    and all(not os.path.samestat(st, s) for _, s in self.pins.values()), 'UNOWNED_ENTRY')
            self.pins[path] = fd, st
            if subject:
                self.subject.add(path)
        require((path in self.subject) == subject and stat.S_ISREG(self.pins[path][1].st_mode) == file,
                'ENTRY_ROLE')
        return self.pins[path][0]

    def _check(self, gone=False):
        for path, (fd, start) in self.pins.items():
            s = os.fstat(fd)
            require(os.path.samestat(s, start) and _mount(fd) == self.mount, 'PIN_REPLACED')
            if gone and path in self.subject:
                require(s.st_nlink == 0, 'VFS_LINKS_REMAIN')
                continue
            require(s.st_nlink > 0 and (s.st_mode, s.st_uid, s.st_gid)
                    == (start.st_mode, start.st_uid, start.st_gid), 'OWNER_DRIFT')
            if path:
                pfd = self.pins[path[:-1]][0]
                require(os.path.samestat(s, os.stat(path[-1], dir_fd=pfd, follow_symlinks=False)), 'PATH_DRIFT')
            if path in self.subject:
                require((s.st_nlink, s.st_size, s.st_ctime_ns) ==
                        (start.st_nlink, start.st_size, start.st_ctime_ns), 'METADATA_DRIFT')

    def _read(self, path, limit=80):
        key = self._open(path, file=True, subject=True)
        s = os.fstat(key)
        require(0 < s.st_size <= limit, 'UNBOUNDED_METADATA')
        # O_PATH and no-follow type/owner checks above precede every read.
        fd = os.open(path[-1], os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK,
                     dir_fd=self.pins[path[:-1]][0])
        try:
            require(os.path.samestat(os.fstat(fd), s) and _mount(fd) == self.mount, 'READ_DRIFT')
            b = os.pread(fd, limit + 1, 0)
            require(len(b) == s.st_size and os.fstat(fd).st_ctime_ns == s.st_ctime_ns, 'READ_DRIFT')
            return b
        finally:
            os.close(fd)

    def _only(self, path, entries):
        require(set(os.listdir(self._open(path, subject=path in self.subject))) == entries, 'EXTRA_OBJECT')

    def _shape(self):
        self._only(META, set())
        require(set(os.listdir(self._open(DRIVER))) <= {'dir'}, 'FOREIGN_GRAPH')
        folders = set(os.listdir(self._open(LAYERDB)))
        require(folders <= {'sha256', 'tmp', 'mounts'}, 'FOREIGN_LAYER')
        for name in folders - {'sha256'}:
            self._only(LAYERDB + (name,), set())

    def empty_start(self):
        require(self.phase == 'INITIAL', 'ALREADY_BOUND')
        self.phase = 'CAPTURING'
        self._shape()
        self._only(CONTENT, set())
        for path in (CACHE, CHAINS):
            if path[-1] in os.listdir(self.pins[path[:-1]][0]):
                self._only(path, set())
        self._check()
        self.phase = 'EMPTY'

    def capture(self, size):
        require(self.phase == 'EMPTY' and type(size) is int and size > 0, 'WRONG_PHASE')
        self.phase = 'CAPTURING'
        self._check()
        self._shape()
        iid = self.image.iid
        self._only(CONTENT, {iid[7:]})
        raw = self._read(CONTENT + (iid[7:],), 1 << 20)
        require(_hash(raw) == iid and json.loads(raw)['rootfs'] == {
                'type': 'layers', 'diff_ids': list(self.image.layers)}, 'CONFIG_MISMATCH')
        self._only(CHAINS, {chain[7:] for chain in self.chains})
        dirs, total = set(), 0
        for i, chain in enumerate(self.chains):
            here = CHAINS + (chain[7:],)
            self._open(here, subject=True)
            names = {'diff', 'size', 'cache-id', 'tar-split.json.gz'}
            self._only(here, names | ({'parent'} if i else set()))
            if i:
                require(self._read(here + ('parent',)) == self.chains[i-1].encode(), 'CHAIN_PARENT')
            require(self._read(here + ('diff',)) == self.image.layers[i].encode(), 'LAYER_DIFF')
            raw_size = self._read(here + ('size',))
            require(re.fullmatch(rb'0|[1-9][0-9]{0,12}', raw_size), 'LAYER_SIZE')
            total += int(raw_size)
            cache = net.full_id(self._read(here + ('cache-id',)).decode('ascii'))
            require(cache not in dirs, 'SHARED_CACHE')
            dirs.add(cache)
            self._open(here + ('tar-split.json.gz',), file=True, subject=True)
        require(total == size, 'SIZE_MISMATCH')
        self._only(CACHE, dirs)
        for cache in sorted(dirs):
            self._open(CACHE + (cache,), subject=True)
        self._check()
        self.phase = 'CAPTURED'
        records = [('/'.join(p), s.st_dev, s.st_ino, s.st_ctime_ns, s.st_size)
                   for p, (_, s) in sorted(self.pins.items())]
        return _hash(stage._wire_json([self.mount, records]).encode('ascii'))

    def recheck(self):
        require(self.phase == 'CAPTURED', 'NO_CAPTURE')
        self._check()
        self._shape()
        self._only(CONTENT, {self.image.iid[7:]})
        for path in (CACHE, CHAINS):
            self._only(path, {p[-1] for p in self.subject if p[:-1] == path})
        self._check()

    def released(self):
        require(self.phase == 'CAPTURED', 'NO_CAPTURE')
        self.phase = 'VERIFYING_RELEASE'
        self._check(gone=True)
        self._shape()
        for path in (CONTENT, CACHE, CHAINS):
            self._only(path, set())
        self._check(gone=True)
        self.phase = 'RELEASED'
        return len(self.subject)


def _issued(journal, engine, image, stamp):
    """Match only the just-produced in-memory journal, never a recovered file."""
    journal.check()
    rows = [json.loads(x) for x in journal._ledger.splitlines()]
    require(len(rows) == 3, 'WRONG_LEDGER')
    start, reply, confirmed = rows
    token = net.full_id(start['token'])
    joint = dict(slot='runtime', project=engine._scope, daemon=engine._daemon, token=token,
                 bytes=stamp[2], **image.receipt())
    require(start == dict(event='INTENT', **joint)
            and reply == dict(event='LOAD_RESPONSE', start=reply['start'], end=reply['end'], **joint)
            and confirmed == dict(event='CONFIRMED', size=confirmed['size'], **joint)
            and type(reply['start']) is type(reply['end']) is int
            and 0 < reply['start'] <= reply['end'] <= time.time_ns()
            and type(confirmed['size']) is int and confirmed['size'] > 0, 'WRONG_LEDGER')
    return token, confirmed['size']


def _released(reply, event, image, start, end):
    # image_delete.go returns top-to-bottom ChainIDs, NOT a diffID list.
    # An untag or partial reference release is NOT a successful removal.
    require(reply == [{'Deleted': item} for item in (image.iid, *reversed(_chains(image)))],
            'PARTIAL_RELEASE')
    actor = {'ID': image.iid, 'Attributes': {'name': image.iid}}
    require(type(event) is dict and event.get('Type') == 'image' and event.get('scope') == 'local'
            and event.get('Action') == event.get('status') == 'delete'
            and event.get('id') == image.iid and not event.get('from') and event.get('Actor') == actor
            and type(event.get('timeNano')) is int and start <= event['timeNano'] <= end
            and event.get('time') == event['timeNano'] // 10**9, 'REMOVAL_EVENT')


def _single_use(supervisor, e, journal, image, roots, fd, stamp, witness):
    # Called only by the approved issuer in this process; never export a
    # reusable path, request, token or method for deleting arbitrary IDs.
    stage._require_vfs_supervisor(supervisor)
    token, size = _issued(journal, e, image, stamp)
    require(e._attempted and e._event_path and not e._busy and not e._active
            and stage._fd_pin(fd) == stamp and roots.image is image
            and journal.parent == roots.pins[()][0], 'LEASE_CHANGED')
    supervisor.assert_bound(e, journal, image)
    raw = stage._exchange(e, supervisor, journal, image)[0]
    require(stage._inspect(raw, image) == stage._census(e, image) == size, 'IDENTITY_CHANGED')
    roots.recheck()
    # Mandatory non-forced, non-pruning, untagged full IID; never by volume
    # name, registry alias, stale receipt or caller-supplied digest.
    packet = ('DELETE /v1.48/images/' + stage._digest(image.iid) +
              '?force=0&noprune=1 HTTP/1.1\r\nHost: api.moby.localhost\r\n'
              'Content-Length: 0\r\nConnection: close\r\n\r\n').encode('ascii')
    ledger = _hash(journal._ledger)
    joint = dict(slot='runtime', project=e._scope, daemon=e._daemon, token=token,
                 imageIID=image.iid, pinsSHA256=witness, loadLedgerSHA256=ledger, packetSHA256=_hash(packet))
    journal.record('RELEASE_INTENT', **joint)
    journal.check()
    roots.recheck()
    supervisor.assert_bound(e, journal, image)
    # Still behind the same closed issuer. No socket argument, CLI, URL
    # import, daemon fallback, or replay on a lost response. Verify peer,
    # receipt and original inodes once more on the connected channel.
    e._busy = True
    try:
        path = e._check()
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
            conn.settimeout(min(3., max(.001, e._until - time.monotonic())))
            conn.connect(str(path))
            pid, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
            require(uid == os.getuid(), 'SOCKET_UNPROVEN')
            e._owner(pid)
            e._check()
            roots.recheck()
            journal.check()
            supervisor.assert_bound(e, journal, image)
            remaining = e._until - time.monotonic()
            require(remaining > 0 and stage._fd_pin(fd) == stamp, 'LEASE_EXPIRED')
            conn.settimeout(min(60., remaining))
            start = time.time_ns()
            conn.sendall(packet)
            reply = stage._json200(conn)
            end = time.time_ns()
            e._owner(pid)
            e._check()
    finally:
        e._busy = False
    journal.check()
    supervisor.assert_bound(e, journal, image)
    journal.record('RELEASE_RESPONSE', responseSHA256=_hash(stage._wire_json(reply).encode('ascii')),
                   start=start, end=end, **joint)
    e._event_path = net.event_endpoint(start, time.time_ns())
    _released(reply, e._get(e._event_path), image, start, end)
    require(e.reconcile() == 6 and stage._fd_pin(fd) == stamp, 'NOT_EMPTY')
    count = roots.released()
    journal.record('IMAGE_ROOTS_UNLINKED', observedLinks=count, **joint)
    journal.check()
    supervisor.assert_bound(e, journal, image)
    e._check()
    return count


def observe_and_release_once(checkout, workspace, supervisor):
    """Image-only, same-job entrypoint. A DB image needs its own separate phase.

    The guard is intentionally still closed. No resetting _attempted, no
    re-opening a ledger and no conversion of this result to a DB start token.
    """
    stage._require_vfs_supervisor(supervisor)
    with stage._fresh_build(checkout, workspace) as (image, fd, stamp):
        with supervisor.owned_scope(image) as engine:
            require(type(engine) is net.LiveEngine, 'PRIVATE_SCOPE_REQUIRED')
            with closing(engine):
                engine._check()
                with closing(stage._Ledger(engine)) as journal:
                    require(not journal._ledger, 'STALE_LEDGER')
                    with closing(_Roots(journal.parent, image)) as roots:
                        # owned_scope must reconcile and contain on any exit,
                        # including BaseException before INTENT, independent
                        # of _stage's own post-INTENT failure capture.
                        supervisor.assert_bound(engine, journal, image)
                        roots.empty_start()
                        journal.check()
                        observed = stage._stage(supervisor, engine, image, fd, stamp, journal)
                        token, size = _issued(journal, engine, image, stamp)
                        require(observed['token'] == token and observed['runtimeAdmission'] == 'BLOCKED',
                                'OBSERVATION_MISMATCH')
                        witness = roots.capture(size)
                        count = _single_use(supervisor, engine, journal, image, roots, fd, stamp, witness)
                        return dict(status='OBSERVED_VFS_ROOTS_ONLY', imageIID=image.iid, roots=7,
                                    pinnedLinksGone=count, descendants='NOT_VERIFIED', cleanup='UNPROVEN',
                                    runtimeAdmission='BLOCKED', postgres='NOT_RUN', servicesStarted=0)
