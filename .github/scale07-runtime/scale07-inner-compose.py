"""Inner-only, single normalized Compose configuration. No service launch, up or pull.

The enclosing monitor must hold the original supervisor, child and anonymous
relay identity continuously. The child runs as the ordinary worker role with
no authority to traverse the daemon's private 0700 directory. No binary, URL,
host path, environment, argument, SQL or endpoint comes in over the relay.
"""
import hashlib
import os
from pathlib import Path
import re
import selectors
import select
import signal
import stat
import subprocess
import time
from types import ModuleType


def _need(ok):
    if not ok:
        raise RuntimeError('INNER_COMPOSE_UNPROVEN')


def _engine():
    src = Path(__file__).with_name('scale07-paired-engine.py')
    raw = src.read_bytes()
    _need(hashlib.sha256(raw).hexdigest() == '8312d9d60a4a4fbbabae1ac1fc97706d4905487adf9dada3bdf678276d89cdc2')
    m = ModuleType('_scale07_paired_config')
    m.__file__ = str(src)
    exec(compile(raw, str(src), 'exec'), vars(m))
    return m


def _inner():
    _need(os.getpid() > 1 and os.getppid() == 1 and os.getresuid() == os.getresgid() == (0, 0, 0))
    for k in ('uid_map', 'gid_map'):
        rows = [tuple(map(int, s.split())) for s in Path('/proc/self', k).read_text().splitlines()]
        _need(rows[0][0] == 0 and rows[0][1] > 0 and rows[0][2] == 1
              and any(first > 0 and ext > 0 and first <= 1650 < first+n for first, ext, n in rows))
    return os.getpid()


def _pin(path, kind, owner, mode):
    s = path.lstat()
    _need(path.resolve() == path and stat.S_IFMT(s.st_mode) == kind and s.st_uid == s.st_gid == owner
          and (mode is None or stat.S_IMODE(s.st_mode) == mode))
    return s.st_dev, s.st_ino, s.st_uid, s.st_gid, s.st_mode


def _layout(source, sock):
    _need(type(source) is type(sock) is type(Path('/')) and
          re.fullmatch(r'/tmp/scale07-[a-f0-9]{24}/source', str(source)) and
          re.fullmatch(r'/home/runner/work/testing-hosting/testing-hosting/scale07-[a-z0-9_]{8}/engine\.sock',
                       str(sock)) and not any(os.path.lexists(source / n) for n in ('.env', '.docker')))
    return (_pin(source.parent, stat.S_IFDIR, 0, 0o711), _pin(source, stat.S_IFDIR, 1650, 0o700),
            _pin(sock.parent, stat.S_IFDIR, 0, 0o700), _pin(sock, stat.S_IFSOCK, 0, None))


def _binary(spec):
    path = Path('/usr/libexec/docker/cli-plugins/docker-compose')
    _need(spec['binary'] == str(path) and path.resolve() == path)
    s = path.lstat()
    # Host-root files are not owned by UID 0 inside this private mapping.
    # Parent also verifies host uid/mode and the exact binary independently.
    _need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode) == 0o755
          and s.st_uid not in (0, 1650) and s.st_gid not in (0, 1650)
          and not os.access(path, os.W_OK) and 0 < s.st_size < 128 << 20)
    h = hashlib.sha256()
    with path.open('rb') as f:
        _need(os.path.samestat(s, os.fstat(f.fileno())))
        for part in iter(lambda: f.read(1 << 20), b''):
            h.update(part)
        _need(s.st_ctime_ns == os.fstat(f.fileno()).st_ctime_ns)
    _need(h.hexdigest() == spec['sha256'] == '486b3ffc0f806ca2efbc430cef89955386011662f0c76bad17c103d059cfa9cf')
    return s.st_dev, s.st_ino, s.st_ctime_ns


def _transfer(child, raw, left):
    # No inherited extra descriptors, stderr capture, files or unbounded
    # communicate(). One original input, one bounded stdout through EOF.
    pending = memoryview(raw)
    output = bytearray()
    with selectors.DefaultSelector() as selector:
        for fd, mode in ((child.stdin, selectors.EVENT_WRITE), (child.stdout, selectors.EVENT_READ)):
            os.set_blocking(fd.fileno(), False)
            selector.register(fd, mode)
        while selector.get_map():
            for key, _ in selector.select(left()):
                left()
                fd = key.fileobj
                try:
                    if fd is child.stdin:
                        sent = os.write(fd.fileno(), pending[:4096])
                        _need(sent > 0)
                        pending = pending[sent:]
                        if pending:
                            continue
                    else:
                        part = os.read(fd.fileno(), 8192)
                        if part:
                            output.extend(part)
                            _need(len(output) <= 65536)
                            continue
                except BlockingIOError:
                    continue
                selector.unregister(fd)
                fd.close()
    _need(not pending and 0 < len(output) <= 65536 and child.wait(timeout=left()) == 0)
    return bytes(output)


def prepare(source, sock, until, assert_bound):
    """Called only by the separately approved private monitor. Its attestations
    and complete owner cleanup, including partial exec, remain indispensable.
    Does not grant admission, initialize the daemon or open its socket."""
    owner = _inner()
    _need(assert_bound() is True)
    engine = _engine()
    spent = False

    def resolve(project, raw):
        nonlocal spent
        _need(not spent)
        spent = True
        start = time.monotonic()
        stop = min(start + 15, until())
        base = _layout(source, sock)

        def left():
            remaining = min(stop, until()) - time.monotonic()
            _need(0 < remaining <= 15)
            return remaining

        def check():
            left()
            _need(owner == _inner() and assert_bound() is True and base == _layout(source, sock))
            left()

        check()
        spec = engine.compose_input(project, raw, source, sock)
        ident = _binary(spec)
        check()
        # The path in DOCKER_HOST is a fixed, inaccessible private socket, not
        # a default fallback. Only local config may complete without an Engine.
        child = subprocess.Popen([spec['binary'], *spec['args']], cwd=source, env=spec['environment'],
                                 user=1650, group=1650, extra_groups=[], umask=0o077,
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True)
        fd = None
        try:
            fd = os.pidfd_open(child.pid)
            output = _transfer(child, spec['stdin'], left)
            poll = select.poll()
            poll.register(fd, select.POLLIN)
            _need(any(e & select.POLLIN for _, e in poll.poll(0)))
        finally:
            child.stdin.close()
            child.stdout.close()
            if fd is not None:
                try:
                    if child.poll() is None:
                        # Only this directly created process, never by PID
                        # search. The independent job owner handles any loss.
                        signal.pidfd_send_signal(fd, signal.SIGTERM)
                        child.wait(timeout=min(1., left()))
                finally:
                    os.close(fd)
        _need(_binary(spec) == ident)
        parsed = engine._decode(output)
        _need(type(parsed) is dict and parsed.get('name') == project)
        check()
        # Full verifyResolved and topology checks remain mandatory in the
        # original Node worker before a caller can leave preflight.
        return output

    return resolve
