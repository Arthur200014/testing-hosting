"""Fixed binary distribution from the existing v6 build. No downloader or runner.

The only accepted bundle is the version measured on source 1e313d50, npm ci
offline lock, Node 24.24.0, worker a54a8f3 + three reviewed JS changes and a62b7870/27f6ec06 entry wrappers.
A verified digest describes the content only; monitor lifetime, staging rights
and cleanup must independently be authorized in the supervised private job.
"""
from array import array
from contextlib import contextmanager
import fcntl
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
from typing import NamedTuple
from scale07_lease_channel import _alive

LIMIT = 512 << 20
SEALS = fcntl.F_SEAL_WRITE | fcntl.F_SEAL_GROW | fcntl.F_SEAL_SHRINK | fcntl.F_SEAL_SEAL
MAGIC = b'SCALE07-WORKER-V1\n'
SNAP_SIZE = 7806008
SNAP_SHA = '98d1ee4970218e5219de71de437e88caf032320b3bbb60a28b6dfd063629710b'
SIZE = 387857689
DIGEST = 'sha256:316aaff2af6dc34da76cfa572664f2f7b931c6e45e754687e4eabb7248a737bb'
NODE = 'node/bin/node'
NODE_SHA = '33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f'
NPM = 'worker/platform/board-prototype/node_modules/'
ESBUILD = NPM+'@esbuild/linux-x64/bin/esbuild'
ROLLUP = NPM+'@rollup/rollup-linux-x64-gnu/rollup.linux-x64-gnu.node'
NPM_SHA = '1f8f46bd6f1d24318efc5f392cbb08389648cc4746259f6e23604545c42de636'
APP = {
    "worker/platform/board-prototype/FONT_NOTICES.txt": "d46ab6a4f403c69e20df65d311e7dab2a074e67b3b1a482b4450438f6129e13d",
    "worker/platform/board-prototype/THIRD_PARTY_NOTICES.txt": "87ac483c81c70fe8df3124d46322cd927afa6571adf6bc31cb9cbcd6f3b72cd9",
    "worker/platform/board-prototype/browser-probes.mjs": "78a5c79adba994f75ec004dc5e3bd5c777a6dc46194782a115eea761ff142915",
    "worker/platform/board-prototype/editor/board-shell-model.mjs": "a945e10270d382c73d411ab15c9777a27fb758ac0ada5a4790b99f0612471159",
    "worker/platform/board-prototype/editor/board-shell.css": "f4fd3b0847fed482ebb1879c349cbd908fd600d9a4d6bdd12f337ea5391296bf",
    "worker/platform/board-prototype/editor/board-shell.jsx": "16a4d8fba4c6c6eb6d019dbbabc5b06772a23671f37734ed476fd7280ccc4a6c",
    "worker/platform/board-prototype/editor/hosted-no-legacy.mjs": "b4cdf9434124cfea884a11990a476b95a0d5dd2a17b6b0803ed4b8467c1351a1",
    "worker/platform/board-prototype/editor/index.html": "60da46d3f1601b5e536eae076402460e5aa2356ed52e340f34bebfd36bf53da4",
    "worker/platform/board-prototype/editor/main.jsx": "1c1f1919f8ce54a48d2147eeb064c4215d3c3005541e81ec90950172dffd9ff1",
    "worker/platform/board-prototype/editor/reconcile.mjs": "fbb74fc3cd1d906f8dd576420492229d42b2e31da3ed7fd2ff12e316fbdacef2",
    "worker/platform/board-prototype/editor/room-route.mjs": "fc0ef6ee1ee6d8a79633183dcade656016d73e151bd96c134ce0ccd63b39bb29",
    "worker/platform/board-prototype/editor/scene-client.mjs": "f468aacbf392451a4a058ecd62776beb610177d2896a5888e82caf044a317cb3",
    "worker/platform/board-prototype/editor/signalr-transport.mjs": "00691d459946934c281b2b2f426afbcebf76839393fda1aafaf3d94db63dda72",
    "worker/platform/board-prototype/editor/transient-preview.mjs": "95d93efc986d7f3eacd4e7aa07eb60ce62afa95eb91413f08d3975db34e04ddf",
    "worker/platform/board-prototype/files.mjs": "d4309c171a51e78f38303c5da52fc80da2400f1b2219054f25a104ead6f3f62b",
    "worker/platform/board-prototype/package-lock.json": "f69c4b5a8934c3dfabd796f0f1df312e299b18eda87ff6daf5dff494624484a4",
    "worker/platform/board-prototype/package.json": "e44ae5de2293a8a6a06bc65daac04b836d417f9b16e32c8e196f18d7235f935a",
    "worker/platform/board-prototype/postgres.mjs": "33bcf1a1552bff9ef97db5e326866386eced0c1f257eb7641aedc0978c5d7c32",
    "worker/platform/board-prototype/scale06-connection-budget-plan.mjs": "07ebf73ff3be93e93f4e8edb893a2d2c0d2228359866f99787110079a8321d15",
    "worker/platform/board-prototype/scale06-ink-evidence.mjs": "84e115eb2a374e56fba1ac0233ada35ef2556e26bfa92cbf537e3d40aba04b90",
    "worker/platform/board-prototype/scale07-socket-interruption.mjs": "d322e9722d37f86cc9556186dd4f83ae0ea7c980b060f92463095a1397c4c451",
    "worker/platform/board-prototype/scale07-socket-roles.mjs": "f3ad1299e5305884758636f6d3b715c33341a6adb5c48d84a7f7dea4d970cb84",
    "worker/platform/board-prototype/scale07-two-room-criterion.mjs": "859ed70e5d40725ac0aef1c2a896bb1bcdedf5e639063cc9b7a2ceccf2b9cb02",
    "worker/platform/board-prototype/scale07-two-room-driver.mjs": "87dcc14b0f90944b2f99b302e0015568f741eb86ce7a93e108f6250d16595173",
    "worker/platform/board-prototype/scale07-two-room-inputs.mjs": "9b35ae3a71ce7876249e6bcd363e6d2cc6e3cf618e8d71a1f3073285f76bb898",
    "worker/platform/lesson-board-ui.mjs": "9e7c5fe094305b8783d343050a357a6c107b85a0f7f14b7788a1e5f77faba6a4",
    "worker/platform/scripts/scale07-compose-adapter.mjs": "8c735fcceafc0a6a12cd36341eb7256bda5b5e5119701295600515cbaf700d4c",
    "worker/platform/scripts/scale07-compose-diagnostics.mjs": "c7285436a1d12ace974bb347e1f9d5e3ac8c74913176d738bec24b696bbccf88",
    "worker/platform/scripts/scale07-db-engine.mjs": "b4e7dc920f076a843f6f0ddb0662aa65ea7bfa961949471b8c4387fed7513fa2",
    "worker/platform/scripts/scale07-db-only.mjs": "a2fe0cb8232a3da70933707ff430727a8994811db12a14ac6c44e9e2ee1085c6",
    "worker/platform/scripts/scale07-endpoint-policy.mjs": "8c1efc9d707c912d9024026fafc40c1d930dd45360a0800a7f15bed3b07e9da7",
    "worker/platform/scripts/scale07-lease-channel.mjs": "6abe073e8b74926ec7044cb7e960254903aea088722f97b22ffb56028286a35b",
    "worker/platform/scripts/scale07-ownership.mjs": "9428d98dd730e0f4c209402c83cdc37cf63341cd7ef050f688946a3512d81569",
    "worker/platform/scripts/scale07-pre-api-budget.mjs": "da98e37fdea03773cb9781a7bd82f32ca8519cdfa453bc06f2b0d8a4f2913bb2",
    "worker/platform/scripts/scale07-private-admission.mjs": "2356f00375bb8dcdfdf0b05740b29032283f99f221028cec1217288695a65838",
    "worker/platform/scripts/scale07-runtime-evidence.mjs": "f04e7b047e3bd731a8bc39eb8ba759a0acb84b53696e53fdf993599f912f705b",
    "worker/platform/scripts/scale07-two-instance-offline.mjs": "b480b84fd1d2df813dceb6bbf857cb6528ce2e8eef6ff560e3a9777313d86aa7",
    "worker/platform/scripts/scale07-worker-self.mjs": "3583622c651eb25b82adf0b85513b473d9e91def4581b9a2a2b65781da80bae5",
    "worker/platform/scripts/scale07-worker-services.mjs": "64384e90b961a7cd017f0984671998f512cfa3037ca62d06d50ffc77991e8e08",
    "worker/scale07-worker-entry.py": "a62b787048fba7942ca12c71611c1334076f15c6e7b33e2ed4333ef5b9cd5104",
    "worker/scale07-admin-entry.py": "27f6ec062f36743487b4e5ab1b3b800b2c1d780d4f708cee63b97d0781ec2e1e",
    "worker/scale07-admin-source.py": "f1ef993c2d5a32189b43d3690c9cf31779e429cc3a5383201b6224c31e5093a9"
}


class WorkerHolder(NamedTuple):
    fd: int
    stamp: tuple
    digest: str


def _need(value):
    if not value:
        raise ValueError('WORKER_INPUT_UNPROVEN')


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _pin(holder):
    _need(type(holder) is WorkerHolder and holder.digest == DIGEST and type(holder.fd) is int
          and holder.fd > 2 and not os.get_inheritable(holder.fd)
          and type(holder.stamp) is tuple and len(holder.stamp)==3
          and all(type(n) is int and n>0 for n in holder.stamp) and holder.stamp[2]==SIZE<=LIMIT)
    s = os.fstat(holder.fd)
    _need(stat.S_ISREG(s.st_mode) and not s.st_nlink
          and (s.st_dev,s.st_ino,s.st_size)==holder.stamp
          and s.st_uid==os.getuid()==os.geteuid() and s.st_gid==os.getgid()==os.getegid()
          and fcntl.fcntl(holder.fd,fcntl.F_GET_SEALS)==SEALS)


def _verify(holder, deadline=None):
    _pin(holder)
    h = hashlib.sha256()
    for pos in range(0,SIZE,1<<20):
        if deadline is not None: _need(time.monotonic()<deadline)
        n = min(1<<20,SIZE-pos)
        b = os.pread(holder.fd,n,pos)
        _need(len(b)==n)
        h.update(b)
    _need('sha256:'+h.hexdigest()==DIGEST)
    _pin(holder)


def _read(p, cap=16<<20):
    def info(s):
        _need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()
              and 0<=s.st_size<=cap and not s.st_mode&0o7022)
        return s.st_dev,s.st_ino,s.st_size,s.st_ctime_ns,s.st_mtime_ns
    st = info(p.lstat())
    with os.fdopen(os.open(p,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        _need(info(os.fstat(f.fileno()))==st)
        data = f.read(cap+1)
        _need(len(data)==st[2] and info(os.fstat(f.fileno()))==info(p.lstat())==st)
    return data


def _snapshot(checkout, reviewed):
    path = reviewed/'scale07-source-snapshot.py'
    raw = _read(path)
    _need(_sha(raw)=='3d4e9149e79dee442cd06e4dca58aaa94de808515d5dc0cad562b4f977485e32')
    m = ModuleType('_scale07_seed_source')
    m.__file__ = str(path)
    exec(compile(raw,str(path),'exec'),vars(m))
    b = m.capture(checkout)
    _need(len(b)==SNAP_SIZE and _sha(b)==SNAP_SHA)
    return b


def _source_path(name,checkout,reviewed):
    _need(name in APP)
    app = name.removeprefix('worker/platform/')
    if name=='worker/scale07-admin-source.py':
        return reviewed/'scale07-admin-source.py'
    if (name in ('worker/scale07-worker-entry.py','worker/scale07-admin-entry.py') or app.startswith('scripts/') or
            app.startswith('board-prototype/') and app.count('/')==1 and app.endswith('.mjs')):
        return reviewed/name
    return checkout/'platform'/app


def _npm(root,checkout):
    board = root/'cabinet/board-prototype'
    nn = board/'node_modules'
    _need(nn.resolve()==nn)
    lock = _read(board/'package-lock.json')
    _need(lock==_read(checkout/'platform/board-prototype/package-lock.json')
          and _sha(lock)==APP['worker/platform/board-prototype/package-lock.json'])
    chosen = {k:m for k,m in json.loads(lock)['packages'].items() if k and all(
        a not in m or v in m[a] for a,v in [('os','linux'),('cpu','x64'),('libc','glibc')])}
    installed = json.loads(_read(nn/'.package-lock.json'))['packages']
    _need(len(installed)==316 and set(chosen)==set(installed)
          and len({m['integrity'] for m in chosen.values()})==298
          and all(installed[k][a]==m[a] for k,m in chosen.items() for a in ('integrity','resolved','version')))
    entries = []
    def error(_):
        raise ValueError('NPM_INVENTORY_UNPROVEN')
    for current, dirs, names in os.walk(nn,followlinks=False,onerror=error):
        d = Path(current)
        s = d.lstat()
        _need(stat.S_ISDIR(s.st_mode) and not s.st_mode&0o7022 and s.st_uid==os.getuid()
              and all(not (d/n).is_symlink() for n in dirs))
        if d.name=='.bin':
            _need(not dirs and all((d/n).is_symlink() for n in names))
            continue  # never resolve, copy or execute npm bin links
        for n in names:
            p = d/n
            if p==nn/'.package-lock.json': continue
            _need(not p.is_symlink())
            entries.append(str(p.relative_to(nn)))
    _need(len(entries)==15037)
    h = hashlib.sha256()
    size = 0
    for name in sorted(entries):
        b = _read(nn/name)
        size += len(b)
        h.update(name.encode('ascii')+b'\0'+hashlib.sha256(b).digest())
        yield NPM+name,b
    _need(size==250537011 and h.hexdigest()==NPM_SHA)


def _records(checkout,root,reviewed):
    node = root/NODE
    _need(node.resolve()==node and node.stat().st_mode&0o100)
    b = _read(node,126954960)
    _need(len(b)==126954960 and _sha(b)==NODE_SHA)
    yield NODE,b
    del b
    for name,pin in sorted(APP.items()):
        p = _source_path(name,checkout,reviewed)
        _need(p.resolve()==p)
        b = _read(p)
        _need(_sha(b)==pin)
        yield name,b
    yield from _npm(root,checkout)


def _path(name):
    _need(0<len(name)<182 and re.fullmatch('[A-Za-z0-9+_%@./() =,!#$~{}:-]+',name)
          and not set(name.split('/')).intersection({'','.','..','.bin','.git'})
          and (name in APP or name==NODE or name.startswith(NPM)))


@contextmanager
def fresh_worker(checkout,build_root):
    """Only during the bound fresh build, after verifying the v6 archive."""
    reviewed = checkout/'.github/scale07-runtime'
    _need(os.getuid()==os.geteuid()>0 and checkout==checkout.resolve()
          and build_root==build_root.resolve()==Path.cwd() and build_root.parent==checkout.parent
          and reviewed==reviewed.resolve() and Path(__file__)==reviewed/'scale07-worker-seed.py')
    snapshot = _snapshot(checkout,reviewed)
    with _seal(snapshot,_records(checkout,build_root,reviewed)) as holder:
        yield holder


@contextmanager
def _seal(snapshot,records):
    _need(type(snapshot) is bytes and len(snapshot)==SNAP_SIZE and _sha(snapshot)==SNAP_SHA)
    fd = os.memfd_create('scale07-worker',os.MFD_CLOEXEC|os.MFD_ALLOW_SEALING)
    try:
        os.fchmod(fd,0o600)
        h = hashlib.sha256()
        written = 0
        def put(b):
            nonlocal written
            written += len(b)
            _need(written<=SIZE)
            h.update(b)
            out = memoryview(b)
            while out:
                n = os.write(fd,out)
                _need(n>0)
                out = out[n:]
        put(MAGIC)
        put(snapshot)
        count = 0
        for name,b in records:
            _path(name)
            put(struct.pack('!HI',len(name),len(b)))
            put(name.encode('ascii'))
            put(b)
            count += 1
        _need(count==15080 and written==SIZE and 'sha256:'+h.hexdigest()==DIGEST)
        fcntl.fcntl(fd,fcntl.F_ADD_SEALS,SEALS)
        _need(os.lseek(fd,0,os.SEEK_SET)==0)
        s = os.fstat(fd)
        holder = WorkerHolder(fd,(s.st_dev,s.st_ino,s.st_size),DIGEST)
        _verify(holder)
        yield holder
        _pin(holder)
    finally:
        os.close(fd)


def _socket(channel,deadline,receiving=False):
    rem = deadline-time.monotonic()
    _need(0<rem<=1080 and channel.family==socket.AF_UNIX and channel.type==socket.SOCK_SEQPACKET
          and not channel.getsockname() and not channel.getpeername() and not channel.get_inheritable()
          and channel.getsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED)==int(receiving))
    channel.settimeout(min(rem,5))


def _packet(h):
    _pin(h)
    return json.dumps(dict(role='worker-v1',stamp=list(map(str,h.stamp)),digest=DIGEST),
                      separators=(',',':')).encode('ascii')


def send_worker(channel,holder,deadline,inner_pin):
    """Outer authenticated sender. The inner monitor creates this separate pair."""
    with channel:
        _socket(channel,deadline)
        pid,pfd = inner_pin
        _alive(pfd,pid)
        _need(os.getuid()>0 and channel.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12)
              ==struct.pack('3i',pid,os.getuid(),os.getgid()))
        packet = _packet(holder)
        _need(channel.sendmsg([packet],[(socket.SOL_SOCKET,socket.SCM_RIGHTS,array('i',[holder.fd]))])==len(packet))
        _alive(pfd,pid)
        channel.shutdown(socket.SHUT_WR)


@contextmanager
def receive_worker(channel,deadline,sender):
    """The channel and sender are bound by the authenticated monitor, not from
    the packet. A PID mapped to zero is never by itself an identity proof.
    No extra metadata or FD is accepted, even when the data digest matches.
    """
    received = []
    try:
        with channel:
            _socket(channel,deadline,True)
            raw,meta,flags,_ = channel.recvmsg(512,socket.CMSG_SPACE(12)+socket.CMSG_SPACE(253*4),
                                              socket.MSG_CMSG_CLOEXEC)
            for level,typ,data in meta:
                if level==socket.SOL_SOCKET and typ==socket.SCM_RIGHTS:
                    fs = array('i')
                    fs.frombytes(data)
                    received.extend(fs)
            _need(len(received)==1 and len(meta)==2 and raw and not flags&(socket.MSG_CTRUNC|socket.MSG_TRUNC)
                  and (socket.SOL_SOCKET,socket.SCM_CREDENTIALS,struct.pack('3i',*sender)) in meta)
            fd = received[0]
            s = os.fstat(fd)
            held = WorkerHolder(fd,(s.st_dev,s.st_ino,s.st_size),DIGEST)
            _need(raw==_packet(held))
            _verify(held,deadline)
        yield held
        _pin(held)
    finally:
        for fd in received:
            os.close(fd)


def _mapped():
    _need(os.getresuid()==os.getresgid()==(0,0,0) and os.getppid()==1 and os.getpid()>1)
    for k in ('uid_map','gid_map'):
        rows = [tuple(map(int,line.split())) for line in Path('/proc/self',k).read_text().splitlines()]
        _need(rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1
              and any(first>0 and ext>0 and first<=1650<first+n for first,ext,n in rows))


def source_snapshot(holder):
    _mapped()
    _pin(holder)
    _need(os.pread(holder.fd,len(MAGIC),0)==MAGIC)
    b = os.pread(holder.fd,SNAP_SIZE,len(MAGIC))
    _need(len(b)==SNAP_SIZE and _sha(b)==SNAP_SHA)
    return b


def _items(holder):
    _verify(holder)
    pos = 0
    def read(n):
        nonlocal pos
        _need(0<=n<=126954960 and pos+n<=SIZE)
        b = os.pread(holder.fd,n,pos)
        _need(len(b)==n)
        pos += n
        return b
    _need(read(len(MAGIC))==MAGIC and _sha(read(SNAP_SIZE))==SNAP_SHA)
    static = [NODE,*sorted(APP)]
    old = ''
    for i in range(15080):
        length,size = struct.unpack('!HI',read(6))
        _need(0<length<182)
        name = read(length).decode('ascii')
        _path(name)
        _need(name==static[i] if i<len(static) else name.startswith(NPM) and name>old)
        old = name if i>=len(static) else ''
        _need(size<=16<<20 if name!=NODE else size==126954960)
        b = read(size)
        if name in APP: _need(_sha(b)==APP[name])
        if name==NODE: _need(_sha(b)==NODE_SHA)
        yield name,b
    _need(pos==SIZE)
    _pin(holder)


def _id(p,kind,mode):
    s = p.lstat()
    _need(kind(s.st_mode) and stat.S_IMODE(s.st_mode)==mode
          and s.st_uid==os.getuid() and s.st_gid==os.getgid())
    if kind is stat.S_ISREG: _need(s.st_nlink==1)
    return s.st_dev,s.st_ino,s.st_mode,s.st_ctime_ns,s.st_mtime_ns,s.st_size


def _populate(holder,stage):
    """Only creates worker/ and node/; the supervisor owns both their disposal
    and any partial creation on error. No chown, tar extraction, link or npm scripts.
    """
    _need(stage.resolve()==stage and all(not os.path.lexists(stage/n) for n in ('node','worker')))
    start = _id(stage,stat.S_ISDIR,0o711)[:2]
    directories = {stage}
    files = {}
    for name,b in _items(holder):
        p = stage/name
        missing = []
        d = p.parent
        while d not in directories:
            missing.append(d)
            d = d.parent
        for d in reversed(missing):
            d.mkdir(mode=0o700)
            _id(d,stat.S_ISDIR,0o700)
            directories.add(d)
        mode = 0o755 if name in (NODE,ESBUILD) else 0o644
        with p.open('xb') as f:
            _need(f.write(b)==len(b))
            f.flush()
            os.fchmod(f.fileno(),mode)
        files[p] = (mode,_id(p,stat.S_ISREG,mode),_sha(b))
        del b
    _need(len(files)==15080 and stage/ESBUILD in files and stage/ROLLUP in files)
    directories.remove(stage)
    marks = {}
    for p in sorted(directories,key=lambda d:len(d.parts),reverse=True):
        _id(p,stat.S_ISDIR,0o700)
        p.chmod(0o755)
        marks[p] = _id(p,stat.S_ISDIR,0o755)

    def assert_graph():
        _need(stage.resolve()==stage and _id(stage,stat.S_ISDIR,0o711)[:2]==start)
        # Exact hierarchy: recorded inode/ctime per folder, plus every child
        # and a byte-for-byte rescan before the single role transition.
        seen = set()
        for d,ident in marks.items():
            _need(_id(d,stat.S_ISDIR,0o755)==ident)
            seen.update(d.iterdir())
        _need(seen==set(files)|(set(marks)-{stage/'node',stage/'worker'}))
        for p,(mode,ident,digest) in files.items():
            _need(_id(p,stat.S_ISREG,mode)==ident and _sha(_read(p,ident[-1]))==digest)
        return True
    return assert_graph


def materialize_worker(holder,stage):
    _mapped()
    _need(re.fullmatch('/tmp/scale07-[a-f0-9]{24}',str(stage))
          and not os.statvfs(stage).f_flag&os.ST_NOEXEC)
    return _populate(holder,stage)
