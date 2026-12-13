"""SCALE-07 pre-DB volume plus project-network scope; no CLI, workflow or DB start.

Derived from 49129453426, supervisor 49127938093; reviewed empty-volume source
SHA-256 c251fe138b8e9b86c3b916feb26c9072bd28b23dc8641816262a257de4981cc7.
Only a future reviewed, dedicated hosted job may invoke this function. Do not
substitute these observations for image, sole-writer or application admission.
"""
import ipaddress
import hashlib
import http.client
import json
import os
import pwd
import re
import inspect
from pathlib import Path
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import time
import tomllib

PATH = '/usr/bin:/bin:/usr/sbin:/sbin'


class Blocked(RuntimeError):
    pass


def require(ok, code):
    if not ok:
        raise Blocked(code)


def identity(path):
    s = os.lstat(path)
    return (s.st_dev, s.st_ino, s.st_uid, stat.S_IFMT(s.st_mode))


def proc(pid):
    base = Path('/proc') / str(pid)
    fields = (base / 'stat').read_text().rsplit(')', 1)[1].split()
    status = (base / 'status').read_text().splitlines()
    nspid = next(x for x in status if x.startswith('NSpid:')).split()[1:]
    return (int(fields[1]), int(fields[19]), tuple(map(int, nspid)),
            tuple(os.readlink(base / 'ns' / k) for k in ('pid', 'user', 'mnt', 'net')))


def descendant(pid, parent):
    seen = set()
    while pid > 1 and pid not in seen:
        if pid == parent:
            return True
        seen.add(pid)
        pid = proc(pid)[0]
    return False


def handle(pid):
    before = proc(pid)
    fd = os.pidfd_open(pid)
    try:
        require(proc(pid) == before, 'PROCESS_CHANGED')
        return fd, before
    except BaseException:
        os.close(fd)
        raise


def signal_owned(fd, sig):
    try:
        signal.pidfd_send_signal(fd, sig)
        return True
    except ProcessLookupError:
        return False


def dead(fd):
    import select
    p = select.poll()
    p.register(fd, select.POLLIN)
    return bool(p.poll(0))


def request(path, peer, endpoint):
    """Fixed local socket, kernel peer PID, bounded GET only; never use Docker CLI."""
    require(endpoint in ('/version', '/v1.48/info', '/v1.48/containers/json?all=1',
                         '/v1.48/volumes', '/v1.48/networks', '/v1.48/images/json?all=1'), 'ENDPOINT_INVALID')
    before = identity(path)
    require(before[2] == os.getuid() and before[3] == stat.S_IFSOCK, 'SOCKET_UNPROVEN')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(3)
        s.connect(str(path))
        pid, uid, _ = struct.unpack('3i', s.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        require(uid == os.getuid() and identity(path) == before, 'SOCKET_UNPROVEN')
        peer(pid)
        s.sendall(('GET ' + endpoint + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n').encode('ascii'))
        response = http.client.HTTPResponse(s)
        response.begin()
        require(response.status == 200, 'API_UNPROVEN')
        body = response.read(1024 * 1024 + 1)
        require(len(body) <= 1024 * 1024, 'API_UNPROVEN')
        return json.loads(body)


def dispose(root, receipt, parent):
    """Only a freshly created private directory, after all owned processes exited."""
    require(root.parent == parent and root.name.startswith('scale07-')
            and identity(root) == receipt and receipt[2] == os.getuid()
            and receipt[3] == stat.S_IFDIR and not (root.stat().st_mode & 0o077), 'STATE_OWNERSHIP_UNPROVEN')
    # Reject mount points anywhere in this tree; do not traverse or unmount them.
    for line in Path('/proc/self/mountinfo').read_text().splitlines():
        mount = line.split()[4]
        require(mount != str(root) and not mount.startswith(str(root) + '/'), 'STATE_MOUNT_UNPROVEN')
    require(shutil.rmtree.avoids_symlink_attacks, 'STATE_DISPOSAL_UNPROVEN')
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        s = os.fstat(fd)
        require((s.st_dev, s.st_ino, s.st_uid, stat.S_IFMT(s.st_mode)) == receipt,
                'STATE_OWNERSHIP_UNPROVEN')
        # Anchor recursive deletion to the original open directory, not its name.
        for name in os.listdir(fd):
            if stat.S_ISDIR(os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode):
                shutil.rmtree(name, dir_fd=fd)
            else:
                os.unlink(name, dir_fd=fd)
        require(identity(root) == receipt, 'STATE_OWNERSHIP_UNPROVEN')
        os.rmdir(root)  # Only an empty directory; never recursive by this pathname.
    finally:
        os.close(fd)
    require(not os.path.lexists(root), 'STATE_DISPOSAL_UNPROVEN')


def tool(name):
    p = shutil.which(name, path=PATH)
    require(p is not None, {'dockerd-rootless.sh': 'ROOTLESS_SCRIPT_MISSING', 'dockerd': 'DOCKERD_MISSING',
                            'containerd': 'CONTAINERD_MISSING', 'newuidmap': 'UIDMAP_MISSING',
                            'newgidmap': 'GIDMAP_MISSING', 'rootlesskit': 'ROOTLESSKIT_MISSING',
                            'docker-rootlesskit': 'ROOTLESSKIT_MISSING'}[name])
    p = str(Path(p).resolve())
    s = os.stat(p)
    require(s.st_uid == 0 and not (s.st_mode & 0o022) and stat.S_ISREG(s.st_mode), 'TOOL_PROVENANCE_UNPROVEN')
    return p


def namespace_init(root, parent):
    raw = (root / 'kit' / 'child_pid').read_text().strip()
    require(raw.isdecimal(), 'NAMESPACE_UNPROVEN')
    pid = int(raw)
    fd, fact = handle(pid)
    try:
        require(fact[2][-1] == 1 and descendant(pid, parent)
                and all(a != b for a, b in zip(fact[3], proc(os.getpid())[3])), 'NAMESPACE_UNPROVEN')
        return pid, fd, fact
    except BaseException:
        os.close(fd)
        raise



# Separate, explicitly authorized workspace-only preparation mode. No apt install,
# maintainer scripts, sudo, host policy changes, system Docker connection or
# arbitrary executable overrides. The ordinary preinstalled mode is unchanged.
DOCKER_REPO = 'https://download.docker.com/linux/ubuntu/'
DOCKER_KEY = '9DC858229FC7DD38854AE2D88D81803C0EBFCD88'
DEB_VERSION = '5:28.0.4-1~ubuntu.22.04~jammy'
DEB_FILE = 'dists/jammy/pool/stable/amd64/docker-ce-rootless-extras_28.0.4-1~ubuntu.22.04~jammy_amd64.deb'


def trusted_system(name, reason):
    p = shutil.which(name, path=PATH)
    require(p is not None, reason)
    p = Path(p).resolve()
    st = p.stat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022,
            'TOOL_PROVENANCE_UNPROVEN')
    return str(p)


def prepared_prerequisites(report):
    """Check all base facts before creating state or obtaining artifacts."""
    require(sys.platform == 'linux' and os.getuid() != 0 and os.getuid() == os.geteuid()
            and hasattr(os, 'pidfd_open') and hasattr(signal, 'pidfd_send_signal'), 'UNPRIVILEGED_LINUX_REQUIRED')
    require(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
            and os.environ.get('RUNNER_OS') == 'Linux' and os.environ.get('GITHUB_RUN_ATTEMPT') == '1',
            'RUNNER_UNPROVEN')
    report['runner'] = 'PASS'
    os_release = dict(x.split('=', 1) for x in Path('/etc/os-release').read_text().splitlines() if '=' in x)
    require(os_release.get('ID', '').strip('"') == 'ubuntu'
            and os_release.get('VERSION_ID', '').strip('"') == '22.04'
            and os.uname().machine == 'x86_64', 'RUNNER_IMAGE_MISMATCH')
    # actions/runner-images: bb3c8f2e703edf671b56e946e15d06db26ac0bb2 and 01e415695700af821550d48cff9245c4fabfea93.
    require(os.environ.get('ImageVersion') in ('20261129.378.1', '20261207.385.1')
            and os.environ.get('RUNNER_ARCH') == 'X64'
            and os_release.get('VERSION', '').strip('"').split()[:1] == ['22.04.5']
            and os_release.get('VERSION_CODENAME', '').strip('"') == 'jammy'
            and os.environ.get('GITHUB_REPOSITORY_ID') == '1307680370'
            and os.environ.get('GITHUB_SHA') == os.environ.get('GITHUB_WORKFLOW_SHA')
            and re.fullmatch('[a-f0-9]{40}', os.environ.get('GITHUB_SHA', '')), 'RUNNER_IMAGE_MISMATCH')
    report['image'] = 'PASS'
    require(sys.version_info[:3] == (3,12,16) and 'dir_fd' in inspect.signature(shutil.rmtree).parameters
            and shutil.rmtree.avoids_symlink_attacks, 'INTERPRETER_UNPROVEN')
    user = pwd.getpwuid(os.getuid()).pw_name
    # Inspect independently, so a missing helper does not conceal mapping status.
    reasons = []
    for name, field, reason in [('newuidmap', 'uidHelper', 'UIDMAP_MISSING'),
                                ('newgidmap', 'gidHelper', 'GIDMAP_MISSING')]:
        try:
            path = trusted_system(name, reason)
            st = os.stat(path)
            # Standard Ubuntu uidmap binaries are setuid root; do not install,
            # chmod, setcap or attempt another mapping mechanism.
            require(st.st_mode & stat.S_ISUID, 'MAPPING_HELPER_AUTHORITY_UNPROVEN')
            report[field] = 'PASS'
        except Blocked as e:
            report[field] = str(e)
            reasons.append(str(e))
        except OSError:
            report[field] = 'TOOL_PROVENANCE_UNPROVEN'
            reasons.append(report[field])
    for name, field, reason, own in [('subuid', 'uidRange', 'SUBUID_RANGE_UNPROVEN', os.getuid()),
                                     ('subgid', 'gidRange', 'SUBGID_RANGE_UNPROVEN', os.getgid())]:
        try:
            p = Path('/etc') / name
            st = p.stat()
            require(st.st_uid == 0 and stat.S_ISREG(st.st_mode) and not st.st_mode & 0o022, reason)
            rows = [line.split(':') for line in p.read_text().splitlines()]
            require(any(len(e) == 3 and e[0] in (user, str(os.getuid())) and
                        e[1].isdecimal() and e[2].isdecimal() and int(e[1]) > 0 and
                        int(e[2]) >= 65536 and not int(e[1]) <= own < int(e[1]) + int(e[2])
                        for e in rows), reason)
            report[field] = 'PASS'
        except (Blocked, OSError):
            report[field] = reason
            reasons.append(reason)
    # NoNewPrivs prevents the standard existing mapping helpers from functioning.
    try:
        require(any(x.split() == ['NoNewPrivs:', '0'] for x in Path('/proc/self/status').read_text().splitlines()),
                'MAPPING_HELPER_AUTHORITY_UNPROVEN')
        report['helperPolicy'] = 'PASS'
    except (Blocked, OSError):
        report['helperPolicy'] = 'MAPPING_HELPER_AUTHORITY_UNPROVEN'
        reasons.append(report['helperPolicy'])
    # Ordinary user namespace capability check only; no sysctl/AppArmor changes.
    try:
        unshare = trusted_system('unshare', 'USER_NAMESPACE_PROBE_MISSING')
        q = subprocess.run([unshare, '--user', '--map-root-user', '--', '/usr/bin/true'],
                           env={'PATH': PATH, 'LANG': 'C'}, stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
        require(q.returncode == 0, 'USER_NAMESPACE_DENIED')
        report['userNamespace'] = 'PASS'
    except Blocked as e:
        report['userNamespace'] = str(e)
        reasons.append(str(e))
    except (OSError, subprocess.TimeoutExpired):
        report['userNamespace'] = 'USER_NAMESPACE_UNPROVEN'
        reasons.append(report['userNamespace'])
    if reasons:
        raise Blocked(reasons[0])
    for command in ('ip', 'nsenter', 'stat', 'id', 'realpath', 'mount', 'sh', 'rm', 'mkdir', 'true'):
        trusted_system(command, 'SYSTEM_TOOL_UNPROVEN')
    dpkg = trusted_system('dpkg-query', 'PACKAGE_TOOL_MISSING')
    package = subprocess.run([dpkg, '-W', '-f=${db:Status-Status} ${Version} ${Architecture}', 'docker-ce'],
                             env={'PATH':PATH,'LANG':'C'}, capture_output=True, timeout=5)
    require(package.returncode == 0 and package.stdout == b'installed 5:28.0.4-1~ubuntu.22.04~jammy amd64',
            'ENGINE_VERSION_MISMATCH')
    plugin = Path('/usr/libexec/docker/cli-plugins/docker-compose')
    st = plugin.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022 and st.st_size == 75108694
            and os.access(plugin, os.X_OK) and hashlib.sha256(plugin.read_bytes()).hexdigest() ==
            '486b3ffc0f806ca2efbc430cef89955386011662f0c76bad17c103d059cfa9cf', 'COMPOSE_UNPROVEN')
    report['compose'] = 'PASS'
    dockerd = tool('dockerd')
    tool('containerd')
    version = subprocess.run([dockerd, '--version'], env={'PATH': PATH, 'LANG': 'C'},
                             capture_output=True, timeout=5, check=True).stdout.decode()
    require(version.startswith('Docker version 28.0.4,'), 'ENGINE_VERSION_MISMATCH')
    report['engine'] = 'PASS'
    return dockerd


def prepare_official_extras(root, report):
    import gzip
    import io
    import tarfile
    import urllib.request
    from email.utils import parsedate_to_datetime
    from datetime import datetime, timezone

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    def download(relative, limit):
        try:
            with opener.open(DOCKER_REPO + relative, timeout=25) as res:
                require(res.status == 200 and res.geturl() == DOCKER_REPO + relative, 'OFFICIAL_DOWNLOAD_UNPROVEN')
                raw = res.read(limit + 1)
            require(0 < len(raw) <= limit, 'OFFICIAL_DOWNLOAD_UNPROVEN')
            return raw
        except Blocked:
            raise
        except Exception:
            raise Blocked('OFFICIAL_DOWNLOAD_UNPROVEN') from None

    home = root / 'gpg'
    home.mkdir(mode=0o700)
    env = {'PATH': PATH, 'LANG': 'C', 'HOME': str(root / 'home'), 'GNUPGHOME': str(home)}
    gpg = trusted_system('gpg', 'SIGNATURE_TOOL_MISSING')
    dpkg = trusted_system('dpkg-deb', 'PACKAGE_TOOL_MISSING')
    def cmd(args, reason, limit=1024*1024):
        try:
            q = subprocess.run(args, cwd=root, env=env, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=12)
            require(q.returncode == 0 and len(q.stdout) <= limit, reason)
            return q.stdout
        except Blocked:
            raise
        except Exception:
            raise Blocked(reason) from None

    gp = [gpg, '--no-options', '--homedir', str(home), '--batch', '--no-tty', '--no-autostart', '--no-auto-key-retrieve', '--no-auto-key-import']
    key = root / 'docker.asc'
    key.write_bytes(download('gpg', 64*1024))
    # A private keyring of public verification material; no import, GPG agent or keyserver.
    ring = root / 'docker.gpg'
    cmd(gp + ['--dearmor', '--output', str(ring), str(key)], 'SIGNING_KEY_UNPROVEN')
    gp += ['--no-default-keyring', '--keyring', str(ring)]
    records = cmd(gp + ['--with-colons', '--fingerprint', '--list-keys'], 'SIGNING_KEY_UNPROVEN').decode().splitlines()
    primary = []
    pending = False
    for line in records:
        f = line.split(':')
        if f[0] == 'pub':
            pending = True
        elif f[0] == 'fpr' and pending:
            primary.append(f[9])
            pending = False
    require(primary == [DOCKER_KEY], 'SIGNING_KEY_UNPROVEN')
    report['key'] = 'PASS'
    signed = root / 'InRelease'
    signed.write_bytes(download('dists/jammy/InRelease', 1024*1024))
    plain = root / 'Release'
    sig = cmd(gp + ['--status-fd', '1', '--output', str(plain), '--decrypt', str(signed)],
              'REPOSITORY_SIGNATURE_UNPROVEN').decode().splitlines()
    valid = [x.split() for x in sig if x.startswith('[GNUPG:] VALIDSIG ')]
    require(len(valid) == 1 and (valid[0][2] == DOCKER_KEY or valid[0][-1] == DOCKER_KEY)
            and not any(x.split()[1] in ('BADSIG','ERRSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','KEYEXPIRED','SIGEXPIRED')
                        for x in sig if x.startswith('[GNUPG:] ')), 'REPOSITORY_SIGNATURE_UNPROVEN')
    release = plain.read_text()
    # Signed Jammy InRelease uses Suite (not Codename). Reject contradictory duplicate metadata.
    fields = release.splitlines()
    def values(k):
        return [s[len(k)+2:] for s in fields if s.startswith(k + ': ')]
    require(values('Origin') == ['Docker'] and values('Label') == ['Docker CE'] and values('Suite') == ['jammy']
            and values('Codename') in ([], ['jammy']) and len(values('Date')) == 1
            and 'amd64' in values('Architectures')[0].split() and 'stable' in values('Components')[0].split(),
            'REPOSITORY_SUITE_UNPROVEN')
    age = (datetime.now(timezone.utc)-parsedate_to_datetime(values('Date')[0])).total_seconds()
    require(-600 <= age <= 31*86400, 'REPOSITORY_SIGNATURE_UNPROVEN')
    for line in release.splitlines():
        if line.startswith('Valid-Until: '):
            require(parsedate_to_datetime(line.split(': ', 1)[1]) >= datetime.now(timezone.utc), 'REPOSITORY_SIGNATURE_UNPROVEN')
    report['release'] = 'PASS'
    target = 'stable/binary-amd64/Packages.gz'
    section = False
    hashes = []
    for line in release.splitlines():
        if line == 'SHA256:':
            section = True
            continue
        if section and not line.startswith(' '):
            break
        if section:
            f = line.split()
            if len(f) == 3 and f[2] == target:
                hashes.append(f)
    require(len(hashes) == 1, 'INDEX_INTEGRITY_UNPROVEN')
    digest, size, _ = hashes[0]
    index = download('dists/jammy/' + target, 8*1024*1024)
    require(len(index) == int(size) and hashlib.sha256(index).hexdigest() == digest, 'INDEX_INTEGRITY_UNPROVEN')
    with gzip.GzipFile(fileobj=io.BytesIO(index)) as gz:
        raw = gz.read(32*1024*1024 + 1)
    require(len(raw) <= 32*1024*1024, 'INDEX_INTEGRITY_UNPROVEN')
    report['index'] = 'PASS'
    matches = []
    for paragraph in raw.decode().split('\n\n'):
        f = dict(line.split(': ', 1) for line in paragraph.splitlines() if line and not line[0].isspace() and ': ' in line)
        if f.get('Package') == 'docker-ce-rootless-extras' and f.get('Version') == DEB_VERSION and f.get('Architecture') == 'amd64':
            matches.append(f)
    require(len(matches) == 1 and matches[0].get('Filename') == DEB_FILE, 'PINNED_PACKAGE_UNPROVEN')
    m = matches[0]
    require(m.get('Size') == '6091998' and m.get('SHA256') ==
            '58851cc39274c8528b898c80789a93b230343e87994d4acfe02feee42d4b2252', 'PINNED_PACKAGE_UNPROVEN')
    data = download(DEB_FILE, 16*1024*1024)
    require(len(data) == int(m['Size']) and hashlib.sha256(data).hexdigest() == m['SHA256'], 'PACKAGE_INTEGRITY_UNPROVEN')
    deb = root / 'extras.deb'
    deb.write_bytes(data)
    report['package'] = 'PASS'
    # Extract only the required executable files from the verified archive.
    # No package installation, maintainer scripts, symlinks or archive path traversal.
    archive = cmd([dpkg, '--fsys-tarfile', str(deb)], 'PACKAGE_CONTENT_UNPROVEN', 64*1024*1024)
    dest = root / 'bin'
    dest.mkdir(mode=0o700)
    selected = {}
    allowed = {'dockerd-rootless.sh': '5a4fcf228be8e5d2fd6c0676c858372a2afb95144675d02f215301272c344f65',
               'rootlesskit': 'f967cf8587454a60f0a6fcfbf48b935dbfcf31baefc0ab60c41792d54d92a91e'}
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar:
        for member in tar:
            name = member.name.removeprefix('./')
            if name not in {'usr/bin/' + x for x in allowed}:
                continue
            base = name.split('/')[-1]
            require(base not in selected and member.isfile() and member.mode & 0o111 and not member.mode & 0o6000
                    and 0 < member.size <= 32*1024*1024, 'PACKAGE_CONTENT_UNPROVEN')
            with tar.extractfile(member) as f:
                contents = f.read(member.size + 1)
            require(len(contents) == member.size, 'PACKAGE_CONTENT_UNPROVEN')
            path = dest / base
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o500)
            with os.fdopen(fd, 'wb') as f:
                f.write(contents)
            selected[base] = hashlib.sha256(contents).hexdigest()
    require(selected == allowed and shutil.which('docker-rootlesskit', path=PATH) is None,
            'PACKAGE_CONTENT_UNPROVEN')
    # Recheck the exact selected bytes and owner before use; unlike system tools,
    # these are trusted by the signed archive chain, not by a user-writable PATH.
    for name, digest in selected.items():
        path = dest / name
        st = path.lstat()
        require(st.st_uid == os.getuid() and stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode) == 0o500
                and hashlib.sha256(path.read_bytes()).hexdigest() == digest, 'PACKAGE_CONTENT_UNPROVEN')
    report['extraction'] = 'PASS'
    return str(dest / 'dockerd-rootless.sh'), str(dest) + ':' + PATH


def mapped(pid, kind, owner):
    # Read mappings from our original host namespace, never infer them from helper presence.
    spans = []
    user = pwd.getpwuid(os.getuid()).pw_name
    for line in Path('/etc/sub' + kind).read_text().splitlines():
        row = line.split(':')
        if len(row) == 3 and row[0] in (user, str(os.getuid())) and row[1].isdecimal() and row[2].isdecimal():
            spans.append((int(row[1]), int(row[2])))
    rows = [tuple(map(int, x.split())) for x in (Path('/proc') / str(pid) / (kind + '_map')).read_text().splitlines()]
    require(len(rows) >= 2 and rows[0] == (0, owner, 1), 'MULTI_ID_UNPROVEN')
    first = 1
    for inside, outside, count in rows[1:]:
        require(inside == first and outside > 0 and count > 0 and not outside <= owner < outside + count
                and any(start <= outside and outside + count <= start + length for start, length in spans),
                'MULTI_ID_UNPROVEN')
        first += count
    require(first - 1 >= 65536, 'MULTI_ID_UNPROVEN')


def children(pid):
    # Only direct children of an already authenticated member, across all Go threads.
    own = set()
    for task in (Path('/proc') / str(pid) / 'task').iterdir():
        try:
            own.update(map(int, (task / 'children').read_text().split()))
        except FileNotFoundError:
            continue
    return own


def verify_scope(root, parent, init, peer, cd, dockerd, network_id=None):
    initpid, initfd, initfact = init
    dockerpid, dockerfact = peer
    cpid, cfd, cfact = cd
    require(children(parent) == {initpid} and children(initpid) == {dockerpid}
            and children(dockerpid) == {cpid} and children(cpid) == set(), 'CHILD_SET_UNPROVEN')
    require(not dead(initfd) and not dead(cfd) and proc(initpid) == initfact
            and proc(dockerpid) == dockerfact and proc(cpid) == cfact
            and cfact[0] == dockerpid and cfact[3] == initfact[3] == dockerfact[3], 'PROCESS_CHANGED')
    # A private session and PID namespace, NOT a claim of a dedicated cgroup or sole writer.
    cgroup = Path('/proc/self/cgroup').read_bytes()
    require(bool(cgroup), 'CGROUP_UNPROVEN')
    for pid, path in [(parent, root/'bin/rootlesskit'), (initpid, root/'bin/rootlesskit'),
                      (dockerpid, Path(dockerd)), (cpid, Path(tool('containerd')))]:
        base = Path('/proc') / str(pid)
        # RootlessKit v2.3.4 runAndReap and Moby v28.0.4 containerdSysProcAttr both use setsid.
        require(os.getsid(pid) == (pid if pid in (dockerpid, cpid) else parent), 'SESSION_UNPROVEN')
        require((base/'cgroup').read_bytes() == cgroup, 'CGROUP_UNPROVEN')
        require((base/'exe').samefile(path), 'PROCESS_BINARY_UNPROVEN')
    for pid in (initpid, dockerpid, cpid):
        mapped(pid, 'uid', os.getuid())
        mapped(pid, 'gid', os.getgid())
    argv = (Path('/proc') / str(parent) / 'cmdline').read_bytes().split(b'\0')
    require(all(x in argv for x in (b'--pidns',b'--net=none',b'--port-driver=none',b'--disable-host-loopback',
                                 os.fsencode('--state-dir=' + str(root / 'kit')))), 'NETWORK_UNPROVEN')
    devs = (Path('/proc') / str(dockerpid) / 'net/dev').read_text().splitlines()[2:]
    require(dockerfact[3][3] != os.readlink('/proc/self/ns/net'), 'SHARED_NETWORK_NAMESPACE')
    private_links([d.split(':',1)[0].strip() for d in devs], network_id)
    cdargv = (Path('/proc') / str(cpid) / 'cmdline').read_bytes().rstrip(b'\0').split(b'\0')
    require(cdargv[1:] == [b'--config', os.fsencode(root / 'exec/containerd/containerd.toml')]
            and (root / 'exec/containerd/containerd.pid').read_text().strip() == str(cfact[2][-1]),
            'PRIVATE_CONTAINERD_UNPROVEN')


def termination_class(live, sent, forced, code, stopped):
    if not stopped:
        return 'UNPROVEN'
    if forced:
        return 'OWNED_SCOPE_SIGNALLED'
    return 'GRACEFUL' if live and sent and code == 0 else 'UNPROVEN'



# The initial operation is one new empty local volume on this freshly supervised
# Engine. No volume delete by name; retire ONLY this entire private scope.
# No inference of physical same-UID exclusion or general admission. This is
# not the future application/Compose controller.
from datetime import datetime


def private_links(links, network_id):
    """Only lo until the one network POST returns an immutable full ID."""
    required = ['lo']
    if network_id is not None:
        required.append('br-' + full_id(network_id)[:12])
    require(sorted(links) == sorted(required), 'NETWORK_UNPROVEN')


def network_packet(project, nonce):
    # v1.48 network.CreateRequest, no custom options, IPAM, names or host endpoints.
    # This is the Compose fixture's default bridge, NOT an internal:true override.
    # Isolation is enforced by the existing rootless --net=none namespace.
    body = json.dumps(dict(Name=canonical(project, 'network'), Driver='bridge', Scope='local',
                           EnableIPv4=True, EnableIPv6=False, Internal=False, Attachable=False,
                           Ingress=False, ConfigOnly=False, Options={}, Labels=labels(project, 'network', nonce)),
                      separators=(',', ':')).encode('ascii')
    return (b'POST /v1.48/networks/create HTTP/1.1\r\nHost: api.moby.localhost\r\n'
            b'Content-Type: application/json\r\nConnection: close\r\nContent-Length: '
            + str(len(body)).encode('ascii') + b'\r\n\r\n' + body)


def network_receipt(project, token, response, builtin):
    require(type(response) is dict and set(response) == {'Id', 'Warning'}
            and response['Warning'] == '', 'NETWORK_REPLY_UNPROVEN')
    key = full_id(response['Id'])
    require(key not in {x[2] for x in builtin}, 'NETWORK_ID_COLLISION')
    return dict(project=project_key(project), type='network', id=key, token=full_id(token))


def network_event(event, receipt, start, end):
    # Moby 28 daemon/network.go + daemon/events.go: LogNetworkEvent(ActionCreate).
    actor = {'ID': receipt['id'], 'Attributes': {
        'name': canonical(receipt['project'], 'network'), 'type': 'bridge'}}
    require(type(event) is dict and event.get('Type') == 'network' and event.get('Action') == 'create'
            and event.get('Actor') == actor and event.get('scope') == 'local'
            and type(event.get('timeNano')) is int and start <= event['timeNano'] <= end
            and event.get('time') == event['timeNano'] // 10**9, 'NETWORK_EVENT_UNPROVEN')


def verify_empty_network(item, receipt):
    # Normalized Compose network is default:{}; the Engine allocates one RFC1918 subnet.
    # A list response alone doesn't prove no attachments. Also require exact ID inspect.
    expected = dict(Name=canonical(receipt['project'], 'network'), Id=receipt['id'], Scope='local',
                    Driver='bridge', EnableIPv4=True, EnableIPv6=False, Internal=False, Attachable=False,
                    Ingress=False, ConfigOnly=False, ConfigFrom={'Network': ''}, Containers={},
                    Labels=labels(receipt['project'], 'network', receipt['token']))
    require(set(item) == set(expected) | {'Created', 'IPAM', 'Options'}
            and all((item[k] is v if type(v) is bool else item[k] == v) for k, v in expected.items())
            and item['Options'] in ({}, None), 'NETWORK_CHANGED')
    ipam = item['IPAM']
    require(type(ipam) is dict and set(ipam) == {'Driver', 'Options', 'Config'}
            and ipam['Driver'] == 'default' and ipam['Options'] in ({}, None)
            and type(ipam['Config']) is list and len(ipam['Config']) == 1, 'IPAM_UNPROVEN')
    cfg = ipam['Config'][0]
    require(type(cfg) is dict and set(cfg) == {'Subnet', 'Gateway'}
            and type(cfg['Subnet']) is str and type(cfg['Gateway']) is str, 'IPAM_UNPROVEN')
    try:
        subnet = ipaddress.IPv4Network(cfg['Subnet'])
        require(str(subnet) == cfg['Subnet'] and subnet.prefixlen < 31
                and any(subnet.subnet_of(ipaddress.IPv4Network(block))
                        for block in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
                and str(subnet[1]) == cfg['Gateway'], 'IPAM_UNPROVEN')
    except ValueError:
        raise Blocked('IPAM_UNPROVEN') from None
    stamp = item['Created']
    require(type(stamp) is str and re.fullmatch(
        r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)', stamp),
        'NETWORK_TIME_UNPROVEN')
    return int(datetime.fromisoformat(stamp).timestamp() * 1_000_000)



def empty_volume_create(project, nonce):
    body = json.dumps({'Name': canonical(project, 'volume'), 'Driver': 'local',
                       'DriverOpts': {}, 'Labels': labels(project, 'volume', nonce)},
                      separators=(',', ':')).encode('ascii')
    return (b'POST /v1.48/volumes/create HTTP/1.1\r\nHost: api.moby.localhost\r\n'
            b'Content-Type: application/json\r\nConnection: close\r\nContent-Length: '
            + str(len(body)).encode('ascii') + b'\r\n\r\n' + body)


def created_receipt(root, project, nonce, response, start, end):
    name = canonical(project, 'volume')
    stamp = response.get('CreatedAt')
    require(type(stamp) is str and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)', stamp)
            and start <= end and start // 10**9 - 1 <= int(datetime.fromisoformat(stamp).timestamp()) <= end // 10**9,
            'VOLUME_CREATION_TIME_UNPROVEN')
    receipt = {'project': project_key(project), 'type': 'volume', 'token': nonce, 'name': name, 'createdAt': stamp,
               'mountpoint': str(root/'data'/'volumes'/name/'_data')}
    exact_set(project, 'volume', [response], {'volume': receipt})
    return receipt


def stamp_ns(n):
    return f'{n // 1000000000}.{n % 1000000000:09d}'


def event_endpoint(start, end):
    require(type(start) == type(end) == int and 0 < start <= end <= time.time_ns(), 'EVENT_TIME_INVALID')
    return '/v1.48/events?since=' + stamp_ns(start) + '&until=' + stamp_ns(end)


def verify_event(event, name, start, end):
    # v28.0.4 volume/service/store.go emits this only for created=true.
    # An HTTP 201 alone also occurs for an existing volume and is not enough.
    require(type(event) is dict and event.get('Type') == 'volume' and event.get('Action') == 'create'
            and event.get('Actor') == {'ID': name, 'Attributes': {'driver': 'local'}}
            and event.get('scope') == 'local' and type(event.get('timeNano')) is int
            and start <= event['timeNano'] <= end and event.get('time') == event['timeNano'] // 10**9,
            'CREATION_EVENT_UNPROVEN')


def no_mounts(root, daemon=None):
    for source in (['self', str(daemon)] if daemon else ['self']):
        under = str(root)
        for line in (Path('/proc')/source/'mountinfo').read_text().splitlines():
            mount = line.split()[4]
            require(mount != under and not mount.startswith(under + '/'),
                    'HOST_MOUNT_UNPROVEN' if source == 'self' else 'CHILD_MOUNT_UNPROVEN')


class DirectoryChain:
    """Hold directory fds from before POST through pidfd death and after rmdir."""
    def __init__(self, root, project, root_receipt):
        self.root, self.name = root, canonical(project, 'volume')
        self.project = project_key(project)
        self.volume_token = None
        self.fds = []
        self.root_receipt = root_receipt
        self.meta = None
        self.log = None
        self._ledger = b""
        self.creation = None
        self.sent = self.validated = False

    def _open(self, name):
        fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC,
                     dir_fd=self.fds[-1] if self.fds else None)
        self.fds.append(fd)
        st = os.fstat(fd)
        require(st.st_uid == os.getuid() and st.st_dev == self.root_receipt[0]
                and not (st.st_mode & 0o022) and st.st_nlink > 0, 'DIRECTORY_UNPROVEN')

    def _verify_log(self):
        require(os.pread(self.log, len(self._ledger) + 1, 0) == self._ledger, 'LEDGER_CONTENT_CHANGED')

    def record(self, action, **data):
        self._verify_log()
        entry = (json.dumps({'event': action, **data}, separators=(',', ':')) + '\n').encode('ascii')
        require(os.write(self.log, entry) == len(entry), 'JOURNAL_UNPROVEN')
        os.fsync(self.log)
        self._ledger += entry
        self._verify_log()

    def prepare(self, project, nonce):
        require(project == self.project and self.volume_token is None, 'VOLUME_SCOPE')
        self.volume_token = full_id(nonce)
        self._open(self.root)
        self._open('data')
        self._open('volumes')
        self.meta = os.open('metadata.db', os.O_PATH | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=self.fds[2])
        flags = os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC
        self.log = os.open('claim.jsonl', flags, 0o600, dir_fd=self.fds[0])
        os.fsync(self.fds[0])
        self.check()
        self.record('INTENT', project=project, token=nonce, slot='volume')

    def capture(self, receipt):
        require(receipt.get('project') == self.project and receipt.get('name') == self.name
                and receipt.get('type') == 'volume' and self.volume_token is not None
                and receipt.get('token') == self.volume_token, 'VOLUME_SCOPE')
        self.record('CREATION_RESPONSE', slot='volume', receipt=receipt)
        self._open(self.name)
        self._open('_data')
        self.creation = int(datetime.fromisoformat(receipt['createdAt']).timestamp())
        self.check()

    def check(self, daemon=None):
        no_mounts(self.root, daemon)
        require(identity(self.root) == self.root_receipt and not self.root.lstat().st_mode & 0o077
                and len(self.fds) == (3 if self.creation is None else 5), 'ROOT_CHANGED')
        names = [self.root, 'data', 'volumes', self.name, '_data']
        for i, fd in enumerate(self.fds):
            st = os.fstat(fd)
            entry = os.stat(names[i], follow_symlinks=False, dir_fd=self.fds[i-1] if i else None)
            require(os.path.samestat(entry, st) and stat.S_ISDIR(entry.st_mode) and entry.st_uid == os.getuid()
                    and entry.st_nlink > 0 and not (entry.st_mode & 0o022), 'DIRECTORY_CHANGED')
        expected = {'metadata.db'}
        if self.creation is not None:
            expected.add(self.name)
            require(os.fstat(self.fds[3]).st_ctime_ns // 10**9 == self.creation
                    and os.listdir(self.fds[3]) == ['_data'] and not os.listdir(self.fds[4]), 'VOLUME_NOT_EMPTY')
        require(set(os.listdir(self.fds[2])) == expected, 'UNEXPECTED_VOLUME_ENTRY')
        for fd, name, parent in [(self.meta, 'metadata.db', self.fds[2]), (self.log, 'claim.jsonl', self.fds[0])]:
            entry = os.stat(name, dir_fd=parent, follow_symlinks=False)
            require(os.path.samestat(entry, os.fstat(fd)) and stat.S_ISREG(entry.st_mode)
                    and entry.st_uid == os.getuid() and entry.st_nlink == 1 and not (entry.st_mode & 0o077),
                    'LEDGER_CHANGED')

        self._verify_log()

    def prove_disposed(self):
        require(self.validated and len(self.fds) == 5 and not os.path.lexists(self.root)
                and all(os.fstat(fd).st_nlink == 0 for fd in [*self.fds, self.meta, self.log]),
                'DISPOSAL_UNPROVEN')

    def close(self):
        for fd in [self.log, self.meta, *reversed(self.fds)]:
            if fd is not None:
                os.close(fd)


def read_json(conn, status):
    response = http.client.HTTPResponse(conn)
    response.begin()
    require(response.status == status and not response.getheader('Content-Encoding')
            and (response.chunked or response.length is not None), 'API_UNPROVEN')
    limit = 1024 * 1024
    raw = response.read(limit + 1)
    require(len(raw) <= limit and response.length in (None, 0), 'API_UNPROVEN')
    # JSON document only. No duplicate keys, concatenated events or log prefix.
    def unique(items):
        d = dict(items)
        require(len(d) == len(items), 'REPEATED_FIELD')
        return d
    def nonfinite(_):
        raise Blocked('NONFINITE_JSON')
    return json.loads(raw, object_pairs_hook=unique, parse_constant=nonfinite)



# Live lease. This is not a Docker CLI runner or a transport for arbitrary
# requests. No socket argument, TCP client, URL, environment host or fallback.
from urllib.parse import quote

PROJECT = 'com.docker.compose.project'
TOKEN = 'tas.scale07.receipt'
TYPES = ('container', 'network', 'volume')
MODES = ('label', 'name')
SERVICES = ('db', 'migrate', 'api_a', 'api_b')
SLOTS = ('volume', 'network', *SERVICES)
LIST = {'container': '/v1.48/containers/json?all=1', 'network': '/v1.48/networks', 'volume': '/v1.48/volumes'}


def project_key(value):
    require(type(value) is str and re.fullmatch('tas-scale07-[a-f0-9]{24}', value), 'PROJECT_INVALID')
    return value


def full_id(value):
    require(type(value) is str and re.fullmatch('[a-f0-9]{64}', value), 'ID_INVALID')
    return value


def query(project, kind, mode):
    project_key(project)
    require(kind in TYPES and mode in MODES, 'LIST_SCOPE_INVALID')
    term = PROJECT + '=' + project if mode == 'label' else project
    # Moby 28 /filters.FromJSON: map[string]map[string]bool, no shell/CLI interpretation.
    filters = quote(json.dumps({mode: {term: True}}, separators=(',', ':')), safe='')
    return LIST[kind] + ('&' if '?' in LIST[kind] else '?') + 'filters=' + filters


def canonical(project, slot):
    project_key(project)
    require(slot in SLOTS, 'SLOT_INVALID')
    if slot == 'network':
        return project + '_default'
    if slot == 'volume':
        return project + '_postgres-data'
    return project + '-' + slot + '-1'


def labels(project, slot, token):
    canonical(project, slot)
    tags = {PROJECT: project, TOKEN: full_id(token)}
    if slot in SERVICES:
        tags.update({'com.docker.compose.service': slot, 'com.docker.compose.oneoff': 'False'})
    else:
        tags['com.docker.compose.' + slot] = 'default' if slot == 'network' else 'postgres-data'
    return tags


def rows(kind, document):
    require(kind in TYPES, 'LIST_SCOPE_INVALID')
    if kind == 'volume':
        require(type(document) is dict and 'Volumes' in document and document.get('Warnings') in ([], None)
                and set(document) <= {'Volumes', 'Warnings'}, 'VOLUME_LIST_UNPROVEN')
        document = [] if document['Volumes'] is None else document['Volumes']
    require(type(document) is list and all(type(item) is dict for item in document), 'INVENTORY_UNPROVEN')
    return document


def exact_set(project, kind, observed, owned, network_view=None):
    """Match label AND name scans independently, never use discovery to issue a receipt."""
    expected = {key: value for key, value in owned.items() if value['type'] == kind}
    require(len(observed) == len(expected), 'INVENTORY_SIZE_CHANGED')
    for item in observed:
        name = item.get('Name')
        if kind == 'container':
            names = item.get('Names')
            require(type(names) is list and len(names) == 1 and type(names[0]) is str
                    and names[0].startswith('/'), 'CONTAINER_NAMES_UNPROVEN')
            name = names[0][1:]
        matched = [s for s in expected if canonical(project, s) == name]
        require(len(matched) == 1, 'INVENTORY_NAME_CHANGED')
        slot = matched[0]
        receipt = expected.pop(slot)
        got = item.get('Labels')
        need = labels(project, slot, receipt['token'])
        require(type(got) is dict and all(got.get(k) == v for k, v in need.items()), 'INVENTORY_LABEL_CHANGED')
        if kind == 'volume':
            require(receipt.get('project') == project and receipt.get('name') == name, 'VOLUME_SCOPE')
            require(set(item) == {'Name','CreatedAt','Labels','Driver','Scope','Options','Mountpoint'}
                    and got == need and item.get('Driver') == 'local' and item.get('Scope') == 'local'
                    and item.get('Options') in ({}, None) and item.get('CreatedAt') == receipt['createdAt']
                    and item.get('Mountpoint') == receipt['mountpoint'], 'VOLUME_CHANGED')
        else:
            require(full_id(item.get('Id')) == receipt['id'], 'INVENTORY_ID_CHANGED')
            if kind == 'network':
                require(receipt['project'] == project and network_view is not None, 'UNCONFIRMED_NETWORK')
                verify_empty_network(item, receipt)
                require(item == network_view, 'NETWORK_INVENTORY_CHANGED')
    require(not expected, 'INVENTORY_UNPROVEN')


class LiveEngine:
    """One bounded lease. Kept in-process, never serialized as a path or proof boolean."""

    def __init__(self, root, socket_id, owner, guard, project):
        self._root = root
        self._identity = identity(root)
        self._socket_id = socket_id
        self._owner = owner
        self._guard = guard
        self._until = time.monotonic() + 120
        self._closed = False
        self._scope = project_key(project)
        self._active = {}
        self._attempted = self._volume_confirmed = False
        self._network_view = None
        self._builtin = None
        self._daemon = self._event_path = None
        self._busy = False
        self._work = Path(os.environ.get('GITHUB_WORKSPACE', ''))
        self._pid = os.getpid()
        self._check()

    def _check(self):
        require(not self._closed and os.getpid() == self._pid and time.monotonic() < self._until,
                'LEASE_EXPIRED')
        root = self._root
        require(root.parent == self._work == Path.cwd() and root.is_absolute() and root.resolve() == root
                and re.fullmatch(r'scale07-[a-z0-9_]{8}', root.name)
                and identity(root) == self._identity and self._identity[2:] == (os.getuid(), stat.S_IFDIR)
                and not root.lstat().st_mode & 0o077, 'PRIVATE_SCOPE_CHANGED')
        path = root / 'engine.sock'
        require(identity(path) == self._socket_id and self._socket_id[2:] == (os.getuid(), stat.S_IFSOCK),
                'SOCKET_UNPROVEN')
        network = self._active.get('network')
        self._guard(network['id'] if network else None)
        return path

    def close(self):
        self._closed = True

    def _get(self, endpoint):
        # The allowlist is derived afresh, never expanded by decoded API responses.
        allowed = {query(self._scope, k, m) for k in TYPES for m in MODES}
        allowed.update(LIST.values())
        allowed.update(('/v1.48/info', '/v1.48/images/json?all=1'))
        if 'network' in self._active:
            allowed.add('/v1.48/networks/' + full_id(self._active['network']['id']))
        if self._event_path:
            allowed.add(self._event_path)
        if 'volume' in self._active:
            allowed.add('/v1.48/volumes/' + canonical(self._scope, 'volume'))
        require(endpoint in allowed, 'ENDPOINT_INVALID')
        require(not self._busy, 'LEASE_BUSY')
        self._busy = True
        try:
            path = self._check()
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                conn.settimeout(min(3., max(.001, self._until - time.monotonic())))
                conn.connect(str(path))
                pid, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
                require(uid == os.getuid(), 'SOCKET_UNPROVEN')
                self._owner(pid)  # pinned PID, pidfd, start ticks, executable, original namespaces
                self._check()
                conn.sendall(('GET ' + endpoint + ' HTTP/1.1\r\nHost: api.moby.localhost\r\n'
                              'Connection: close\r\n\r\n').encode('ascii'))
                value = read_json(conn, 200)
                self._check()
                return value
        except BaseException:
            self.close()
            raise
        finally:
            self._busy = False

    def confirm_volume(self, receipt, start, end):
        require(not self._active and self._daemon and not self._event_path, 'CREATION_REUSED')
        require(receipt.get('project') == self._scope, 'VOLUME_SCOPE')
        self._active['volume'] = receipt
        self._event_path = event_endpoint(start, time.time_ns())
        event = self._get(self._event_path)
        verify_event(event, canonical(self._scope, 'volume'), start, end)
        observed = self._get('/v1.48/volumes/' + canonical(self._scope, 'volume'))
        exact_set(self._scope, 'volume', [observed], self._active)
        self._volume_confirmed = True

    def _create_network(self, claim, peer_pid):
        """One irreversible attempt per private lease. Never resume/adopt by discovery."""
        require(not self._busy and not self._attempted and self._daemon and self._builtin
                and list(self._active) == ['volume'] and self._volume_confirmed
                and claim.root == self._root and claim.name == self._active['volume']['name']
                and claim.sent and not claim.validated, 'NETWORK_ORDER')
        self._attempted = True
        nonce = os.urandom(32).hex()
        require(nonce != self._active['volume']['token'], 'TOKEN_COLLISION')
        packet = network_packet(self._scope, nonce)
        claim.check(peer_pid)
        require(self.reconcile() == 6, 'PRE_NETWORK_INVENTORY')
        claim.record('INTENT', project=self._scope, token=nonce, slot='network', daemon=self._daemon,
                     packetHash=hashlib.sha256(packet).hexdigest())
        self._busy = True
        try:
            path = self._check()
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                conn.settimeout(min(4., max(.001, self._until - time.monotonic())))
                conn.connect(str(path))
                pid, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
                require(uid == os.getuid() and pid == peer_pid, 'SOCKET_UNPROVEN')
                self._owner(pid)
                claim.check(peer_pid)
                self._check()
                start = time.time_ns()
                conn.sendall(packet)
                reply = read_json(conn, 201)
                end = time.time_ns()
        finally:
            self._busy = False
        receipt = network_receipt(self._scope, nonce, reply, self._builtin)
        # Persist only the create response, never an ID discovered by label/name.
        claim.record('CREATION_RESPONSE', slot='network', receipt=receipt, start=start, end=end)
        self._active['network'] = receipt
        self._check()
        self._event_path = event_endpoint(start, time.time_ns())
        network_event(self._get(self._event_path), receipt, start, end)
        url = '/v1.48/networks/' + receipt['id']
        observed = self._get(url)
        created = verify_empty_network(observed, receipt)
        require(start // 1000 - 1 <= created <= end // 1000 + 1, 'NETWORK_TIME_UNPROVEN')
        self._network_view = observed
        scans = self.reconcile()
        volume = self._get('/v1.48/volumes/' + canonical(self._scope, 'volume'))
        exact_set(self._scope, 'volume', [volume], self._active)
        final = self._get(url)
        verify_empty_network(final, receipt)
        require(final == observed and scans == 6, 'NETWORK_INSPECT_CHANGED')
        claim.check(peer_pid)
        self._check()
        claim.record('CONFIRMED', slot='network', id=receipt['id'], scans=scans)
        claim.check(peer_pid)
        self._check()
        return scans

    def reconcile(self):
        """Six independent project lists plus unfiltered inventory and stable built-in identities."""
        try:
            info = self._get('/v1.48/info')
            require(info.get('ID') == self._daemon and info.get('DockerRootDir') == str(self._root/'data')
                    and info.get('ServerVersion') == '28.0.4' and 'name=rootless' in info.get('SecurityOptions', [])
                    and info.get('Swarm', {}).get('LocalNodeState') == 'inactive'
                    and info.get('Swarm', {}).get('ControlAvailable') is False
                    and info.get('Containers') == 0 and info.get('Images') == 0, 'DAEMON_CHANGED')
            checks = {(k, m): rows(k, self._get(query(self._scope, k, m))) for k in TYPES for m in MODES}
            for (k, _), listed in checks.items():
                exact_set(self._scope, k, listed, self._active, self._network_view)
            for k in TYPES:
                items = rows(k, self._get(LIST[k]))
                if k == 'network':
                    verified = {(n.get('Name'), n.get('Driver'), full_id(n.get('Id'))) for n in items
                                if n.get('Name') in ('host', 'none')}
                    require(verified == self._builtin
                            and len({full_id(n.get('Id')) for n in items}) == len(items)
                            and sum(n.get('Name') in ('host', 'none') for n in items) == 2, 'BUILTIN_CHANGED')
                    items = [i for i in items if i.get('Name') not in ('host', 'none')]
                exact_set(self._scope, k, items, self._active, self._network_view)
            require(self._get('/v1.48/images/json?all=1') == [], 'IMAGE_SET_CHANGED')
            return len(checks)
        except BaseException:
            self.close()
            raise

    def bind(self, info, networks):
        require(self._daemon is None and type(info.get('ID')) is str and info['ID'], 'LEASE_REUSED')
        self._daemon = info['ID']
        self._builtin = {(n['Name'], n['Driver'], full_id(n['Id'])) for n in networks}
        require(len(networks) == 2 and len({n[2] for n in self._builtin}) == 2
                and {(n, d) for n, d, _ in self._builtin} == {('host', 'host'), ('none', 'null')},
                'BUILTIN_UNPROVEN')
        return self.reconcile()


def supervised_backend(prerequisites, package_report):
    project = project_key('tas-scale07-' + os.urandom(12).hex())
    result = dict(status='BLOCKED', stage='PREREQUISITES', runtimeAdmission='BLOCKED',
                  soleWriter='NOT_PROVEN', volumeRemoval='BLOCKED', servicesStarted=0,
                  privateSocket=False, privateState=False, processBound=False,
                  rootless=False, fresh=False, stopped=False, stateDisposed=False)
    result.update(reason='UNPROVEN', daemonAttempted=False, termination='NOT_RUN', launcherExitCode=None,
                  liveBeforeStop=False, peerTermSent=False, forced=False)
    root = child = init = parentfd = peerfd = receipt = cd = path = None
    result.update(multiId=False, sessionBound=False, cgroupMembership=False, dedicatedCgroup='NOT_PROVEN',
                  externalNetworkDisabled=False, containerdBound=False, socketsGone=False)
    claim = None
    launch_attempted = False
    completed = False
    result.update(postAttempted=False, scopeCleanup='NOT_PROVEN',
                  networkReceipt='NOT_OBSERVED', networkCleanup='NOT_PROVEN',
                  runtimeImages='NOT_RUN', db='NOT_RUN', compose='NOT_RUN')
    state_parent = None
    try:
        require(os.environ.get('GITHUB_REF') == 'refs/heads/ci/scale07-jammy-private-network-b3f8843-once-20261213' and
                os.environ.get('GITHUB_EVENT_NAME') == 'push' and os.environ.get('GITHUB_REPOSITORY') == 'Arthur200014/testing-hosting'
                and os.environ.get('GITHUB_JOB') == 'jammy-network' and (os.umask(0o077) & 0o077) == 0o077,
                'JOB_UNPROVEN')
        dockerd = prepared_prerequisites(prerequisites)
        workspace = Path(os.environ.get('GITHUB_WORKSPACE', ''))
        require(workspace.is_absolute() and workspace == Path.cwd() and workspace.resolve() == workspace
                and workspace.stat().st_uid == os.getuid() and not workspace.stat().st_mode & 0o022
                and not str(workspace).startswith('/tmp/') and re.fullmatch('/[a-zA-Z0-9_./-]+', str(workspace)),
                'WORKSPACE_UNPROVEN')
        state_parent = workspace
        result['stage'] = 'PRIVATE_STATE'
        root = Path(tempfile.mkdtemp(prefix='scale07-', dir=state_parent))
        receipt = identity(root)
        for name in ('home', 'runtime', 'config'):
            (root / name).mkdir(mode=0o700)
        (root / 'config' / 'daemon.json').write_text('{}')
        require(len(os.fsencode(root / 'exec/containerd/containerd-debug.sock')) <= 107
                and len(os.fsencode(root / 'exec/containerd/containerd.sock.ttrpc')) <= 107, 'WORKSPACE_UNPROVEN')
        result['stage'] = 'SIGNED_PACKAGE'
        launcher, exec_path = prepare_official_extras(root, package_report)
        path = root / 'engine.sock'
        require(not os.path.lexists(path), 'SOCKET_COLLISION')
        env = dict(PATH=exec_path, LANG='C', HOME=str(root / 'home'), XDG_RUNTIME_DIR=str(root / 'runtime'),
                   TMPDIR=str(root / 'runtime'),
                   XDG_CONFIG_HOME=str(root / 'config'), DOCKERD=dockerd,
                   DOCKERD_ROOTLESS_ROOTLESSKIT_STATE_DIR=str(root / 'kit'),
                   DOCKERD_ROOTLESS_ROOTLESSKIT_NET='none', DOCKERD_ROOTLESS_ROOTLESSKIT_PORT_DRIVER='none',
                   DOCKERD_ROOTLESS_ROOTLESSKIT_FLAGS='--pidns', DOCKERD_ROOTLESS_ROOTLESSKIT_DISABLE_HOST_LOOPBACK='true')
        result['stage'] = 'START'
        launch_attempted = True
        child = subprocess.Popen([launcher, '--rootless', '--config-file=' + str(root / 'config' / 'daemon.json'),
                                  '--host=unix://' + str(path), '--data-root=' + str(root / 'data'),
                                  '--exec-root=' + str(root / 'exec'), '--pidfile=' + str(root / 'daemon.pid'),
                                  '--storage-driver=vfs', '--bridge=none', '--iptables=false', '--ip6tables=false',
                                  '--ip-forward=false', '--ip-masq=false', '--live-restore=false', '--userland-proxy=false'],
                                 cwd=root, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
        result['daemonAttempted'] = True
        parentfd = os.pidfd_open(child.pid)
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline and child.poll() is None:
            if init is None:
                try:
                    init = namespace_init(root, child.pid)
                except FileNotFoundError:
                    pass
            if init is not None and path.is_socket():
                break
            time.sleep(.2)
        require(init is not None and path.is_socket() and child.poll() is None, 'DAEMON_NOT_READY')
        result['stage'] = 'VERIFY_NAMESPACE'
        mapped(init[0], 'uid', os.getuid())
        mapped(init[0], 'gid', os.getgid())
        result['multiId'] = True
        result['stage'] = 'OBSERVE'
        sock = identity(path)
        require(sock[2] == os.getuid() and sock[3] == stat.S_IFSOCK, 'SOCKET_UNPROVEN')
        # A distinct inode, not a link/alias to the usual system socket.
        for shared in ('/run/docker.sock', '/var/run/docker.sock'):
            try:
                s = os.stat(shared)
                require(sock[:2] != (s.st_dev, s.st_ino), 'SHARED_SOCKET')
            except FileNotFoundError:
                pass
        peer_identity = None
        def peer(pid):
            nonlocal peer_identity, peerfd
            fact = proc(pid)
            require(descendant(pid, init[0]) and fact[3] == init[2][3]
                    and Path(os.readlink('/proc/' + str(pid) + '/exe')).name == 'dockerd'
                    and Path(os.readlink('/proc/' + str(pid) + '/exe')).resolve() == Path(dockerd), 'PEER_PROCESS_UNPROVEN')
            if peer_identity is None:
                peerfd, verified = handle(pid)
                require(verified == fact, 'PROCESS_CHANGED')
                peer_identity = (pid, fact)
            require(peer_identity == (pid, fact) and not dead(peerfd) and identity(path) == sock, 'PROCESS_CHANGED')
        # Docker binds its Unix socket before initialization completes. Wait briefly for the
        # managed containerd identity before the first and only /version observation.
        while time.monotonic() < deadline and child.poll() is None:
            if (root / 'exec/containerd/containerd.pid').is_file() and (root / 'daemon.pid').is_file():
                break
            time.sleep(.2)
        require((root / 'exec/containerd/containerd.pid').is_file() and (root / 'daemon.pid').is_file()
                and child.poll() is None, 'PRIVATE_CONTAINERD_UNPROVEN')
        version = request(path, peer, '/version')
        require(version.get('Version') == '28.0.4' and version.get('ApiVersion') == '1.48', 'ENGINE_VERSION_MISMATCH')
        kits = [x for x in version.get('Components', []) if x.get('Name') == 'rootlesskit']
        require(len(kits) == 1, 'ROOTLESSKIT_UNPROVEN')
        details = kits[0]['Details']
        require(details.get('StateDir') == str(root / 'kit') and details.get('NetworkDriver') == 'none'
                and details.get('PortDriver', 'none') == 'none', 'ROOTLESSKIT_UNPROVEN')
        result['stage'] = 'PROCESS_SCOPE'
        direct = children(peer_identity[0])
        require(len(direct) == 1, 'CHILD_SET_UNPROVEN')
        cpid = next(iter(direct))
        cd = (cpid, *handle(cpid))
        verify_scope(root, child.pid, init, peer_identity, cd, dockerd)
        result.update(sessionBound=True, cgroupMembership=True, externalNetworkDisabled=True, containerdBound=True)
        result['stage'] = 'INVENTORY'
        info = request(path, peer, '/v1.48/info')
        require(info.get('DockerRootDir') == str(root / 'data') and info.get('ServerVersion') == '28.0.4'
                and 'name=rootless' in info.get('SecurityOptions', []) and info.get('Containers') == 0
                and info.get('Images') == 0, 'DAEMON_INFO_UNPROVEN')
        require(request(path, peer, '/v1.48/containers/json?all=1') == []
                and request(path, peer, '/v1.48/images/json?all=1') == [], 'INVENTORY_UNPROVEN')
        volumes = request(path, peer, '/v1.48/volumes')
        networks = request(path, peer, '/v1.48/networks')
        require('Volumes' in volumes and volumes['Volumes'] in ([], None) and not volumes.get('Warnings')
                and isinstance(networks, list)
                and sorted((n['Name'], n['Driver']) for n in networks) == [('host', 'host'), ('none', 'null')], 'INVENTORY_UNPROVEN')
        # Confirm actual peer command line uses the private configuration/paths, not a shared containerd.
        argv = Path('/proc/' + str(peer_identity[0]) + '/cmdline').read_bytes().split(b'\0')
        require(all(os.fsencode(x) in argv for x in ('--rootless', '--storage-driver=vfs', '--bridge=none',
                    '--iptables=false', '--ip6tables=false', '--ip-forward=false', '--ip-masq=false',
                    '--live-restore=false', '--userland-proxy=false', '--host=unix://' + str(path), '--data-root=' + str(root / 'data'),
                    '--exec-root=' + str(root / 'exec'), '--pidfile=' + str(root / 'daemon.pid')))
                and not any(x.startswith(b'--containerd=') or x == b'--containerd' for x in argv), 'DAEMON_ARGUMENTS_UNPROVEN')
        peer_pid, peer_fact = peer_identity
        require((root / 'daemon.pid').read_text().strip() == str(peer_fact[2][-1]), 'PIDFILE_UNPROVEN')
        environ = Path('/proc/' + str(peer_pid) + '/environ').read_bytes().split(b'\0')
        require(os.fsencode('XDG_RUNTIME_DIR=' + str(root / 'runtime')) in environ,
                'PRIVATE_CONTAINERD_UNPROVEN')
        # Moby 28.0.4 probes XDG_RUNTIME_DIR/containerd/containerd.sock in
        # rootless mode, then starts its own containerd under data/exec roots.
        cfg = tomllib.loads((root / 'exec/containerd/containerd.toml').read_text())
        require(cfg.get('root') == str(root / 'data/containerd/daemon')
                and cfg.get('state') == str(root / 'exec/containerd/daemon')
                and cfg.get('grpc', {}).get('address') == str(root / 'exec/containerd/containerd.sock')
                and (root / 'exec/containerd/containerd.sock').is_socket()
                and not (root / 'runtime/containerd/containerd.sock').exists(), 'PRIVATE_CONTAINERD_UNPROVEN')
        require(isinstance(info.get('ID'), str) and bool(info['ID']), 'DAEMON_ID_UNPROVEN')
        verify_scope(root, child.pid, init, peer_identity, cd, dockerd)
        require(not dead(parentfd) and not dead(peerfd) and identity(path) == sock
                and identity(root) == receipt, 'PROCESS_CHANGED')
        result.update(privateSocket=True, privateState=True, processBound=True, rootless=True, fresh=True)
        # No serialized driver can reuse this authority: all four original pidfds
        # and the immutable path identities are still live inside this invocation.
        pinned = {p: identity(root / p) for p in (
            'config/daemon.json', 'data', 'exec', 'kit', 'runtime', 'daemon.pid',
            'exec/containerd/containerd.toml', 'exec/containerd/containerd.pid',
            'exec/containerd/containerd.sock')}
        for name, fact in pinned.items():
            kind = (stat.S_IFSOCK if name.endswith('.sock') else
                    stat.S_IFREG if name.endswith(('.toml', '.json', '.pid')) else stat.S_IFDIR)
            require(fact[2:] == (os.getuid(), kind), 'PRIVATE_STATE_UNPROVEN')
        content = {p: hashlib.sha256((root / p).read_bytes()).digest()
                   for p, fact in pinned.items() if fact[3] == stat.S_IFREG}
        def guard(network_id):
            require(child.poll() is None and not dead(parentfd) and not dead(peerfd)
                    and identity(root) == receipt and identity(path) == sock
                    and not os.path.lexists(root / 'runtime/containerd/containerd.sock')
                    and all(identity(root / p) == fact for p, fact in pinned.items())
                    and all(hashlib.sha256((root / p).read_bytes()).digest() == h for p, h in content.items())
                    and Path('/proc/' + str(peer_pid) + '/cmdline').read_bytes().split(b'\0') == argv,
                    'PROCESS_CHANGED')
            verify_scope(root, child.pid, init, peer_identity, cd, dockerd, network_id)

        result['stage'] = 'PRIVATE_LEASE'
        engine = LiveEngine(root, sock, peer, guard, project)
        try:
            result['initialScans'] = engine.bind(info, networks)
            result['stage'] = 'VOLUME_SCOPE'
            claim = DirectoryChain(root, project, receipt)
            nonce = os.urandom(32).hex()
            claim.prepare(project, nonce)
            # One branch, one VM, one fixed audited operation and zero external
            # users of this test daemon in our job. No claim about host processes
            # sharing the same UID. Never attach a service/delete by name.
            packet = empty_volume_create(project, nonce)
            result['stage'] = 'VOLUME_CREATE'
            require(not claim.sent and result['initialScans'] == 6 and engine._check() == path,
                    'CLAIM_UNPROVEN')
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                conn.settimeout(4)
                conn.connect(str(path))
                pid, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
                require(uid == os.getuid() and pid == peer_pid, 'SOCKET_UNPROVEN')
                peer(pid)
                claim.check(peer_pid)
                engine._check()
                start = time.time_ns()
                claim.sent = result['postAttempted'] = True
                conn.sendall(packet)
                reply = read_json(conn, 201)
                end = time.time_ns()
            result['stage'] = 'VOLUME_RECEIPT'
            engine._check()
            description = created_receipt(root, project, nonce, reply, start, end)
            claim.capture(description)
            engine.confirm_volume(description, start, end)
            result['creationEvent'] = True
            result['stage'] = 'VOLUME_VERIFY'
            result['volumeScans'] = engine.reconcile()
            claim.check(peer_pid)
            engine._check()
            claim.record('CONFIRMED', name=description['name'], scans=result['volumeScans'])
            result['stage'] = 'NETWORK_RECEIPT'
            result['finalScans'] = engine._create_network(claim, peer_pid)
            result['retainedBeforeStop'] = 2
            result['networkReceipt'] = 'OBSERVED_NO_ENDPOINTS'
            claim.validated = True
        finally:
            # Even an unacknowledged operation needs six reconciliation attempts
            # while scope is intact. Never adopt a discovered resource. Preserve
            # the original failure; ambiguous ownership prevents disposal.
            if claim is not None and claim.sent and 'finalScans' not in result and not engine._closed:
                try:
                    result['unconfirmedScans'] = engine.reconcile()
                except Exception:
                    result['unconfirmedScans'] = 'UNPROVEN'
            engine.close()
        completed = True
    except Blocked as e:
        result['reason'] = str(e)
    except Exception:
        # No raw stderr, exception text, configuration, or arbitrary paths in logs.
        pass
    finally:
        if child is not None:
            try:
                live = bool(init and cd and parentfd is not None and peerfd is not None and child.poll() is None
                            and all(not dead(fd) for fd in (parentfd, init[1], peerfd, cd[1])))
                result['liveBeforeStop'] = live
                sent = forced = False
                if peerfd is not None and not dead(peerfd):
                    sent = signal_owned(peerfd, signal.SIGTERM)
                    result['peerTermSent'] = sent
                elif parentfd is not None and not dead(parentfd):
                    signal_owned(parentfd, signal.SIGTERM)
                try:
                    child.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    forced = True
                    result['forced'] = True
                    if init is not None:
                        # PID namespace init identity was verified; pidfd cannot target a recycled PID.
                        signal_owned(init[1], signal.SIGKILL)
                    if parentfd is not None:
                        signal_owned(parentfd, signal.SIGTERM)
                    child.wait(timeout=5)
                result['stopped'] = bool(init is not None and parentfd is not None and dead(parentfd)
                                         and dead(init[1]) and (peerfd is None or dead(peerfd))
                                         and (cd is None or dead(cd[1])))
                result['termination'] = termination_class(live, sent, forced, child.returncode, result['stopped'])
            except Exception:
                result['stopped'] = False
            finally:
                result['launcherExitCode'] = child.returncode
                if not result['stopped']:
                    result['termination'] = 'UNPROVEN'
                for fd in (parentfd, peerfd, init[1] if init else None, cd[1] if cd else None):
                    if fd is not None:
                        os.close(fd)
        # A foreign item, changed directory or lost creation reply is not a
        # cleanup instruction. Failure after any launch attempt is contained
        # by that disposable job; do not claim or recursively remove it.
        if launch_attempted:
            result['scopeCleanup'] = 'UNPROVEN'
        if root is not None and (not launch_attempted or result['stopped']):
            try:
                if launch_attempted:
                    require(claim is not None and claim.sent and claim.validated
                            and result.get('initialScans') == result.get('volumeScans') == result.get('finalScans') == 6
                            and result.get('networkReceipt') == 'OBSERVED_NO_ENDPOINTS'
                            and result['termination'] == 'GRACEFUL' and result['stopped'],
                            'DISPOSAL_UNPROVEN')
                    claim.check()
                    result['sameStoppedInodes'] = True
                dispose(root, receipt, state_parent)
                result['stateDisposed'] = True
                result['socketsGone'] = bool(path is not None and not os.path.lexists(path) and
                    not os.path.lexists(root / 'exec/containerd/containerd.sock') and not os.path.lexists(root / 'kit/api.sock'))
                if claim is not None and claim.sent:
                    claim.prove_disposed()
                    result['allPinnedLinksGone'] = True
            except Exception:
                result['scopeCleanup'] = 'UNPROVEN'
        if claim is not None:
            claim.close()
    if (completed and result.get('sameStoppedInodes') and result.get('allPinnedLinksGone') and result['socketsGone']
            and result['stateDisposed'] and result['termination'] == 'GRACEFUL' and result['stopped']
            and result.get('creationEvent') and result.get('retainedBeforeStop') == 2):
        # Actual daemon exit + private file disposal do not prove kernel netns retirement.
        result.update(status='OBSERVED_PRE_DB_NETWORK', stage='COMPLETE', reason='NONE',
                      scopeCleanup='DAEMON_AND_FILES_ONLY')
    return result
