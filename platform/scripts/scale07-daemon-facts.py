#!/usr/bin/env python3
"""One read-only rootless daemon lifecycle probe; no Docker resource operations."""
import hashlib
import http.client
import json
import os
import pwd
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
    except ProcessLookupError:
        pass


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


def dispose(root, receipt, parent=Path('/tmp')):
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
DEB_VERSION = '5:28.0.4-1~ubuntu.24.04~noble'
DEB_FILE = 'dists/noble/pool/stable/amd64/docker-ce-rootless-extras_28.0.4-1~ubuntu.24.04~noble_amd64.deb'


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
            and os_release.get('VERSION_ID', '').strip('"') == '24.04'
            and os.uname().machine == 'x86_64', 'RUNNER_IMAGE_MISMATCH')
    report['image'] = 'PASS'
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
            with opener.open(DOCKER_REPO + relative, timeout=12) as res:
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
    cmd(gp + ['--import', str(key)], 'SIGNING_KEY_UNPROVEN')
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
    signed.write_bytes(download('dists/noble/InRelease', 1024*1024))
    plain = root / 'Release'
    sig = cmd(gp + ['--status-fd', '1', '--output', str(plain), '--decrypt', str(signed)],
              'REPOSITORY_SIGNATURE_UNPROVEN').decode().splitlines()
    valid = [x.split() for x in sig if x.startswith('[GNUPG:] VALIDSIG ')]
    require(len(valid) == 1 and (valid[0][2] == DOCKER_KEY or valid[0][-1] == DOCKER_KEY)
            and not any(x.split()[1] in ('BADSIG','ERRSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','KEYEXPIRED','SIGEXPIRED')
                        for x in sig if x.startswith('[GNUPG:] ')), 'REPOSITORY_SIGNATURE_UNPROVEN')
    release = plain.read_text()
    require('Codename: noble' in release.splitlines() and 'Suite: noble' in release.splitlines(),
            'REPOSITORY_SUITE_UNPROVEN')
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
    index = download('dists/noble/' + target, 8*1024*1024)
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
    allowed = {'dockerd-rootless.sh', 'rootlesskit', 'docker-rootlesskit'}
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
    require('dockerd-rootless.sh' in selected and ('docker-rootlesskit' in selected or 'rootlesskit' in selected),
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


def run(prepared=False, prerequisites=None, package_report=None):
    result = dict(status='BLOCKED', stage='PREREQUISITES', runtimeAdmission='BLOCKED',
                  soleWriter='NOT_PROVEN', volumeRemoval='BLOCKED', servicesStarted=0,
                  privateSocket=False, privateState=False, processBound=False,
                  rootless=False, fresh=False, stopped=False, stateDisposed=False)
    result.update(reason='UNPROVEN', binding=None, daemonAttempted=False, termination='NOT_RUN')
    root = child = init = parentfd = peerfd = receipt = None
    success = False
    state_parent = Path('/tmp')
    try:
        require(sys.platform == 'linux' and os.getuid() != 0 and os.getuid() == os.geteuid()
                and hasattr(os, 'pidfd_open') and hasattr(signal, 'pidfd_send_signal'), 'UNPRIVILEGED_LINUX_REQUIRED')
        require(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
                and os.environ.get('RUNNER_OS') == 'Linux' and os.environ.get('GITHUB_RUN_ATTEMPT') == '1', 'RUNNER_UNPROVEN')
        if prepared:
            dockerd = prepared_prerequisites(prerequisites)
            workspace = Path(os.environ.get('GITHUB_WORKSPACE', ''))
            require(workspace.is_absolute() and workspace == Path.cwd() and workspace.resolve() == workspace
                    and workspace.stat().st_uid == os.getuid() and not workspace.stat().st_mode & 0o022
                    and not str(workspace).startswith('/tmp/'), 'WORKSPACE_UNPROVEN')
            state_parent = workspace
            result['stage'] = 'PRIVATE_STATE'
            root = Path(tempfile.mkdtemp(prefix='scale07-', dir=state_parent))
            exec_path = PATH
        else:
            launcher = tool('dockerd-rootless.sh')
            dockerd = tool('dockerd')
            for name in ('containerd', 'newuidmap', 'newgidmap'):
                tool(name)
            tool('docker-rootlesskit' if shutil.which('docker-rootlesskit', path=PATH) else 'rootlesskit')
            user = pwd.getpwuid(os.getuid()).pw_name
            for file in ('/etc/subuid', '/etc/subgid'):
                try:
                    entries = [line.split(':') for line in Path(file).read_text().splitlines()]
                    require(any(len(e) == 3 and e[0] in (user, str(os.getuid()))
                                and e[1].isdecimal() and e[2].isdecimal() and int(e[2]) >= 65536 for e in entries),
                            'SUBORDINATE_MAPPING_UNPROVEN')
                except OSError:
                    raise Blocked('SUBORDINATE_MAPPING_UNPROVEN') from None
            # No setup/installation, no inherited Docker context, credentials or runtime dir.
            version = subprocess.run([dockerd, '--version'], env={'PATH': PATH, 'LANG': 'C'},
                                     capture_output=True, timeout=5, check=True).stdout.decode()
            require(version.startswith('Docker version 28.0.4,'), 'ENGINE_VERSION_MISMATCH')
            result['stage'] = 'PRIVATE_STATE'
            root = Path(tempfile.mkdtemp(prefix='scale07-', dir='/tmp'))
            exec_path = PATH
        receipt = identity(root)
        for name in ('home', 'runtime', 'config'):
            (root / name).mkdir(mode=0o700)
        (root / 'config' / 'daemon.json').write_text('{}')
        if prepared:
            launcher, exec_path = prepare_official_extras(root, package_report)
        path = root / 'engine.sock'
        require(not path.exists(), 'SOCKET_COLLISION')
        env = dict(PATH=exec_path, LANG='C', HOME=str(root / 'home'), XDG_RUNTIME_DIR=str(root / 'runtime'),
                   XDG_CONFIG_HOME=str(root / 'config'), DOCKERD=dockerd,
                   DOCKERD_ROOTLESS_ROOTLESSKIT_STATE_DIR=str(root / 'kit'),
                   DOCKERD_ROOTLESS_ROOTLESSKIT_NET='none', DOCKERD_ROOTLESS_ROOTLESSKIT_PORT_DRIVER='none',
                   DOCKERD_ROOTLESS_ROOTLESSKIT_FLAGS='--pidns')
        result['stage'] = 'START'
        child = subprocess.Popen([launcher, '--rootless', '--config-file=' + str(root / 'config' / 'daemon.json'),
                                  '--host=unix://' + str(path), '--data-root=' + str(root / 'data'),
                                  '--exec-root=' + str(root / 'exec'), '--pidfile=' + str(root / 'daemon.pid'),
                                  '--storage-driver=vfs', '--bridge=none', '--iptables=false', '--ip6tables=false',
                                  '--ip-forward=false', '--ip-masq=false', '--live-restore=false'],
                                 env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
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
                    and (not prepared or Path(os.readlink('/proc/' + str(pid) + '/exe')).resolve() == Path(dockerd)), 'PEER_PROCESS_UNPROVEN')
            if peer_identity is None:
                peerfd, verified = handle(pid)
                require(verified == fact, 'PROCESS_CHANGED')
                peer_identity = (pid, fact)
            require(peer_identity == (pid, fact) and not dead(peerfd) and identity(path) == sock, 'PROCESS_CHANGED')
        version = request(path, peer, '/version')
        require(version.get('Version') == '28.0.4' and version.get('ApiVersion') == '1.48', 'ENGINE_VERSION_MISMATCH')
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
        require(all(os.fsencode(x) in argv for x in ('--host=unix://' + str(path), '--data-root=' + str(root / 'data'),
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
        result['binding'] = dict(engine='28.0.4', api='1.48',
                                 daemonIdHash=hashlib.sha256(info['ID'].encode()).hexdigest(),
                                 supervisorPid=child.pid, initPid=init[0], initStartTicks=init[2][1],
                                 peerPid=peer_pid, peerStartTicks=peer_fact[1],
                                 socketDevice=sock[0], socketInode=sock[1])
        result.update(privateSocket=True, privateState=True, processBound=True, rootless=True, fresh=True)
        success = True
    except Blocked as e:
        result['reason'] = str(e)
    except Exception:
        # No raw stderr, exception text, configuration, or arbitrary paths in logs.
        pass
    finally:
        if child is not None:
            try:
                if peerfd is not None:
                    signal_owned(peerfd, signal.SIGTERM)
                result['termination'] = 'GRACEFUL'
                try:
                    child.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    result['termination'] = 'OWNED_SCOPE_SIGNALLED'
                    if init is not None:
                        # PID namespace init identity was verified; pidfd cannot target a recycled PID.
                        signal_owned(init[1], signal.SIGKILL)
                    if parentfd is not None:
                        signal_owned(parentfd, signal.SIGTERM)
                    child.wait(timeout=5)
                result['stopped'] = bool(init is not None and parentfd is not None and dead(parentfd)
                                         and dead(init[1]) and (peerfd is None or dead(peerfd)))
            except Exception:
                result['stopped'] = False
            finally:
                if not result['stopped']:
                    result['termination'] = 'UNPROVEN'
                for fd in (parentfd, peerfd, init[1] if init else None):
                    if fd is not None:
                        os.close(fd)
        if root is not None and (child is None or result['stopped']):
            try:
                dispose(root, receipt, state_parent)
                result['stateDisposed'] = True
            except Exception:
                pass
    if success and result['stopped'] and result['stateDisposed']:
        result.update(status='OBSERVED_DAEMON_LIFECYCLE', stage='COMPLETE', reason='NONE')
    elif success:
        result.update(stage='CLEANUP', reason='CLEANUP_UNPROVEN')
    return result


if __name__ == '__main__':
    if sys.argv[1:] not in (['--one-shot'], ['--prepared-one-shot']):
        sys.exit(2)
    def interrupted(*_):
        raise Blocked('INTERRUPTED')
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    prepared = sys.argv[1:] == ['--prepared-one-shot']
    if prepared:
        pre = dict.fromkeys(('runner','image','uidHelper','gidHelper','uidRange','gidRange','helperPolicy','userNamespace','engine'), 'NOT_RUN')
        pkg = dict.fromkeys(('key','release','index','package','extraction'), 'NOT_RUN')
        r = run(True, pre, pkg)
        print('ROOTLESS_PREREQUISITES=' + json.dumps(pre, separators=(',', ':')))
        print('ROOTLESS_PACKAGE=' + json.dumps(pkg, separators=(',', ':')))
        print('DAEMON_OBSERVATION=' + json.dumps(r, separators=(',', ':')))
    else:
        r = run()
        print(json.dumps(r, separators=(',', ':')))
    sys.exit(0 if r['status'] == 'OBSERVED_DAEMON_LIFECYCLE' else 1)
