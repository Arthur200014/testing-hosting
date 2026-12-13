"""One sealed private bootstrap source, not a launcher, authority or database tool.

The trusted producer creates this holder during the existing v6 build. Its private
supervisor binds the holder to the admitted image before the one admin slot.
No arbitrary archive, path, host command, argv, credentials or URLs as input.
"""
import contextlib, fcntl, hashlib, io, json, os, re, stat, struct, tarfile
from pathlib import Path, PurePosixPath
from typing import NamedTuple

COMMIT = '1e313d50b17209f2ffce99834417bd0b56c8458b'
SOURCE = 'f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac'
SDK_SHA512 = '04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5'
RUNTIME = '3236d7fab55af879cf7fad69a3719962d09480d5fe8276ab1cb3eb16025733ca'
SHAPE = '39eabd5d9d528fbcb7e775fe7fd85d7e452a17fb5c2d4120b4c1e1e71c960415'
VARIANT = re.compile(r'app/(?:importers/(?:history|homework|students)/)?Platform\.(?:Api|StudentImport|HomeworkImport|HistoryImport)\.(?:pdb|dll)')
PREFIX = ('./host/fxr/10.0.16/', './shared/Microsoft.AspNetCore.App/10.0.16/',
          './shared/Microsoft.NETCore.App/10.0.16/')
LIMIT = 260 << 20
SEALS = fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW | fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL


class AdminHolder(NamedTuple):
    fd: int
    stamp: tuple
    digest: str
    image_iid: str
    payload: str
    archive: str


class Descriptor(NamedTuple):
    argv: tuple
    cwd: str
    home: str
    tmp: str
    dotnet_root: str
    seal: str


def _need(value):
    if not value:
        raise ValueError('ADMIN_INPUT_UNVERIFIED')


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _enc(x):
    return (json.dumps(x, sort_keys=True, ensure_ascii=True, separators=(',', ':'), allow_nan=False)
            + '\n').encode('ascii')


def _runtime(raw):
    # No SDK tools or build scripts are transferred. Select only the official
    # muxer, fxr and both shared frameworks used by this exact app runtime.
    _need(len(raw) == 243163691 and hashlib.sha512(raw).hexdigest() == SDK_SHA512)
    records, content = {}, {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as t:
        for m in t:
            if m.name != './dotnet' and not m.name.startswith(PREFIX):
                continue
            k = m.name[2:]
            _need(m.type == tarfile.REGTYPE and 0 < m.size <= 16 << 20 and k not in records
                  and m.mode in (0o644, 0o755))
            with t.extractfile(m) as f:
                data = f.read()
            _need(len(data) == m.size)
            records[k] = [_sha(data), m.mode, m.size]
            content['runtime/' + k] = data
    _need(len(content) == 335 and _sha(_enc(records)) == RUNTIME)
    return records, content


def _index(meta, image_iid, payload, archive):
    _need(set(meta) == {'sourceId','commit','iid','archive','sdk','catalog'}
          and (meta['sourceId'], meta['commit'], meta['iid'], meta['archive']) ==
          (SOURCE, COMMIT, image_iid, archive) and image_iid != archive
          and all(re.fullmatch('sha256:[0-9a-f]{64}', x) for x in (image_iid, archive)))
    sdk, app = meta['sdk'], meta['catalog']
    _need(len(app) == 768 and _sha(_enc(app)) == payload and len(sdk) == 335 and _sha(_enc(sdk)) == RUNTIME)
    shape = {k: ([None, row[1], None] if VARIANT.fullmatch(k) else row) for k, row in app.items()}
    _need(_sha(_enc(shape)) == SHAPE)
    rows = {'runtime/' + k: v for k, v in sdk.items()}
    rows.update({k:v for k,v in app.items() if k.startswith('app/')})
    rows['app/tas-release.json'] = app['tas-release.json']
    _need(len(rows) == 1098)
    for k, (digest, mode, size) in rows.items():
        _need(re.fullmatch(r'(?:app|runtime)/[A-Za-z0-9_./-]+', k)
              and all(p not in ('', '.', '..') for p in k.split('/'))
              and re.fullmatch('[0-9a-f]{64}', digest) and mode in (0o755, 0o644, 0o444)
              and type(size) is int and 0 < size <= 64 << 20)
    return sorted(rows.items())


def _bundle(capsule, raw_sdk, catalog, image, v):
    _need(image.commit == COMMIT and image.source == SOURCE and _sha(catalog) == image.payload)
    sdk, data = _runtime(raw_sdk)
    meta = dict(commit=COMMIT, sourceId=SOURCE, iid=image.iid, archive=image.archive,
                catalog=v.load_json(catalog), sdk=sdk)
    header = _enc(meta)
    _need(0 < len(header) <= 256 << 10)
    out = io.BytesIO()
    out.write(struct.pack('!I', len(header)))
    out.write(header)
    for path, (digest, mode, size) in _index(meta, image.iid, image.payload, image.archive):
        if path.startswith('runtime/'):
            part = data.pop(path)
        else:
            p = capsule/('tas-release.json' if path == 'app/tas-release.json' else path)
            _need(p.resolve() == p and stat.S_IMODE(p.lstat().st_mode) == mode)
            part = v.blob(p, size)
        _need(len(part) == size and _sha(part) == digest)
        out.write(part)
    _need(not data and out.tell() <= LIMIT)
    return out.getvalue()


@contextlib.contextmanager
def fresh_admin(root, image, catalog, v, identity_type, sealed, fd_pin):
    # Only from the attested _fresh_build closure, not an external API.
    _need(Path.cwd() == root == root.resolve() and type(image) is identity_type)
    raw = v.blob(root/'dotnet.tar.gz', 243163691)
    data = _bundle(root/'capsule', raw, catalog, image, v)
    del raw
    digest = 'sha256:' + _sha(data)
    with sealed(data, digest) as (fd, stamp):
        del data
        holder = AdminHolder(fd, stamp, digest, image.iid, image.payload, image.archive)
        _need(fd_pin(fd) == stamp)
        yield holder


def _pin(holder, owner):
    s = os.fstat(holder.fd)
    _need(not os.get_inheritable(holder.fd) and stat.S_ISREG(s.st_mode) and s.st_nlink == 0
          and (s.st_dev, s.st_ino, s.st_size) == holder.stamp and 4 < s.st_size <= LIMIT
          and s.st_uid == owner and fcntl.fcntl(holder.fd, fcntl.F_GET_SEALS) & SEALS == SEALS)


def _validated(holder, owner):
    _pin(holder, owner)
    def part(n, offset):
        data = os.pread(holder.fd, n, offset)
        _need(len(data) == n)
        return data
    prefix = part(4, 0)
    n, = struct.unpack('!I', prefix)
    _need(0 < n <= 256 << 10)
    raw = part(n, 4)
    meta = json.loads(raw)
    _need(_enc(meta) == raw)
    h = hashlib.sha256(prefix + raw)
    offset = 4 + n
    files = []
    for path, (digest, mode, size) in _index(meta, holder.image_iid, holder.payload, holder.archive):
        b = part(size, offset)
        _need(_sha(b) == digest)
        h.update(b)
        files.append((path, mode, offset, size, digest))
        offset += size
    _need(offset == holder.stamp[2] and 'sha256:' + h.hexdigest() == holder.digest)
    _pin(holder, owner)
    return files


def _private(path):
    s = path.lstat()
    _need(path == path.resolve() and stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid()
          and s.st_gid == os.getgid() and stat.S_IMODE(s.st_mode) == 0o700)


def _populate(holder, directory, files):
    _private(directory)
    _need(not any(directory.iterdir()))
    for rel in ('home', 'tmp'):
        (directory/rel).mkdir(0o700)
    for path, mode, pos, size, digest in files:
        p = directory
        for component in PurePosixPath(path).parts[:-1]:
            p = p/component
            p.mkdir(0o700, exist_ok=True)
            _private(p)
        dest = directory/path
        part = os.pread(holder.fd, size, pos)
        _need(len(part) == size and _sha(part) == digest)
        # New files only, private and read-only; existing image owner/mode is unchanged.
        perm = 0o500 if mode == 0o755 else 0o400
        fd = os.open(dest, os.O_CREAT | os.O_EXCL | os.O_RDWR | os.O_NOFOLLOW, perm)
        with os.fdopen(fd, 'w+b', buffering=0) as f:
            _need(f.write(part) == size and _sha(os.pread(fd, size, 0)) == digest)
            s = os.fstat(fd)
            _need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode) == perm and s.st_nlink == 1
                  and s.st_uid == os.getuid() and s.st_gid == os.getgid() and s.st_size == size
                  and os.path.samestat(s, dest.lstat()))
    return Descriptor((str(directory/'runtime/dotnet'), str(directory/'app/Platform.Api.dll'),
                       '--bootstrap-teacher'), str(directory/'app'), str(directory/'home'),
                      str(directory/'tmp'), str(directory/'runtime'), holder.digest)


def materialize(holder, directory):
    """Only in the supervisor's already isolated admin role, on its own empty 0700 directory.

    Caller enforces private peer/image/namespace, DB migration complete, seeded
    fixture, API not started, one slot only. Close the holder before executing
    with no extra FDs. Reap the slot and dispose its own tree on every exit.
    This module never spawns, sets user IDs, writes credentials or authorizes a launch.
    """
    _need(os.getuid() == os.geteuid() == os.getgid() == os.getegid() == 1649)
    for name in ('uid_map', 'gid_map'):
        rows = [tuple(map(int, row.split())) for row in Path('/proc/self', name).read_text().splitlines()]
        _need(rows[0][0] == 0 and rows[0][1] > 0 and rows[0][2] == 1
              and any(first > 0 and outer > 0 and first <= 1649 < first + count
                      for first, outer, count in rows))
    files = _validated(holder, 0)
    descriptor = _populate(holder, directory, files)
    _pin(holder, 0)
    return descriptor
