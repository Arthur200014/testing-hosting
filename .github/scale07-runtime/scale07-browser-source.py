"""SCALE07: private single-use Playwright browser input, not a launch authority.

The approved owner calls prepare() during preparation only, before runtime.
Rootless private monitor may call observe_child after Playwright launch.
No modification of existing directories, host settings, or browser options.
"""
import hashlib, io, json, os, re, select, stat, sys, time, urllib.request, zipfile
from pathlib import Path
from typing import NamedTuple

# Playwright-core 1.56.1, browsers.json revision 1194, Chromium 141.0.7390.37;
# its registry/index.js mirror 2 (HTTPS, direct, never a redirect).
URL = 'https://playwright.download.prss.microsoft.com/dbazure/download/playwright/builds/chromium/1194/chromium-headless-shell-linux.zip'
SHA = 'd745c7210cc88b73c7991a22c9624819960d84bc3de77ac7336d2de841a8c91f'
SIZE = 109380198
FOLDER = 'chromium_headless_shell-1194'
FILES = {
    'v8_context_snapshot.bin': (0o100644, 712401, '67dfddf976d3f91d154b4d5fc83ece99050b58dcfeb1fc8e9cb2425ef0a00168'),
    'headless_lib_strings.pak': (0o100644, 3794495, 'c7445a3d149d95451a62cdcecfe617b8a0fef2450beb901be703cf8e9b1442ff'),
    'headless_shell': (0o100755, 305768840, '6c82af1bb96955970f0ff50884bcbd75f200222414dc136076ada667bf4628d1'),
    'icudtl.dat': (0o100644, 10467680, '5070de99fbd8a48378543511fb7a072f85bf36f94b4f4e1d420d54be1435d6f1'),
    'headless_lib_data.pak': (0o100644, 740695, '67c0deaef5dac36c9bea8eb11d4836824d0fc7163bc51b4df4d1c52d0fbcfdd7'),
    'vk_swiftshader_icd.json': (0o100644, 107, 'c9eef28b6b984fec220ef0abfecc40b502d46946706e47bfe97707027cb818bd'),
    'headless_command_resources.pak': (0o100644, 2923, '30492fa7b28eb3a646b91a00d060741c58052900ec783fbd178660a39c3b77a2'),
    'libvk_swiftshader.so': (0o100755, 6291728, 'ebd1de03529341b8298b24cb12daae94036bc1c145df6c7d8c61dc988aae0e5e'),
    'libEGL.so': (0o100755, 353136, '36bbedb16eef9425b702c4325362b63a2ed31735c342d68aa6ed1a57284dbbf8'),
    'libvulkan.so.1': (0o100755, 759088, '4196730a533313e1f93b6aade4269fa325f7ae98f41434ec4fb215f150cc75a6'),
    'libGLESv2.so': (0o100755, 9022824, '602e78cc86c71f68d7f78bae64b48d950492c2e4dbe100a5ab12f514b5e63504'),
}
# Chromium.defaultArgs({headless:true,chromiumSandbox:true},false,'__PROFILE__')
# invoked directly from the locked Playwright module, without a test launch.
ARGS = '85e39e79f97c58e7fd626740531a0872cd367f02358e687b0601346f30c6896b'
ROLE = 1650

def _need(b):
    if not b:
        raise ValueError('PRIVATE_BROWSER_UNPROVEN')

def _sha(b):
    return hashlib.sha256(b).hexdigest()

def _time(deadline):
    left = deadline - time.monotonic()
    _need(0 < left <= 480)
    return left

def _dir(path, modes):
    s = path.lstat()
    _need(path.is_absolute() and path.resolve() == path and stat.S_ISDIR(s.st_mode)
          and s.st_uid == os.getuid() and stat.S_IMODE(s.st_mode) in modes)
    return (s.st_dev, s.st_ino)

def _members(data):
    _need(type(data) is bytes and len(data) == SIZE and _sha(data) == SHA)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        rows = archive.infolist()
        _need(len(rows) == 12 and not archive.comment and rows[0].is_dir()
              and rows[0].filename == 'chrome-linux/' and rows[0].file_size == 0
              and (rows[0].external_attr >> 16) == 0o40775)
        _need([x.filename for x in rows[1:]] == ['chrome-linux/' + k for k in FILES])
        for x, (name, (mode, size, digest)) in zip(rows[1:], FILES.items(), strict=True):
            _need(x.file_size == size and (x.external_attr >> 16) == mode
                  and stat.S_ISREG(mode) and not x.flag_bits & 1 and x.orig_filename == x.filename)
            yield name, archive.open(x), size, digest

def _copy(path, stream, size, digest, deadline):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_RDWR | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    with os.fdopen(fd, 'w+b') as out:
        h = hashlib.sha256()
        while True:
            _time(deadline)
            data = stream.read(1024 * 1024)
            if not data:
                break
            _need(out.write(data) == len(data) and out.tell() <= size)
            h.update(data)
        _need(out.tell() == size and h.hexdigest() == digest)
        out.flush()
        _need(os.path.samestat(os.fstat(fd), path.lstat()) and os.fstat(fd).st_nlink == 1)
        # Only the approved new executable is directly launchable.
        os.fchmod(fd, 0o555 if path.name == 'headless_shell' else 0o444)
        os.fsync(fd)

def _file_id(path, digest=False):
    mode, size, expected = FILES[path.name]
    s = path.lstat()
    _need(path == path.resolve() and s.st_uid == os.getuid() and s.st_nlink == 1
          and stat.S_ISREG(s.st_mode) and s.st_size == size
          and stat.S_IMODE(s.st_mode) == (0o555 if path.name == 'headless_shell' else 0o444))
    if digest:
        fd = os.open(path, os.O_CLOEXEC | os.O_NOFOLLOW | os.O_RDONLY)
        with os.fdopen(fd, 'rb') as f:
            _need(os.path.samestat(s, os.fstat(fd)) and hashlib.file_digest(f, 'sha256').hexdigest() == expected
                  and os.path.samestat(s, os.fstat(fd)) and s.st_ctime_ns == os.fstat(fd).st_ctime_ns)
    return (s.st_dev, s.st_ino, s.st_size, s.st_ctime_ns, s.st_mtime_ns)

def _identity(root, digest=False):
    pins = []
    for path, names in ((root, (FOLDER,)), (root/FOLDER, ('chrome-linux',)), (root/FOLDER/'chrome-linux', FILES)):
        pins.append(_dir(path, (0o755,)))
        _need(set(os.listdir(path)) == set(names))
    for k in FILES:
        pins.append(_file_id(root/FOLDER/'chrome-linux'/k, digest))
    _need(len(set(x[:2] for x in pins)) == 14)
    return tuple(pins)

class Browser(NamedTuple):
    path: Path
    exe: Path
    pins: tuple
    def check(self):
        _need(self.path.name == 'browsers' and self.exe == self.path/FOLDER/'chrome-linux/headless_shell'
              and self.pins == _identity(self.path))
        return True

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def _stage(stage):
    _need(stage.parent == Path('/tmp') and re.fullmatch('scale07-[a-f0-9]{24}', stage.name)
          and not os.statvfs(stage).f_flag & os.ST_NOEXEC)
    return _dir(stage, (0o711,))

def _install(stage, data, deadline):
    owner = _stage(stage)
    root = stage/'browsers'
    dirs = (root, root/FOLDER, root/FOLDER/'chrome-linux')
    _need(not os.path.lexists(root) and _sha(data) == SHA and len(data) == SIZE)
    # Private until the last byte has been checked and all writers closed.
    inodes = []
    for path in dirs:
        path.mkdir(mode=0o700)
        inodes.append(_dir(path, (0o700,)))
    for name, stream, size, checksum in _members(data):
        with stream:
            _copy(dirs[-1]/name, stream, size, checksum, deadline)
    for path, pin in reversed(list(zip(dirs, inodes, strict=True))):
        _need(_dir(path, (0o700,)) == pin)
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        try:
            _need(os.path.samestat(os.fstat(fd), path.lstat()))
            os.fchmod(fd, 0o755)
            os.fsync(fd)
        finally:
            os.close(fd)
    item = Browser(root, dirs[-1]/'headless_shell', _identity(root, True))
    _need(item.check() and _stage(stage) == owner)
    _time(deadline)
    return item

def prepare(stage, deadline):
    # Stage belongs to the supervising parent and is removed with that parent's
    # proven disposable tree on all exits, including partial preparation.
    _need(sys.flags.isolated and sys.dont_write_bytecode and sys.version_info[:3] == (3,12,16)
          and 0 < os.getuid() == os.geteuid() and os.environ.get('GITHUB_ACTIONS') == 'true'
          and os.environ.get('GITHUB_REPOSITORY') == 'Arthur200014/testing-hosting'
          and os.environ.get('ImageVersion') == '20261207.385.1'
          and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
          and os.environ.get('GITHUB_RUN_ATTEMPT') == '1')
    _stage(stage)
    _need(not os.path.lexists(stage/'browsers'))
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
    req = urllib.request.Request(URL, headers={'Accept-Encoding':'identity'})
    with client.open(req, timeout=min(90., _time(deadline))) as r:
        _need(r.status == 200 and r.geturl() == URL and not r.headers.get('Content-Encoding'))
        data = r.read(SIZE + 1)
    _time(deadline)
    return _install(stage, data, deadline)

def _args(raw, exe, tmpdir):
    _need(type(raw) is bytes and 0 < len(raw) < 16384 and raw.endswith(b'\0'))
    # Chromium 141.0.7390.37 content/app/content_main.cc invokes
    # base/process/set_process_title.cc, replacing NUL separators with
    # literal spaces on Linux. None of these pinned arguments contains a
    # space. Only the exact original vector or its exact title is valid.
    fields = raw[:-1].decode('ascii')
    args = fields.split('\0' if '\0' in fields else ' ')
    _need(len(args) == 40 and args[0] == str(exe) and args[-3].startswith('--user-data-dir='))
    profile = Path(args[-3].split('=',1)[1])
    _need(profile.parent == tmpdir and re.fullmatch('playwright_chromiumdev_profile-[A-Za-z0-9]{6}', profile.name)
          and args[-3] == '--user-data-dir=' + str(profile))
    args[-3] = '--user-data-dir=__PROFILE__'
    _need(_sha(json.dumps(args[1:], separators=(',',':')).encode('ascii')) == ARGS)
    return profile

def _alive(pid, fd):
    poll = select.poll()
    poll.register(fd, select.POLLIN)
    _need(not poll.poll(0) and os.readlink('/proc/self/fd/'+str(fd)) == 'anon_inode:[pidfd]')
    ids = Path('/proc/self/fdinfo',str(fd)).read_text().splitlines()
    _need([s.split()[1] for s in ids if s.startswith('Pid:')] == [str(pid)])

def observe_child(root, tmpdir, worker_pid, pid, pidfd):
    """Call only for the already-owned Node process's direct browser child.
    The inner monitor retains pidfd and compares this return value on subsequent
    observations. Ordinary access denial is fatal; renderer descendants need
    not share the parent browser's namespaces. No PID signal or process launch.
    """
    _need(os.getuid() == os.geteuid() == 0 and type(pid) == type(worker_pid) == int and pid > 1 and worker_pid > 1)
    _alive(pid, pidfd)
    c = Path('/proc',str(pid))
    parent = Path('/proc',str(worker_pid))
    ids = {x.split(':',1)[0]:x.split()[1:] for x in (c/'status').read_text().splitlines() if ':' in x}
    _need(ids['PPid'] == [str(worker_pid)] and ids['Uid'] == ids['Gid'] == [str(ROLE)]*4
          and ids['Groups'] in ([], [str(ROLE)])
          and all(int(ids[k][0],16) == 0 for k in ('CapAmb','CapPrm','CapInh','CapEff')))
    for kind in ('net','pid','user','mnt'):
        _need((c/'ns'/kind).samefile(parent/'ns'/kind)
              and (c/'ns'/kind).samefile(Path('/proc/self/ns',kind)))
    exe = root/FOLDER/'chrome-linux/headless_shell'
    _need(_stage(root.parent) and _dir(root, (0o755,)) and root.name == 'browsers'
          and tmpdir == root.parent/'worker-tmp')
    key = _file_id(exe)
    _need((c/'exe').samefile(exe))
    with (c/'cmdline').open('rb') as f:
        profile = _args(f.read(16384), exe, tmpdir)
    s = profile.lstat()
    _need(profile.resolve() == profile and s.st_uid == s.st_gid == ROLE
          and stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode) == 0o700)
    _alive(pid, pidfd)
    return (pid, key, s.st_dev, s.st_ino)
