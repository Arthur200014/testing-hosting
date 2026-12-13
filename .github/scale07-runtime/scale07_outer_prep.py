"""Preparation-only boundary for one reviewed and disposable Jammy job.

No execution of launcher, inner supervisor, Docker, JS, browser or application.
Issuer and worker admissions are separate. A missing inner digest prevents even
a package download. The only possible retirement here is the original pinned
owner envelope AFTER an independent, successful mapped-data disposal and an
observed, clean launcher shutdown, or unused fresh preparation before handoff.
"""
from pathlib import Path
from contextlib import contextmanager, ExitStack
from types import ModuleType
import hashlib
import os
import re
import stat
import tempfile
import time

import scale07_private_monitor as monitor
import scale07_retire as retire

HOME = Path('/home/runner/work/testing-hosting/testing-hosting')
BASE = '8ce5bd28201f288f7f936e517b1ab939a4593ce3f2a069c5028e49f95dd7c90d'
# No stand-in issuer or import by caller-selected path. Replace only on review.
INNER_SHA = '486d9c486e9a0ee9858db3f13f44359921d60491018ac29f9a5c25b2d58b7e55'
SCRIPT = '5a4fcf228be8e5d2fd6c0676c858372a2afb95144675d02f215301272c344f65'
KIT = 'f967cf8587454a60f0a6fcfbf48b935dbfcf31baefc0ab60c41792d54d92a91e'
DEB = '58851cc39274c8528b898c80789a93b230343e87994d4acfe02feee42d4b2252'
PATH = '/usr/bin:/bin:/usr/sbin:/sbin'
PYTHON = '/usr/bin/python3'
# Explicit cgroupfs is supported, not a request for the internal driver
# 'none'. This file belongs solely to the pinned one-job rootless daemon.
DAEMON_CONFIG = b'{"group":"0","exec-opts":["native.cgroupdriver=cgroupfs"]}'
CONFIG_SHA = '9adcda8bfadb0b8c3850ea7b54493dc049e488628c7720398865130fd8d6f7ad'
KEYS = {'home','runtime','config','gpg','bin'}
FILES = {'docker.asc','docker.gpg','extras.deb','InRelease','Release'}
LOGS = ('image.jsonl','paired.jsonl')
VOLATILE = {'kit','exec'}
DIRECTORY = os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_RDONLY


def _need(cond):
    if not cond:
        raise RuntimeError('OUTER_SCOPE_UNPROVEN')


def _valid(t):
    _need(type(t) is float and 0<t-time.monotonic()<=1080)


def _own(s):
    _need(s.st_uid==os.getuid()==os.geteuid()>0 and s.st_gid==os.getgid()==os.getegid()>0
          and s.st_nlink>0 and not s.st_mode&0o7022)
    return s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid


def _file(p,pin,mode,cap=1<<20):
    def info(s):
        _need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<=cap
              and (mode is None or stat.S_IMODE(s.st_mode)==mode))
        return _own(s),s.st_size,s.st_ctime_ns,s.st_mtime_ns
    _need(p.resolve()==p)
    mark = info(p.lstat())
    with os.fdopen(os.open(p,os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK|os.O_RDONLY),'rb') as f:
        _need(info(os.fstat(f.fileno()))==mark)
        _need(hashlib.sha256(f.read(cap+1)).hexdigest()==pin and info(os.fstat(f.fileno()))==mark==info(p.lstat()))
    return mark


def _scope(net,cwd,deadline):
    _need(type(INNER_SHA) is str and re.fullmatch('[a-f0-9]{64}',INNER_SHA)
          and len(set(INNER_SHA))>1 and type(net) is ModuleType)
    _valid(deadline)
    _need(os.getuid()>0 and Path.cwd()==cwd==cwd.resolve()
          and re.fullmatch('/tmp/s7-[a-z0-9_]{8}',str(cwd)) and stat.S_IMODE(cwd.stat().st_mode)==0o700)
    _own(cwd.stat())
    _need(os.environ.get('GITHUB_WORKSPACE')==str(HOME) and HOME.resolve()==HOME
          and os.environ.get('GITHUB_REPOSITORY')=='Arthur200014/testing-hosting'
          and os.environ.get('GITHUB_EVENT_NAME')=='push' and os.environ.get('GITHUB_JOB')=='observe-once'
          and os.environ.get('GITHUB_REF')=='refs/heads/ci/scale07-capsule-once-1e313d50-20261213-v13'
          and os.environ.get('ImageVersion')=='20261207.385.1')
    s=HOME.stat()
    _need(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and not s.st_mode&0o022
          and not os.statvfs(HOME).f_flag&os.ST_NOEXEC)
    mask=int(next(l.split()[1] for l in Path('/proc/self/status').read_text().splitlines() if l.startswith('Umask:')),8)
    _need(mask==0o077)
    d = cwd/'repo/.github/scale07-runtime'
    _need(Path(__file__)==d/'scale07_outer_prep.py' and Path(net.__file__)==d/'scale07-private-network.py'
          and net.PATH==PATH)
    _file(d/'scale07-private-network.py',BASE,None)
    here=d/'scale07-inner.py'
    return here,_file(here,INNER_SHA,None)


def _spec(root,inner):
    launcher=str(root/'bin/dockerd-rootless.sh')
    argv=(launcher,'-I','-B',str(inner),*monitor._args(root)[1:])
    env=dict(PATH=str(root/'bin')+':'+PATH, LANG='C', HOME=str(root/'home'),
             XDG_RUNTIME_DIR=str(root/'runtime'), TMPDIR=str(root/'runtime'),
             XDG_CONFIG_HOME=str(root/'config'), DOCKERD=PYTHON,
             DOCKERD_ROOTLESS_ROOTLESSKIT_STATE_DIR=str(root/'kit'),
             DOCKERD_ROOTLESS_ROOTLESSKIT_NET='none', DOCKERD_ROOTLESS_ROOTLESSKIT_PORT_DRIVER='none',
             DOCKERD_ROOTLESS_ROOTLESSKIT_FLAGS='--pidns', DOCKERD_ROOTLESS_ROOTLESSKIT_DISABLE_HOST_LOOPBACK='true')
    _need(len(argv)==19 and argv[4:6]==('--rootless','--config-file='+str(root/'config/daemon.json'))
          and not any(arg.startswith(('--config-file','--exec-opt')) for arg in argv[6:])
          and argv[6]=='--host=unix://'+str(root/'engine.sock')
          and argv[-1]=='--userland-proxy-path='+monitor.PROXY)
    return argv,env


class _Envelope(retire._Census):
    """Narrower than inner disposal: only ordinary owner dirs and regular files."""
    def _mode(self,st):
        super()._mode(st)
        _need(st.st_uid==os.getuid() and st.st_gid==os.getgid()
              and (stat.S_ISDIR(st.st_mode) or stat.S_ISREG(st.st_mode) and st.st_nlink==1)
              and not st.st_mode&0o7000)


class OuterRoot:
    def __init__(self,stack,net,deadline,inner,inner_pin):
        _need(type(INNER_SHA) is str and re.fullmatch('[a-f0-9]{64}',INNER_SHA)
              and type(net) is ModuleType and inner==Path(__file__).with_name('scale07-inner.py')
              and _file(inner,INNER_SHA,None)==inner_pin)
        self._owner=os.getpid()
        self._net=net
        self._end=deadline
        self._stack=stack
        self._inner,self._inner_pin=inner,inner_pin
        self._held={}
        self._issued=self._spent=self._ready=False
        self.daemon=None
        self.retired=False
        self.report={}
        self._parent=self._hold(os.open(HOME,DIRECTORY))
        self._ppin=monitor._pin(self._parent)
        _need(Path.cwd()==HOME and os.path.samestat(HOME.stat(),os.fstat(self._parent)))
        self.root=Path(tempfile.mkdtemp(prefix='scale07-',dir=HOME))
        self.fd=self._hold(os.open(self.root.name,DIRECTORY,dir_fd=self._parent))
        self._pin=monitor._pin(self.fd)
        self._base()
        _need(not os.listdir(self.fd) and self._pin[2]==self._ppin[2]
              and all(len(os.fsencode(self.root/'exec/containerd'/n))<=107
                      for n in ('containerd-debug.sock','containerd.sock.ttrpc')))
        self.argv,self.env=_spec(self.root,inner)

    def _hold(self,fd):
        self._stack.callback(os.close,fd)
        _need(fd>2 and not os.get_inheritable(fd))
        return fd

    def _base(self):
        _valid(self._end)
        _need(os.getpid()==self._owner and Path.cwd()==HOME==self.root.parent
              and self.root.resolve()==self.root and re.fullmatch('scale07-[a-z0-9_]{8}',self.root.name)
              and os.path.samestat(HOME.stat(),os.fstat(self._parent))
              and monitor._pin(self._parent)==self._ppin and monitor._pin(self.fd)==self._pin)
        s=os.fstat(self.fd)
        _need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700
              and _own(s)==_own(retire._stat(self._parent,self.root.name)))
        retire._mounts((self.root,))

    def _remember(self,name,fd=None):
        _need(name not in self._held and name in KEYS|FILES|VOLATILE|set(LOGS))
        kind=stat.S_ISDIR if name in KEYS|VOLATILE else stat.S_ISREG
        if fd is None:
            fd=self._hold(os.open(name,DIRECTORY if kind==stat.S_ISDIR else retire.POINT,dir_fd=self.fd))
        else:
            _need(name in LOGS)
            fd=self._hold(os.dup(fd))
        s=os.fstat(fd)
        _need(kind(s.st_mode) and _own(s)==_own(retire._stat(self.fd,name)) and monitor._pin(fd)[2]==self._pin[2])
        self._held[name]=(fd,monitor._pin(fd),_own(s))

    def _check_entries(self,after=False):
        self._base()
        seen=set(os.listdir(self.fd))
        for name,(fd,pin,mark) in self._held.items():
            _need(monitor._pin(fd)==pin)
            s=os.fstat(fd)
            if name in VOLATILE and after and not s.st_nlink:
                _need(name not in seen)
                continue
            _need(name in seen and _own(retire._stat(self.fd,name))==_own(s)==mark)
        _need(seen<=set(self._held))
        _need(set(os.listdir(self.root/'bin'))=={'dockerd-rootless.sh','rootlesskit'})
        return self._signed()==self._signed_pins

    def _signed(self):
        return (_file(self.root/'bin/dockerd-rootless.sh',SCRIPT,0o500),
                _file(self.root/'bin/rootlesskit',KIT,0o500,32<<20),
                _file(self.root/'extras.deb',DEB,0o600,6091998),
                _file(self.root/'config/daemon.json',CONFIG_SHA,0o600,58))

    def _prepare(self):
        root=self.root
        for name in ('home','runtime','config'):
            os.mkdir(name,0o700,dir_fd=self.fd)
            self._remember(name)
        with (root/'config/daemon.json').open('xb') as f:
            _need(f.write(DAEMON_CONFIG)==58)
        package={}
        launcher,path=self._net.prepare_official_extras(root,package)
        _need(package==dict.fromkeys(('key','release','index','package','extraction'),'PASS')
              and launcher==self.argv[0] and path==self.env['PATH'])
        self.report['package']=package
        for name in sorted((KEYS|FILES)-set(self._held)):
            self._remember(name)
        self._signed_pins=self._signed()
        _need(self._check_entries())
        self._ready=True

    def launch_spec(self):
        _need(not self._issued and not self._spent and self._ready and self._check_entries()
              and _spec(self.root,self._inner)==(self.argv,self.env)
              and _file(self._inner,INNER_SHA,None)==self._inner_pin)
        _need(self._net.trusted_system('python3','INTERPRETER_UNPROVEN')==str(Path(PYTHON).resolve()))
        for path,digest in ((monitor.DOCKER,monitor.DOCKER_SHA),(monitor.PROXY,monitor.PROXY_SHA)):
            monitor._binary(path,digest)
        self._issued=True
        return self.argv,dict(self.env)

    def bind_daemon(self,daemon):
        self._base()
        _need(self.daemon is None and self._issued and not self._spent and type(daemon) is monitor.PinnedDaemon
              and daemon.root==self.root and daemon.net is self._net and daemon.check()
              and daemon.root_id[:2]==self._pin[:2])
        for name in sorted(VOLATILE):self._remember(name)
        self.daemon=daemon
        return True

    def bind_journals(self,primary,paired):
        self._base()
        _need(self.daemon is not None and self.daemon.check() and not self._spent
              and type(paired) is monitor.Journal and not set(LOGS).intersection(self._held))
        for name,j in zip(LOGS,(primary,paired),strict=True):
            j.check()
            _need(monitor._pin(j.parent)==self._pin and stat.S_IMODE(os.fstat(j.log).st_mode)==0o600)
            self._remember(name,j.log)
        return True

    def _erase(self):
        self._base()
        _need(not self._spent)
        self._spent=True
        census=_Envelope(self.fd,self._end)
        self._base()
        total=census.empty(self.fd)
        _need(all(not os.fstat(fd).st_nlink for fd,_,_ in self._held.values()))
        retire._remove_empty(self._parent,self.root.name,self.fd)
        _need(monitor._pin(self.fd)==self._pin and not os.fstat(self.fd).st_nlink
              and not os.path.lexists(self.root))
        self.retired=True
        return total

    def _unused(self):
        # Before any launcher handoff there can be no data, sockets, daemon or logs.
        self._base()
        _need(not self._issued and self.daemon is None and not self._spent
              and set(os.listdir(self.fd))<=KEYS|FILES)
        if self._ready:_need(self._check_entries())
        else:
            for name,(fd,pin,mark) in self._held.items():
                _need(monitor._pin(fd)==pin and _own(retire._stat(self.fd,name))==_own(os.fstat(fd))==mark)
        return self._erase()

    def retire(self,daemon,outside):
        self._base()
        _need(self._issued and not self._spent and self.daemon is daemon and type(daemon) is monitor.PinnedDaemon
              and daemon.stopped is True and daemon.sent is True and daemon.launcher.poll()==0
              and type(outside) is retire.Outside and outside.daemon is daemon and outside.spent
              and monitor._pin(outside.root)==self._pin and not os.fstat(outside.fd).st_nlink
              and outside.stage.disposed()['stageRootGone'] is True
              and set(self._held)==KEYS|FILES|VOLATILE|set(LOGS)
              and monitor._process_exited(daemon.launchfd) and not os.fstat(daemon.sockfd).st_nlink
              and all(monitor._process_exited(fd) for _,fd,_ in daemon.pins)
              and self._check_entries(after=True))
        n=self._erase()
        _need(not os.fstat(outside.root).st_nlink)
        return dict(launcherEntries=n,launcherRootGone=True,wholeState='NOT_PROVEN')


@contextmanager
def prepare(net,deadline):
    """Call from the approved single process *before* any launcher action.
    Hold this context until monitor.prove_unlinked(). Scope owner must call
    launch_spec exactly once before creating any process. No implicit retry.
    """
    initial=Path.cwd()
    entry,mark=_scope(net,initial,deadline)
    with ExitStack() as stack:
        old=os.open(initial,DIRECTORY)
        stack.callback(os.close,old)
        stack.callback(os.fchdir,old)
        os.chdir(HOME)
        prereq={}
        _need(net.prepared_prerequisites(prereq)==monitor.DOCKER)
        _need(prereq==dict.fromkeys(('runner','image','uidHelper','gidHelper','uidRange','gidRange',
                                    'helperPolicy','userNamespace','compose','engine'),'PASS'))
        owner=OuterRoot(stack,net,deadline,entry,mark)
        owner.report['prerequisites']=prereq
        try:
            owner._prepare()
            yield owner
        finally:
            if not owner._issued and not owner._spent:owner._unused()
            elif not owner.retired:raise RuntimeError('OUTER_STATE_UNPROVEN')
