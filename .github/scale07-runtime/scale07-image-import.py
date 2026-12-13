"""SCALE07: private same-process VFS image-load stage, not a workflow or CLI.

Producer and supervisor have to run in the same approved bootstrap process.
No artifact/URL/tag/JSON receipt as input. Import is closed until the supervisor
can certify exclusive mutation AND whole-scope cleanup of populated VFS data.
This file does not implement that authority or authorize starting a DB/service.
"""
import contextlib
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import socket
import stat
import struct
import sys
import tarfile
import time
from types import FunctionType, ModuleType
from typing import NamedTuple

# Exact reviewed private lease, not a path or socket chosen by the caller.
net = ModuleType('_scale07_private_network')
_lease = Path(__file__).with_name('scale07-private-network.py')
_src = _lease.read_bytes()
if hashlib.sha256(_src).hexdigest() != '8ce5bd28201f288f7f936e517b1ab939a4593ce3f2a069c5028e49f95dd7c90d':
    raise ImportError('private lease differs')
net.__file__ = str(_lease)
exec(compile(_src, str(_lease), 'exec'), vars(net))
require, Blocked = net.require, net.Blocked

# Aggregate of the 15 tracked producer files at f1aa13b2a52c5c0073c58d66913fec344f88e66e.
PRODUCER = '8c53a19b09ebe5a7d7432aea44389a731f474b8ec7f7717a53e39e4399a9fd67'
MAX = 768 << 20
SEALS = fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW | fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL


def _pinned_modules(checkout, workspace, cwd):
    # The reviewed bootstrap pins the entire checkout BEFORE importing bind.
    # This additional check does not confer trust on arbitrary Python callers.
    require(sys.flags.isolated and sys.dont_write_bytecode and os.getuid() == os.geteuid() != 0
            and Path.cwd() == cwd and workspace == workspace.resolve() and checkout == workspace/'repo'
            and checkout.resolve() == checkout, 'BOOTSTRAP_REQUIRED')
    root = checkout/'.github/scale07-capsule'
    require(root.resolve() == root and sys.path[0] == str(root), 'BOOTSTRAP_REQUIRED')
    files = sorted(root.iterdir())
    require(len(files) == 15, 'PRODUCER_SET')
    h = hashlib.sha256()
    for path in files:
        st = path.lstat()
        require(st.st_uid == os.getuid() and stat.S_ISREG(st.st_mode) and st.st_nlink == 1
                and not st.st_mode & 0o7022 and st.st_size < (1 << 20), 'PRODUCER_FILE')
        h.update(path.name.encode('ascii') + b'\0' + hashlib.sha256(path.read_bytes()).digest())
    require(h.hexdigest() == PRODUCER, 'PRODUCER_CHANGED')
    for name in ('bind', 'buildah_pack', 'verify_archive_v2', 'host', 'produce_editor'):
        mod = sys.modules.get(name)
        require(type(mod) is ModuleType and mod.__file__ == str(root/(name + '.py')), 'PRODUCER_ORIGIN')
    return sys.modules['bind'], sys.modules['verify_archive_v2']


def _digest(d):
    require(type(d) is str and re.fullmatch('sha256:[0-9a-f]{64}', d), 'WRONG_DIGEST')
    return d


def _wire_json(obj):
    return json.dumps(obj, ensure_ascii=True, separators=(',', ':'), sort_keys=True, allow_nan=False)


def _config(c, expected_env):
    require(type(c) is dict and c.get('Entrypoint') == ['/app/runtime-entrypoint.sh']
            and c.get('Cmd') in ([], None) and c.get('User') == '1654' and c.get('WorkingDir') == '/app'
            and c.get('ExposedPorts') == {'8080/tcp': {}} and type(c.get('Env')) is list
            and sorted(c['Env']) == sorted(expected_env), 'WRONG_IMAGE_CONFIG')
    require(all(c.get(k) in (None, [], {}, '', False) for k in (
        'OnBuild', 'Healthcheck', 'Shell', 'Volumes', 'StopSignal', 'ArgsEscaped', 'NetworkDisabled',
        'MacAddress', 'Hostname', 'Domainname', 'Image', 'OpenStdin', 'Tty', 'StdinOnce')),
        'UNEXPECTED_IMAGE_OVERRIDE')
    labels = {} if c.get('Labels') is None else c['Labels']
    require(type(labels) is dict and len(labels) <= 64
            and all(type(k) is type(v) is str and len(k) <= 256 and len(v) <= 4096
                    and k.lower() != 'name' and not k.lower().startswith(('com.docker.', 'tas.'))
                    for k, v in labels.items()), 'RESERVED_LABEL')
    return tuple(c['Env']), tuple(sorted(labels.items()))


class _Identity(NamedTuple):
    iid: str
    archive: str
    transfer: str
    base_iid: str
    base_manifest: str
    commit: str
    source: str
    payload: str
    layers: tuple
    env: tuple
    labels: tuple

    def receipt(self):
        return dict(imageIID=self.iid, archiveSHA256=self.archive, transferManifestDigest=self.transfer,
                    baseIID=self.base_iid, baseManifest=self.base_manifest, commit=self.commit,
                    sourceId=self.source, payloadSHA256=self.payload, diffIDs=list(self.layers))


def _verified_bytes(v, data, out, pin):
    # Only after v.capture_build(...).check has independently validated every
    # layer, archive reference, package and measured build output, not on its own.
    iid = _digest(out['imageIID'])
    ids = {iid, _digest(out['archiveSHA256']), _digest(out['transferManifestDigest']),
           _digest(out['baseIID']), _digest(out['baseManifest'])}
    require(type(data) is bytes and 0 < len(data) <= MAX and v.digest(data) == out['archiveSHA256']
            and len(ids) == 5 and out['baseIID'] == v.BASE_CONFIG and out['baseManifest'] == v.BASE_MANIFEST
            and out['scope'] == 'SAME_PROCESS_CAPSULE_AND_ARCHIVE_BYTES_ONLY'
            and out['runtimeAdmission'] == 'BLOCKED' and type(out['servicesStarted']) is int
            and out['servicesStarted'] == 0 and out['debsVerified'] == 5 and out['appFiles'] == 763
            and out['payloadSHA256'] == net.full_id(pin)
            and all(out[k] == val for k, val in v.RELEASE.items()), 'UNVERIFIED_BUILD')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as t:
        items = v.members(t, 64)
        one, = v.load_json(v.read(t, items['manifest.json'], 65536))
        raw = v.read(t, items[iid[7:] + '.json'], 1 << 20)
        require(v.digest(raw) == iid, 'WRONG_CONFIG_IID')
        cfg = v.load_json(raw)
        layers = v.check_config(cfg)
        require(layers == out['diffIDs'] and one == {
            'Config': iid[7:]+'.json', 'RepoTags': [], 'Layers': [d[7:]+'.tar' for d in layers]}
            and v.load_json(v.read(t, items['repositories'], 65536)) == {}, 'WRONG_ARCHIVE')
        env, labels = _config(cfg['config'], v.BASE_ENV)
    return _Identity(iid, out['archiveSHA256'], out['transferManifestDigest'], v.BASE_CONFIG,
                     v.BASE_MANIFEST, out['commit'], out['sourceId'], pin, tuple(layers), env, labels)


def _fd_pin(fd):
    s = os.fstat(fd)
    require(stat.S_ISREG(s.st_mode) and s.st_nlink == 0 and s.st_uid == os.getuid()
            and 0 < s.st_size <= MAX and not os.get_inheritable(fd)
            and fcntl.fcntl(fd, fcntl.F_GET_SEALS) & SEALS == SEALS, 'UNSEALED_ARCHIVE')
    return s.st_dev, s.st_ino, s.st_size


def _chunks(fd, stamp, digest):
    require(_fd_pin(fd) == stamp, 'ARCHIVE_REPLACED')
    h = hashlib.sha256()
    n = 0
    while n < stamp[2]:
        body = os.pread(fd, min(1 << 20, stamp[2] - n), n)
        require(body, 'ARCHIVE_TRUNCATED')
        n += len(body)
        h.update(body)
        yield body
    require(_fd_pin(fd) == stamp and 'sha256:' + h.hexdigest() == digest, 'ARCHIVE_CHANGED')


@contextlib.contextmanager
def _sealed(data, digest):
    require(type(data) is bytes and 0 < len(data) <= MAX
            and 'sha256:' + hashlib.sha256(data).hexdigest() == digest, 'ARCHIVE_DIGEST')
    fd = os.memfd_create('scale07-runtime', os.MFD_CLOEXEC | os.MFD_ALLOW_SEALING)
    try:
        require(os.write(fd, data) == len(data), 'ARCHIVE_WRITE')
        fcntl.fcntl(fd, fcntl.F_ADD_SEALS, SEALS)
        stamp = _fd_pin(fd)
        for _ in _chunks(fd, stamp, digest):
            pass
        del data
        yield fd, stamp
    finally:
        os.close(fd)


@contextlib.contextmanager
def _fresh_build(checkout, workspace, *, admin=None, worker=None):
    # Same process and fresh measurements only. No published bytes or prior IID.
    require(admin is None or admin is True, 'ADMIN_MODE')
    if worker is not None:
        source = Path(__file__).with_name('scale07-worker-seed.py')
        require(admin is True and type(worker) is ModuleType and worker.__file__ == str(source)
                and source.resolve() == source and hashlib.sha256(source.read_bytes()).hexdigest() ==
                '5034de2691b29382388a6becc0f3adb2767a262ece25dca63aa6b2394053d45a' and callable(worker.fresh_worker),
                'WORKER_SOURCE')
    if admin is True:
        src = Path(__file__).with_name('scale07-admin-source.py')
        raw = src.read_bytes()
        require(hashlib.sha256(raw).hexdigest() == 'f1ef993c2d5a32189b43d3690c9cf31779e429cc3a5383201b6224c31e5093a9', 'ADMIN_SOURCE')
        helper = ModuleType('_scale07_bootstrap_source')
        helper.__file__ = str(src)
        exec(compile(raw, str(src), 'exec'), vars(helper))
    bind, v = _pinned_modules(checkout, workspace, workspace)
    progress = (workspace/'phase').write_text
    with contextlib.ExitStack() as sealed:
        try:
            root, result, catalog = bind.host(checkout, workspace)
            progress('build-bind')
            require(root.parent == workspace and root.resolve() == root and Path.cwd() == root
                    and result['scope'] == 'HOST_PAYLOAD_ONLY' and result['files'] == 768
                    and result['platformTree'] == 'b17ba41b16af19793c388e9ded715426fd999c53'
                    and result['commit'] == v.RELEASE['commit'] and result['sourceId'] == v.RELEASE['sourceId'],
                    'PRODUCER_ROOT')
            pin, verify = bind.bind(root, result, catalog)
            require(type(catalog) is bytes and hashlib.sha256(catalog).hexdigest() == pin, 'PAYLOAD_CHANGED')
            progress('buildah-init')
            job, receipt = bind.produce(root, pin)  # returns only after empty builder inventory
            progress('archive-verification')
            require(job.parent == root and job.resolve() == job, 'PRODUCER_ROOT')
            out = verify(job, receipt, progress=progress)
            progress('archive-recheck')
            bind.guard(root, pin)
            progress('archive-bytes')
            path = job/'runtime.tar'
            with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as original:
                def identity(st):
                    return st.st_dev, st.st_ino, st.st_size, st.st_ctime_ns, st.st_mtime_ns
                owned = identity(os.fstat(original.fileno()))
                data = v.blob(path, MAX)
                image = _verified_bytes(v, data, out, pin)
                require((image.iid, image.archive, image.transfer) ==
                        (receipt['imageIID'], receipt['archiveDigest'], receipt['manifestDigest']),
                        'RECEIPT_CHANGED')
                progress('archive-seal')
                fd, stamp = sealed.enter_context(_sealed(data, image.archive))
                del data
                _pinned_modules(checkout, workspace, root)
                bind.guard(root, pin)
                progress('archive-unlink')
                require(identity(path.lstat()) == owned == identity(os.fstat(original.fileno()))
                        and owned[2] == stamp[2] and job.resolve() == job, 'ARCHIVE_CHANGED')
                path.unlink()
                require(os.fstat(original.fileno()).st_nlink == 0 and not os.path.lexists(path),
                        'ARCHIVE_REMAINS')
            require(_fd_pin(fd) == stamp, 'ARCHIVE_REPLACED')
            progress('archive-sealed')
            if admin is True:
                progress('admin-seal')
                holder = sealed.enter_context(helper.fresh_admin(root, image, catalog, v, _Identity, _sealed, _fd_pin))
                bind.guard(root, pin)
                require(_fd_pin(fd) == stamp and _fd_pin(holder.fd) == holder.stamp
                        and holder.stamp[:2] != stamp[:2], 'ADMIN_HOLDER')
                progress('admin-bound')
                if worker is not None:
                    progress('worker-seal')
                    seed = sealed.enter_context(worker.fresh_worker(checkout, root))
                    require(_fd_pin(fd) == stamp and _fd_pin(holder.fd) == holder.stamp and
                            _fd_pin(seed.fd) == seed.stamp and
                            len({seed.stamp[:2], holder.stamp[:2], stamp[:2]}) == 3 and
                            seed.digest == worker.DIGEST and Path.cwd() == root,
                            'WORKER_HOLDER')
                    bind.guard(root, pin)
                    progress('worker-bound')
        except Exception as exc:
            # Only static v6 Rejected labels; the outer supervisor also fullmatches
            # its fixed list. Never log child stderr, paths, arbitrary error text.
            if isinstance(exc, v.Rejected): reason = str(exc)
            elif isinstance(exc, KeyError): reason = 'missing-field'
            elif isinstance(exc, (TypeError, AttributeError)): reason = 'type-error'
            elif isinstance(exc, json.JSONDecodeError): reason = 'invalid-metadata'
            elif isinstance(exc, (tarfile.TarError, ValueError)): reason = 'format-error'
            elif isinstance(exc, OSError): reason = 'io-error'
            else: reason = 'unexpected-error'
            (workspace/'archive-error').write_text(reason if len(reason) <= 64 else 'unexpected-error')
            raise
        finally:
            os.chdir(workspace)
        if worker is not None:
            yield image, fd, stamp, holder, seed
        elif admin is True:
            yield image, fd, stamp, holder
        else:
            yield image, fd, stamp


def _json200(conn):
    # No ambiguous framing (including multiple lengths), compression, duplicate
    # keys, error/trailer-as-data, concatenated events or non-finite numbers.
    import http.client
    r = http.client.HTTPResponse(conn)
    r.begin()
    lengths = r.headers.get_all('Content-Length', [])
    transfers = r.headers.get_all('Transfer-Encoding', [])
    cap = 1 << 20
    length_ok = (len(lengths) == 1 and re.fullmatch('[1-9][0-9]{0,6}', lengths[0])
                 and r.length == int(lengths[0]) <= cap)
    require(r.status == 200 and r.version == 11 and r.headers.get_all('Content-Type') == ['application/json']
            and not r.headers.get_all('Content-Encoding') and not r.headers.get_all('Trailer')
            and ((transfers == ['chunked'] and r.chunked and not lengths)
                 or (not transfers and not r.chunked and length_ok)), 'LOAD_HTTP')
    data = r.read(cap + 1)
    require(len(data) <= cap and r.length in (None, 0), 'LOAD_SIZE')

    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), 'LOAD_DUPLICATE')
        return obj

    def reject(_):
        raise Blocked('LOAD_NUMBER')

    return json.loads(data.decode('utf-8'), object_pairs_hook=unique, parse_constant=reject)


def _header(size):
    require(type(size) is int and 0 < size <= MAX, 'INVALID_LENGTH')
    return (b'POST /v1.48/images/load?quiet=1 HTTP/1.1\r\nHost: api.moby.localhost\r\n'
            b'Content-Type: application/x-tar\r\nConnection: close\r\nContent-Length: '
            + str(size).encode('ascii') + b'\r\n\r\n')


def _load_reply(reply, image):
    # v28.0.4 VFS image/tarexport/load.go emits one stream record in quiet,
    # untagged mode. HTTP 200 on its own can mask an error record.
    require(reply == {'stream': 'Loaded image ID: ' + image.iid + '\n'}, 'IMAGE_REPLY_UNPROVEN')


def _event(record, image, start, end):
    actor = dict(ID=image.iid, Attributes=dict(image.labels, name=image.iid))
    require(type(record) is dict and record.get('Type') == 'image' and record.get('scope') == 'local'
            and record.get('Action') == record.get('status') == 'load' and record.get('id') == image.iid
            and not record.get('from') and record.get('Actor') == actor
            and type(record.get('timeNano')) is int and start <= record['timeNano'] <= end
            and record.get('time') == record['timeNano'] // 10**9, 'IMAGE_EVENT_UNPROVEN')


def _untagged(row, image):
    require(type(row) is dict and row.get('Id') == image.iid
            and row.get('RepoTags') == row.get('RepoDigests') == []
            and row.get('Descriptor') is None and not row.get('Manifests')
            and type(row.get('Size')) is int and row['Size'] > 0, 'IMAGE_REFERENCE_CHANGED')


def _inventory(items, image):
    require(type(items) is list and len(items) == 1, 'IMAGE_SET_CHANGED')
    row = items[0]
    _untagged(row, image)
    require(row.get('ParentId') == '' and row.get('Containers') == -1
            and row.get('Labels') in ([None, {}] if not image.labels else [dict(image.labels)]),
            'IMAGE_LIST_CHANGED')
    return row['Size']


def _inspect(row, image):
    _untagged(row, image)
    require(row.get('Parent') == '' and row.get('Os') == 'linux' and row.get('Architecture') == 'amd64'
            and not row.get('Variant') and not row.get('OsVersion')
            and row.get('RootFS') == dict(Type='layers', Layers=list(image.layers))
            and row.get('GraphDriver') == dict(Name='vfs', Data=None)
            and _config(row.get('Config'), image.env) == (image.env, image.labels), 'IMAGE_INSPECT_CHANGED')
    return row['Size']


def _census(e, image):
    # Unchanged LiveEngine.reconcile() requires zero images. This phase owns
    # precisely one image and no volume/network/container, even stopped.
    require(not e._active and len(e._builtin) == 2, 'LEASE_NOT_EMPTY')
    info = e._get('/v1.48/info')
    require(info.get('ID') == e._daemon and info.get('DockerRootDir') == str(e._root/'data')
            and info.get('ServerVersion') == '28.0.4' and info.get('Driver') == 'vfs'
            and 'name=rootless' in info.get('SecurityOptions', [])
            and info.get('Swarm', {}).get('LocalNodeState') == 'inactive'
            and info.get('Swarm', {}).get('ControlAvailable') is False
            and type(info.get('Containers')) is type(info.get('Images')) is int
            and info['Containers'] == 0 and info['Images'] == 1, 'DAEMON_CHANGED')
    for kind in net.TYPES:
        for mode in net.MODES:
            items = net.rows(kind, e._get(net.query(e._scope, kind, mode)))
            net.exact_set(e._scope, kind, items, {})
        items = net.rows(kind, e._get(net.LIST[kind]))
        if kind == 'network':
            require(len(items) == 2 and
                    {(r['Name'], r['Driver'], net.full_id(r['Id'])) for r in items} == e._builtin,
                    'BUILTIN_CHANGED')
        else:
            net.exact_set(e._scope, kind, items, {})
    return _inventory(e._get('/v1.48/images/json?all=1'), image)


class _Ledger:
    """One durable write-ahead journal, not a removable marker or retry flag."""
    record = net.DirectoryChain.record
    _verify_log = net.DirectoryChain._verify_log

    def __init__(self, e):
        self._ledger = b''
        self.root, self.pin = e._root, e._identity
        self.parent = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        self.log = None
        try:
            require(os.fstat(self.parent).st_ino == self.pin[1]
                    and os.fstat(self.parent).st_dev == self.pin[0], 'ROOT_CHANGED')
            self.log = os.open('image.jsonl', os.O_RDWR | os.O_APPEND | os.O_CREAT |
                               os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=self.parent)
            os.fsync(self.parent)
            self.check()
        except BaseException:
            self.close()
            raise

    def check(self):
        st = os.fstat(self.log)
        require(net.identity(self.root) == self.pin and not self.root.lstat().st_mode & 0o077
                and os.path.samestat(st, os.stat('image.jsonl', dir_fd=self.parent, follow_symlinks=False))
                and stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and not st.st_mode & 0o077
                and st.st_uid == os.getuid() and st.st_dev == self.pin[0], 'JOURNAL_CHANGED')
        self._verify_log()

    def close(self):
        if self.log is not None:
            os.close(self.log)
        os.close(self.parent)


_issuer = None


def _require_vfs_supervisor(supervisor):
    # The isolated launcher pins both modules before any project code runs.
    # This is NOT a second authority or a standalone import path. Never import
    # a caller-selected module. Require the exact in-memory function installed
    # by the launcher and keep the original authority over every transition.
    global _issuer
    denied = 'EXCLUSIVE_POPULATED_VFS_DISPOSAL_NOT_ATTESTED'
    module = sys.modules.get('scale07_supervisor')
    source = Path(__file__).with_name('scale07-supervisor.py')
    require(type(module) is ModuleType and module.__name__ == 'scale07_supervisor'
            and source.is_absolute() and vars(module).get('__file__') == str(source), denied)
    check = vars(module).get('check_authority')
    require(type(check) is FunctionType and check.__globals__ is vars(module)
            and check.__name__ == 'check_authority' and check.__code__.co_filename == str(source), denied)
    claim = (module, check, check.__code__, supervisor)
    require(_issuer is None or all(x is y for x, y in zip(_issuer, claim, strict=True)), denied)
    require(check(supervisor) is True and module is sys.modules.get('scale07_supervisor')
            and check is vars(module).get('check_authority') and check.__code__ is claim[2], denied)
    if _issuer is None:
        _issuer = claim


def _exchange(e, supervisor, journal, image, load=None):
    """Only GET of verified full IID or POST of the just sealed archive."""
    _require_vfs_supervisor(supervisor)
    require(type(e) is net.LiveEngine and not e._busy and e._attempted, 'LEASE_INVALID')
    e._busy = True
    try:
        path = e._check()
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
            def deadline():
                remain = e._until - time.monotonic()
                require(remain > 0, 'LEASE_EXPIRED')
                conn.settimeout(min(60., remain))
            deadline()
            conn.connect(str(path))
            pid, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
            require(uid == os.getuid(), 'SOCKET_UNPROVEN')
            e._owner(pid)
            e._check()
            journal.check()
            supervisor.assert_bound(e, journal, image)
            start = time.time_ns()
            if load is None:
                conn.sendall(('GET /v1.48/images/' + _digest(image.iid) + '/json HTTP/1.1\r\n'
                              'Host: api.moby.localhost\r\nConnection: close\r\n\r\n').encode('ascii'))
            else:
                fd, stamp = load
                require(_fd_pin(fd) == stamp, 'ARCHIVE_REPLACED')
                conn.sendall(_header(stamp[2]))
                for chunk in _chunks(fd, stamp, image.archive):
                    deadline()
                    conn.sendall(chunk)
            deadline()
            response = _json200(conn)
            end = time.time_ns()
            e._check()
            e._owner(pid)
            journal.check()
            supervisor.assert_bound(e, journal, image)
            return response, start, end
    finally:
        e._busy = False


def _stage(supervisor, e, image, fd, stamp, journal):
    _require_vfs_supervisor(supervisor)
    require(type(e) is net.LiveEngine and e._daemon and e._builtin and not e._active and not e._busy
            and not e._attempted and e._event_path is None and not e._volume_confirmed, 'NONFRESH_LEASE')
    e._attempted = True
    supervisor.assert_bound(e, journal, image)
    require(e.reconcile() == 6 and e._get('/v1.48/info').get('Driver') == 'vfs', 'PRE_IMAGE_INVENTORY')
    for _ in _chunks(fd, stamp, image.archive):
        pass
    token = os.urandom(32).hex()
    receipt = dict(slot='runtime', project=e._scope, daemon=e._daemon, token=token,
                   bytes=stamp[2], **image.receipt())
    journal.record('INTENT', **receipt)
    journal.check()
    try:
        raw, start, end = _exchange(e, supervisor, journal, image, (fd, stamp))
        _load_reply(raw, image)
        journal.record('LOAD_RESPONSE', start=start, end=end, **receipt)
        journal.check()
        e._event_path = net.event_endpoint(start, time.time_ns())
        _event(e._get(e._event_path), image, start, end)
        a = _exchange(e, supervisor, journal, image)[0]
        size = _inspect(a, image)
        require(_census(e, image) == size, 'SIZE_CHANGED')
        b = _exchange(e, supervisor, journal, image)[0]
        require(_inspect(b, image) == size and _wire_json(a) == _wire_json(b), 'IMAGE_CHANGED')
        journal.record('CONFIRMED', size=size, **receipt)
        journal.check()
        supervisor.assert_bound(e, journal, image)
        e._check()
        return dict(receipt, status='OBSERVED_PRIVATE_IMAGE_ONLY', runtimeAdmission='BLOCKED',
                    postgresImage='MISSING', dbReady='NOT_RUN', servicesStarted=0, cleanup='UNPROVEN')
    except BaseException:
        # Never adopt an object from a scan, retry a POST, or delete by name/IID.
        # The independent supervisor must reconcile/capture on partial failure
        # and contain an ambiguous scope even if this lease has become invalid.
        supervisor.capture_failure(e, journal, image)
        raise


def load_once(checkout, workspace, supervisor):
    """Integration point, NOT a currently authorized execution path."""
    _require_vfs_supervisor(supervisor)
    with _fresh_build(checkout, workspace) as (image, fd, stamp):
        # Must create the daemon after the build so the lease covers the import.
        # The supervisor is also responsible for independent disposal evidence;
        # this stage never reports cleanup PASS or DB readiness from image facts.
        with supervisor.owned_scope(image) as engine:
            require(type(engine) is net.LiveEngine, 'PRIVATE_SCOPE_REQUIRED')
            with contextlib.closing(engine):
                engine._check()
                with contextlib.closing(_Ledger(engine)) as journal:
                    return _stage(supervisor, engine, image, fd, stamp, journal)
