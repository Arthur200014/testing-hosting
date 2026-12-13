"""SCALE07 single-owner controller for the pinned, disposable Jammy job.

Only the catalog-checked bootstrap can assemble this module graph. No CLI,
daemon selection, context reuse, fallback, remote API or resource-by-name
deletion. The trust boundary is the approved controller vs the test clients,
not a claim to exclude the host operator. A failure is never admission.
"""
from contextlib import ExitStack, closing, contextmanager
from pathlib import Path
from types import ModuleType
import os
import re
import signal
import stat
import tomllib
import subprocess
import sys
import time

import scale07_lease_channel as channel
import scale07_admin_fd as admin_fd
import scale07_private_monitor as pins
import scale07_stage_pins as staging
import scale07_outer_prep as prep
import scale07_supervisor_bridge as bridge
import scale07_retire as retire
import scale07_browser_source as browser

SOURCE='1e313d50b17209f2ffce99834417bd0b56c8458b'
V6='f1aa13b2a52c5c0073c58d66913fec344f88e66e'
STOPS=(480,540,630,720,810,870,960,1080)
PHASES=('preparation','db','migration','a','b','ordinary','rooms','cleanup')
STEPS=('preparation','db','migration','a','a','b','b','ordinary','ordinary','rooms','rooms')
# Upper bounds for occupied client slots, NOT instantaneous TCP sockets.
# Two 12-slot pools + 3 direct slots per runtime, one PG observer or seed,
# one PG health probe, 20 reserve, 12 journal only once both web roles run.
# Admin and migration are serial, never concurrently with an online server.
BUDGET=(('dbOnly','migration',1,0),('beforeA','start-a',1,0),
        ('beforeA','start-a',1,0),('beforeB','start-b',2,0),
        ('beforeB','start-b',2,0),('journal','journal-setup',2,12),
        ('ordinary','ordinary',2,12))
_issued=None
def _need(ok):
    if not ok:raise RuntimeError('PRIVATE_OWNER_UNPROVEN')

def _require_rootless_profile(info):
    # Moby 28.0.4 maps explicit cgroupfs to 'none' only in rootless
    # mode. The exact four-role fixture requests no cgroup resources.
    security=info.get('SecurityOptions')
    _need(type(security) is list and 'name=rootless' in security)
    _need(info.get('CgroupDriver')=='none' and info.get('CgroupVersion')=='2')

def _meta():
    return os.getpid(),os.getppid(),os.getsid(0),os.getresuid(),os.getresgid()

def _mapping(net,pid):
    by_role={i:[] for i in (70,1649,1650,1654)}
    for k,owner in (('uid',os.getuid()),('gid',os.getgid())):
        net.mapped(pid,k,owner)
        rows=[tuple(map(int,l.split())) for l in Path('/proc',str(pid),k+'_map').read_text().splitlines()]
        _need(rows[0]==(0,owner,1))
        for i,v in by_role.items():
            n,=[a+i-start for start,a,count in rows if start<=i<start+count]
            _need(n>0 and n!=owner)
            v.append(n)
    _need(all(len(set(col))==len(by_role) for col in zip(*by_role.values())))
    return {i:tuple(v) for i,v in by_role.items()}

def check_authority(supervisor):
    _need(type(supervisor) is _Controller and supervisor is _issued and supervisor.meta==_meta()
        and not supervisor.spent and not supervisor.abort and not supervisor.disposed
        and time.monotonic()<supervisor.stop and sys.modules['scale07_supervisor'].check_authority is check_authority
        and sys.modules['scale07_lease_channel'] is channel and sys.modules['scale07_admin_fd'] is admin_fd)
    return True

def protected_supervisor(dispatch,checkout,workspace,absolute_deadline):
    global _issued
    _need(_issued is None and type(dispatch) is ModuleType and type(absolute_deadline) is float
        and sys.flags.isolated and sys.dont_write_bytecode and sys.version_info[:3]==(3,12,16)
        and sys.executable=='/opt/hostedtoolcache/Python/3.12.16/x64/bin/python3.12'
        and os.getpid()==os.getsid(0) and os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid()>0
        and os.getresuid()==(os.getuid(),)*3 and os.getresgid()==(os.getgid(),)*3
        and type(workspace) is type(checkout) is type(Path('/')) and Path.cwd()==workspace==workspace.resolve()
        and checkout==workspace/'repo' and checkout.resolve()==checkout
        and Path(__file__)==checkout/'.github/scale07-runtime/scale07-supervisor.py'
        and Path(dispatch.__file__)==Path(__file__).with_name('scale07-same-job.py')
        and sys.path[0]==str(checkout/'.github/scale07-capsule')
        and dispatch.channel is channel and dispatch.admin_fd is admin_fd
        and dispatch.SOURCE==SOURCE and dispatch.V6==V6 and dispatch.PROXY_SHA==pins.PROXY_SHA
        and tuple(dispatch.LIMITS)==PHASES and tuple(dispatch.LIMITS.values())==STOPS
        and len(channel.STEPS)==len(STEPS) and 600<absolute_deadline-time.monotonic()<=1080)
    # This is also checked after the build by prepare(). The original
    # workflow, pinned Python, exact private scripts and release tree are
    # already checked by the bootstrap before this sole call.
    prep._scope(dispatch.net,workspace,absolute_deadline)
    _issued=_Controller(dispatch,workspace,absolute_deadline)
    check_authority(_issued)
    return _issued

class _BoundMonitor(pins.Monitor):
    """The base Monitor is deliberately non-authorizing on its own."""
    def __init__(self,owner,journal,roles,chains):
        self.owner=owner
        super().__init__(owner.daemon,journal,roles,owner.clock,bridge=owner.worker,chains=chains)
        _need(self.ids==owner.ids)
    def assert_bound(self):
        self.identity()
        o=self.owner
        _need(o.monitor is self and o.worker is self.bridge and o.engine._closed and o.engine._attempted
              and o.claim is None and o.used and o.bound())
        o.primary.check()
        return True
    def hold_phase(self,phase,owned):
        super().hold_phase(phase,owned)
        by_role={k:owned[k] for k in self.bridge.loop.PHASES[phase]}
        _need(self.bridge.role('phase',phase,by_role) is True)
        return self.assert_bound()
    def before_create(self,role,owned):
        _need((role,self.owner.phase,self.owner.index) in (
            ('db','db',0),('migrate','migration',1),('api_a','a',3),('api_b','b',5)))
        return super().before_create(role,owned)
    def _proof(self,op,role,receipt):
        self._active(role,receipt)
        _need(self.assert_bound() and self.bridge.role(op,role,receipt) is True)
        self._active(role,receipt)
        return self.assert_bound()
    def wait_role(self,role,receipt):return self._proof('wait_role',role,receipt)
    def web_only(self,role,receipt):
        _need(role in ('api_a','api_b'))
        return self._proof('web_only',role,receipt)
    def stopped(self,role,receipt):
        _need(role=='migrate' or self.owner.phase=='cleanup')
        return self._proof('stopped',role,receipt)
    def dispose_owned_state(self,held,owned):
        _need(self.owner.phase=='cleanup' and held is self.refs and self.owner.observer_closed
             and self.bridge.closed and not self.bridge.busy and self.hold_phase('empty',owned))
        for ref in held:ref._check()
        self.bridge.finish_monitor()
        return self.owner.retire(self)

def _first_packet(conn,launcher,until):
    # A one-byte error can only reject. The success packet must still be
    # consumed by accept_outer with credentials and exactly three rights.
    # MSG_PEEK leaves that packet queued. No success prefix or fresh timeout.
    import select,socket
    readable=select.select([conn],[],[],max(0,until-time.monotonic()))[0]
    if readable!=[conn]:
        if launcher.poll() is not None:raise RuntimeError('EARLY_EXIT')
        raise RuntimeError('BOOTSTRAP_TIMEOUT')
    token=conn.recv(4,socket.MSG_PEEK|socket.MSG_DONTWAIT)
    if not token:
        if launcher.poll() is not None:raise RuntimeError('EXIT_NO_PACKET')
        raise RuntimeError('EOF_NO_PACKET')
    if token==bytes([1]):raise RuntimeError('BOOT_INNER_ENTRY')
    if token==bytes([2]):raise RuntimeError('BOOT_PYTHON_LAYOUT')
    if token==bytes([3]):raise RuntimeError('BOOT_IDENTITY')
    if token==bytes([4]):raise RuntimeError('BOOT_ROOT_LAYOUT')
    if token==bytes([5]):raise RuntimeError('BOOT_UID_MAP')
    if token==bytes([6]):raise RuntimeError('BOOT_GID_MAP')
    if token==bytes([7]):raise RuntimeError('BOOT_ROOT_METADATA')
    if token==bytes([8]):raise RuntimeError('BOOT_NAMESPACE')
    if token==bytes([9]):raise RuntimeError('BOOT_CHILDREN')
    if token==bytes([10]):raise RuntimeError('BOOT_STDIO')
    if token==bytes([11]):raise RuntimeError('BOOT_EXTRA_FD')
    if token==bytes([12]):raise RuntimeError('BOOT_STATE_DIR')
    if token==bytes([13]):raise RuntimeError('BOOT_CLEAN_ENV')
    if token==bytes([14]):raise RuntimeError('BOOT_FOREIGN_ENV')
    if token==bytes([15]):raise RuntimeError('BOOT_DAEMON_ARGV')
    if token==bytes([16]):raise RuntimeError('BOOT_BRIDGE_OPEN')
    if token==bytes([32]):raise RuntimeError('BOOT_CHANNEL')
    if token==bytes([33]):raise RuntimeError('BOOT_ADMIN')
    if token==bytes([34]):raise RuntimeError('BOOT_MONITOR')
    if token==bytes([35]):raise RuntimeError('BOOT_STAGE')
    if token==bytes([36]):raise RuntimeError('BOOT_BRIDGE')
    if token==bytes([37]):raise RuntimeError('BOOT_LAUNCH')
    if token==bytes([38]):raise RuntimeError('BOOT_BROWSER')
    if token==bytes([39]):raise RuntimeError('BOOT_RETIRE')
    if token==bytes([40]):raise RuntimeError('BOOT_SEED')
    if token==bytes([41]):raise RuntimeError('BOOT_SOURCE')
    if token==bytes([42]):raise RuntimeError('BOOT_LOOP')
    if token==bytes([43]):raise RuntimeError('BOOT_PAIR')
    if token==bytes([44]):raise RuntimeError('BOOT_COMPOSE')
    if token==bytes([45]):raise RuntimeError('BOOT_CHROME')
    if token==bytes([46]):raise RuntimeError('BOOT_ROLES')
    if token==bytes([47]):raise RuntimeError('BOOT_VETH')
    _need(token==b'S07')
    _need(launcher.poll() is None)
    _need(time.monotonic()<=until)

class _Controller:
    def __init__(self,d,workspace,stop):
        self.d,self.net,self.workspace,self.stop=d,d.net,workspace,stop
        self.meta=_meta()
        self.engine_cgroup=0
        self.started=self.spent=self.abort=self.disposed=self.terminal=False
        self.used=self.observer_closed=self.leased=self.failed=self.authorized_browser=False
        self.phase=self.end=self.opener=self.launcher=self.lfd=self.stage=None
        self.daemon=self.engine=self.monitor=self.worker=self.final=self.link=None
        self.claim=self.primary=self.peer=self.cd=self.init=self.inner=None
        self.index=0
        self.guard=None
    def clock(self):
        check_authority(self)
        _need(self.end is not None and time.monotonic()<self.end<=self.stop)
        return self.end
    def deadline(self,t,*,cleanup=False):
        check_authority(self)
        now=time.monotonic()
        _need(self.started and type(t) is float and now<t<=self.stop)
        # Dispatch starts each clock synchronously. Last phase is the sole
        # allowed transition on a failure; the global deadline never moves.
        i=0 if self.phase is None else PHASES.index(self.phase)+1
        if cleanup:
            _need(cleanup is True and self.phase not in (None,'cleanup'))
            i=7
        else:_need(i<7 and t<=self.stop-120)
        _need(t<=self.stop-1080+STOPS[i] and t-now<=STOPS[i]-(STOPS[i-1] if i else 0))
        self.phase,self.end=PHASES[i],t
        return True
    @contextmanager
    def job(self,source,version,stop):
        _need(check_authority(self) and not self.started and (source,version,stop)==(SOURCE,V6,self.stop))
        self.started=True
        try:
            with ExitStack() as stack:
                self.stack=stack
                try:
                    yield self
                    _need(self.terminal)
                finally:
                    if not self.terminal and not self.abort:self.emergency_cleanup()
        finally:
            self.spent=True
        _need(Path.cwd()==self.workspace)
    def _keep(self,fd):
        self.stack.callback(os.close,fd)
        _need(fd>2 and not os.get_inheritable(fd))
        return fd
    def _retain(self,item):return self.stack.enter_context(closing(item))
    def _child(self,pid):
        fd,fact=self.net.handle(pid)
        self._keep(fd)
        return pid,fd,fact
    def _anchor(self):
        self.clock()
        net=self.net
        p=self.launcher.pid
        _need(self.launcher.poll() is None and self.launchfact==net.proc(p)
              and self.launchfact[0]==os.getpid() and os.getsid(p)==p
              and Path('/proc',str(p),'exe').samefile(self.opener.root/'bin/rootlesskit'))
        channel._alive(self.lfd,p)
        for obj,parent in ((self.init,p),(self.inner,self.init[0])):
            pid,fd,fact=obj
            channel._alive(fd,pid)
            _need(fact==net.proc(pid) and fact[0]==parent and fact[3]==self.init[2][3]
                and Path('/proc',str(pid),'cgroup').read_bytes()==Path('/proc/self/cgroup').read_bytes())
        _need(net.children(p)=={self.init[0]} and self.inner[0] in net.children(self.init[0])
            and pins._argv(self.inner[0])==pins._asargv([prep.PYTHON,*self.opener.argv[1:]])
            and Path('/proc',str(self.inner[0]),'exe').samefile(prep.PYTHON))
        return True
    def _launch(self,conn,child):
        owner,net=self.opener,self.net
        argv,env=owner.launch_spec()
        with child:
            self.launcher=subprocess.Popen(argv,cwd=owner.root,env=env,stdin=child,
                stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,
                close_fds=True,umask=0o077)
        p=self.launcher.pid
        self.lfd=self._keep(os.pidfd_open(p))
        # Wait for the single kernel-credentialed greeting. Its sender still
        # has to be identified independently through the direct child chain.
        until=min(self.clock(),time.monotonic()+35)
        _first_packet(conn,self.launcher,until)
        _need(self.clock()>=until)
        self.launchfact=net.proc(p)
        self.init=net.namespace_init(owner.root,p)
        self._keep(self.init[1])
        kid,=net.children(self.init[0])
        self.inner=self._child(kid)
        self._anchor()
        self.ids=_mapping(net,kid)
        socks=bridge.accept_outer(conn,lambda:min(self.clock(),until),self.inner[:2])
        for item in socks:self.stack.callback(item.close)
        return socks
    def _bind_stage(self,claims):
        s=self.stage
        for name in sorted(staging.SLOTS-{'browsers'}):
            uid=1649 if name=='admin' else 1650
            s.bind(name,self.ids[uid] if name in staging.PRIVATE else (os.getuid(),os.getgid()))
        self.data=self._keep(os.open('data',retire.DIRECTORY,dir_fd=self.opener.fd))
        st=os.fstat(self.data)
        _need(s.check() and self.chrome.check() and (st.st_uid,st.st_gid)==(os.getuid(),os.getgid())
            and stat.S_IMODE(st.st_mode)==0o700 and not os.listdir(self.data)
            and pins._pin(self.data)[2]==pins._pin(self.opener.fd)[2]
            and claims==[retire._ids(self.data),{k:retire._ids(v[0]) for k,v in s.pins.items()}])
        self.claims=claims
    def private_worker(self,channel_type,dispatch,admin_module,admin,seed_module,seed):
        self.clock()
        _need(self.phase=='preparation' and self.opener is None and self.launcher is None
              and self.worker is None and channel_type is channel.WorkerChannel
              and admin_module is admin_fd and seed_module is self.d.worker_seed
              and dispatch.__func__ is self.d._Controls.dispatch and dispatch.__self__.job is self
              and dispatch.__self__.project is None and dispatch.__self__.pair is None)
        self.control=dispatch.__self__
        admin_fd._check_fd(admin)
        seed_module._pin(seed)
        self.admin,self.seed=admin,seed
        self.opener=self.stack.enter_context(prep.prepare(self.net,self.stop))
        self.stage=self._retain(staging.StagePins())
        self.chrome=browser.prepare(self.stage.path,self.clock())
        self.stage.bind('browsers',(os.getuid(),os.getgid()))
        self.source_root=self.stage.path/'source'
        self.outer=self.d.loop.outer_clear()
        _need(self.chrome.check() and self.stage.check())
        conn,child=bridge.rendezvous()
        with conn,child:
            stream,ad,sd=self._launch(conn,child)
        self.link=self._retain(bridge.Link(stream,self.clock,(self.inner[0],os.getuid(),os.getgid()),self._anchor))
        key=os.urandom(32).hex()
        self.link.send('scope',[key,str(self.stage.path),str(int(self.stop*1e9)),
            [retire._ids(self.opener.fd),retire._ids(self.stage.fd)],list(self.outer),admin_fd._metadata(admin)])
        admin_fd.send_admin(ad,admin,self.clock(),self.inner[:2])
        seed_module.send_worker(sd,seed,self.clock(),self.inner[:2])
        _,(match,claims)=self.link.read('prepared')
        _need(match==key)
        self._bind_stage(claims)
        self.link.send('start-bound',key)
        _,(pid,cd)=self.link.read('daemon')
        peer,=self.net.children(self.inner[0])
        side,=self.net.children(peer)
        self.peer,self.cd=self._child(peer),self._child(side)
        _need(all(type(n) is int and n>1 for n in (pid,cd))
            and (pid,cd)==(self.peer[2][2][-1],self.cd[2][2][-1])
            and self.peer[2][0]==self.inner[0] and self.cd[2][0]==peer
            and self.peer[2][3]==self.cd[2][3]==self.inner[2][3]
            and pins._argv(peer)==pins._asargv(pins._args(self.opener.root))
            and Path('/proc',str(peer),'exe').samefile(pins.DOCKER)
            and Path('/proc',str(side),'exe').samefile(self.net.tool('containerd'))
            and self.d.loop.outer_clear()==self.outer)
        self.socket_id=self.net.identity(self.opener.root/'engine.sock')
        # These are lstat/stat identity comparisons, never system connections.
        for path in ('/run/docker.sock','/var/run/docker.sock'):
            try:s=os.stat(path)
            except FileNotFoundError:continue
            _need(self.socket_id[:2]!=(s.st_dev,s.st_ino))
        self._private_session()
        self.final=self._retain(retire.retirement_link(self.link,self.clock,self._anchor))
        self.link.send('allow-client',key)
        self.worker=bridge.OuterWorker(self.link,dispatch,loop=self.d.loop)
        _need(self._anchor() and self.stage.check())
        return self.worker
    def _private_session(self):
        root=self.opener.root
        _need(self._anchor() and self.net.children(self.inner[0])=={self.peer[0]}
              and self.net.children(self.peer[0])=={self.cd[0]} and not self.net.children(self.cd[0])
              and os.getsid(self.init[0])==self.launcher.pid
              and Path('/proc',str(self.init[0]),'exe').samefile(root/'bin/rootlesskit'))
        for p in (self.init,self.inner,self.peer,self.cd):
            _need(_mapping(self.net,p[0])==self.ids)
            if p is not self.init:_need(os.getsid(p[0])==p[0])
        base=Path('/proc',str(self.peer[0]))
        self.net.private_links([line.split(':',1)[0].strip() for line in
            (base/'net/dev').read_text().splitlines()[2:]],None)
        _need(self.socket_id[2:]==(os.getuid(),stat.S_IFSOCK) and self._anchor())
        def exact(pid):
            _need(pid==self.peer[0] and self.net.proc(pid)==self.peer[2] and self._anchor())
            channel._alive(self.peer[1],pid)
            _need(Path('/proc',str(pid),'exe').samefile(pins.DOCKER)
                 and pins._argv(pid)==pins._asargv(pins._args(root))
                 and self.net.identity(root/'engine.sock')==self.socket_id)
        ver=self.net.request(root/'engine.sock',exact,'/version')
        _need(ver['Version']=='28.0.4' and ver['ApiVersion']=='1.48')
        kit,=[item['Details'] for item in ver['Components'] if item['Name']=='rootlesskit']
        _need(kit['StateDir']==str(root/'kit') and kit['NetworkDriver']=='none'
              and kit.get('PortDriver','none')=='none')
        conf=root/'exec/containerd/containerd.toml'
        _need(conf.resolve()==conf and stat.S_ISREG(conf.lstat().st_mode)
            and conf.lstat().st_uid==os.getuid() and conf.lstat().st_size<=1<<20)
        cfg=tomllib.loads(conf.read_text())
        _need(cfg['root']==str(root/'data/containerd/daemon')
              and cfg['state']==str(root/'exec/containerd/daemon')
              and cfg['grpc']['address']==str(root/'exec/containerd/containerd.sock')
              and (root/'exec/containerd/containerd.sock').is_socket()
              and not os.path.lexists(root/'runtime/containerd/containerd.sock'))
        exact(self.peer[0])
    def _loader_guard(self,network_id):
        # The app loader must have NO user network. The paired controller
        # can only receive the already permanently closed loader.
        _need(network_id is None and not self.used and not self.failed and self.phase=='preparation'
              and self._anchor() and self.stage.check())
        if self.daemon is not None:_need(self.daemon.check())
        return True
    def _peer(self,pid):
        _need(self.daemon is not None and pid==self.peer[0] and self.daemon.check())
        return True
    @contextmanager
    def owned_scope(self,app,project):
        self._loader_guard(None)
        _need(self.engine is None and self.daemon is None and self.worker and not self.worker.pos
          and self.worker.project==project and type(app) is self.d.stage._Identity and app.commit==SOURCE
          and (app.payload,app.iid,app.archive)==(self.admin.payload,self.admin.image_iid,self.admin.archive))
        self.app=app
        e=self.engine=self._retain(self.net.LiveEngine(self.opener.root,self.socket_id,
            self._peer,self._loader_guard,project))
        self.daemon=self._retain(pins.PinnedDaemon(self.net,e,self.launcher,self.init,self.inner,
            self.peer,self.cd,self.stop))
        _need(self.daemon.mapped_clients()==self.ids and self.opener.bind_daemon(self.daemon))
        self.outside=self._retain(retire.Outside(self.daemon,self.stage,self.opener.fd,self.claims))
        _need(pins._pin(self.data)==pins._pin(self.outside.fd))
        info=e._get('/v1.48/info')
        _need(e.bind(info,e._get(self.net.LIST['network']))==6)
        # Keep the diagnostic enum separate from the mandatory check.
        driver=info.get('CgroupDriver')
        self.engine_cgroup=1 if driver=='none' else 2 if driver=='systemd' and info.get('CgroupVersion')=='2' else 3
        _require_rootless_profile(info)
        del info
        try:
            yield e
        finally:
            e.close()
    def bound(self):
        # Control transport & all state are behind a freshly held 0700 root.
        # No worker or application is given a descriptor, host bind, CLI
        # endpoint or access to the owner uid. Check handles, not guesses
        # based on cgroup membership. A wire operation may temporarily add
        # a layer or a proxy: complete inventory is reconciled at boundaries.
        self.clock()
        _need(self.daemon and self.daemon.check() and not self.failed and self.stage.check()
            and self.worker.link is self.link and self.worker.live and self.worker.project==self.engine._scope
            and self.opener.daemon is self.daemon and self.daemon.root==self.opener.root
            and self.opener.root.parent==Path.cwd()==prep.HOME and self.outer==self.d.loop.ns()
            and self.engine._daemon and len(self.engine._builtin)==2
            and os.path.samestat(os.fstat(self.opener.fd),self.opener.root.lstat())
            and pins._pin(self.data)==pins._pin(self.outside.fd)
            and os.path.samestat(os.fstat(self.data),retire._stat(self.opener.fd,'data'))
            and (not self.worker.closed or self.phase=='cleanup'))
        return True
    def assert_bound(self,engine,journal,image):
        _need(self.bound() and not self.used and self.claim is None and self.phase=='preparation'
            and engine is self.engine and engine._attempted and not engine._closed and not engine._active
            and image is self.app and self.worker.pos==1 and not self.worker.busy
            and self.worker.nested=={'preflight'} and self.control.fixture is not None
            and not self.worker.failed and type(journal) is self.d.stage._Ledger
            and pins._pin(journal.parent)==pins._pin(self.opener.fd))
        journal.check()
        if self.primary is None:self.primary=journal
        _need(journal is self.primary)
        return True
    def capture_failure(self,engine,journal,image):
        self.failed=True
        _need(engine is self.engine and image is self.app and self.primary is journal)
        journal.check()
        # The journal already holds INTENT. Never try to resolve a lost
        # mutation by replaying the POST or adopting an observed name.
    def seal_import(self,engine,journal,app,witness,roots):
        _need(self.assert_bound(engine,journal,app) and not engine._busy and engine._event_path
            and type(roots) is self.d.vfs._Roots and roots.image is app and len(roots.subject)==49
            and pins._pin(roots.pins[()][0])==pins._pin(self.opener.fd))
        roots.recheck()
        records=[('/'.join(p),s.st_dev,s.st_ino,s.st_ctime_ns,s.st_size)
                for p,(_,s) in sorted(roots.pins.items())]
        _need(witness==self.d.vfs._hash(self.d.stage._wire_json([roots.mount,records]).encode('ascii')))
        self.app_roots=roots
        self.catalog=(engine._daemon,frozenset(engine._builtin),journal._ledger)
        self.claim=object()
        return self.claim
    def consume_once(self,handoff,app,pg):
        _need(self.bound() and self.phase=='preparation' and not self.used and self.monitor is None
            and handoff is not None and handoff is self.claim and app is self.app
            and self.engine._attempted and self.engine._closed and not self.engine._busy and not self.engine._active
            and self.catalog==(self.engine._daemon,frozenset(self.engine._builtin),self.primary._ledger))
        self.claim=None
        self.used=True
        self.app_roots.recheck()
        self.primary.check()
        chains={'db':self.d._chains(pg,app)[-1],'runtime':self.d.vfs._chains(app)[-1]}
        j=self._retain(pins.Journal(self.primary.parent))
        _need(self.opener.bind_journals(self.primary,j))
        roles=self._retain(pins.RoleRoots(self.opener.fd,self.worker.project))
        self.monitor=self._retain(_BoundMonitor(self,j,roles,chains))
        _need(self.monitor.assert_bound())
        return self.monitor
    def assert_worker_scope(self,op,project):
        w=self.worker
        _need(w.current and w.busy and not w.failed and not w.closed and w.current[0]==op
            and 1<=w.pos<=len(STEPS) and op==channel.STEPS[w.pos-1] and self.phase==STEPS[w.pos-1]
            and self.bound() and self.control.project==project==w.project
            and self.control.source==self.source_root and self.control.socket==self.daemon.socket_path)
        if op=='preflight':
            _need(self.monitor is None and not self.used and not self.engine._closed and not self.engine._attempted)
        else:
            _need(self.monitor and self.monitor.refs and self.monitor.assert_bound()
                and self.monitor.pg_ready and self.control.pair.project==project)
        return True
    def resolve_compose(self,spec):
        _need(self.assert_worker_scope('preflight',self.worker.project) and self.control.fixture is not None)
        return self.worker.bound_config(spec)
    def require_bound(self,phase,allocated):
        _need(self.index<len(BUDGET))
        op,name,slots,journal=BUDGET[self.index]
        _need(self.assert_worker_scope(op,self.worker.project)
            and self.worker.current==(op,'requireBound',[phase,allocated]) and name==phase
            and type(allocated) is int and allocated==27*slots+1+1+20+journal<=97)
        m=self.monitor
        expected={'db'}
        if self.index>=3:expected.add('api_a')
        if self.index>=5:expected.add('api_b')
        _need(set(m.roots.roles)==expected and m.bootstrapped==(op!='dbOnly')
            and m.roots.pgdata_mapped(m.ids[70]) and not self.observer_closed)
        self.index+=1
        return True
    def require_browser_lease(self):
        _need(self.phase=='rooms' and self.index==len(BUDGET) and not self.authorized_browser
            and self.monitor.assert_bound() and not self.worker.busy and not self.worker.closed
            and not self.worker.failed and self.worker.pos==9 and self.worker.nested=={'preflight','bootstrap'}
            and self.chrome.check() and self.d.loop.outer_clear()==self.outer
            and self.monitor.roots.used==set(pins.ROLES) and self.monitor.bootstrapped
            and set(self.monitor.roots.roles)==set(pins.SERVING))
        self.monitor.roots.pgdata_mapped(self.ids[70])
        self.authorized_browser=True
        return True
    def close_observer(self,pair):
        _need(self.phase=='cleanup' and self.worker.busy and self.worker.current==('close','closeObserver',[])
              and pair is self.control.pair and not self.observer_closed and self.bound())
        if pair is not None:
            _need(pair.project==self.worker.project and pair.close_observer() is True)
        else:
            _need(self.monitor is None or self.monitor.refs is None)
        self.observer_closed=True
        return True
    def retire(self,monitor):
        _need(self.phase=='cleanup' and self.monitor is monitor and self.observer_closed
              and not self.worker.live and not self.disposed and self.daemon.check() and self._anchor())
        self.primary.check()
        monitor.journal.check()
        self.counts=self.outside.stop(self.final,self.clock)
        _need(self.counts['stageEntries']>0 and self.counts['dataEntries']>0
            and self.daemon.stopped and os.fstat(self.data).st_nlink==0)
        # The RoleRoots anchor is the envelope itself. It must remain
        # linked until the launcher's separately pinned files are retired.
        _need(os.fstat(monitor.roots.held[()]).st_nlink>0
              and all(not os.fstat(fd).st_nlink for path,fd in monitor.roots.held.items() if path)
              and all(not os.fstat(fd).st_nlink for fd,_ in monitor.image_pins))
        proof=self.opener.retire(self.daemon,self.outside)
        _need(proof['launcherRootGone'] is True and proof['launcherEntries']>0
              and monitor.prove_unlinked()['pgdataRootGone'] is True)
        self.disposed=True
        return True
    def require_terminal_proof(self):
        _need(not self.terminal and not self.abort and self.disposed and self.daemon.stopped
              and self.opener.retired and self.stage.disposed()['stageRootGone'] is True
              and not os.fstat(self.opener.fd).st_nlink and not os.fstat(self.data).st_nlink
              and self.monitor.prove_unlinked()['pgdataRootGone'] is True
              and self.d.loop.outer_clear()==self.outer and time.monotonic()<self.end)
        self.terminal=True
        return True
    def emergency_cleanup(self):
        # This is containment, NOT a success path. On unknown ownership or
        # an interrupted mutation never guess what to erase. Close the only
        # control channel, then wait for the private monitor's finally.
        # Signal only original pidfds, never a PID looked up by name.
        if self.abort or self.terminal:return
        self.abort=True
        for link in (self.final,self.link):
            if link is not None:link.close()
        if self.launcher is None:
            # Browser preparation failed before the role handoff. No
            # controller or worker could have written into this fresh stage.
            s=self.stage
            if s is not None:
                _need(s.check(between=True) and set(os.listdir(s.fd))<={'browsers'})
                retire._mounts((s.path,))
                retire._Census(s.fd,self.stop).empty(s.fd)
                retire._remove_empty(s.parent,s.path.name,s.fd)
            return
        if self.launcher.poll() is not None:return
        _need(self.meta==_meta() and self.lfd is not None)
        def wait(seconds):
            try:self.launcher.wait(timeout=max(0,min(self.stop-time.monotonic(),seconds)))
            except subprocess.TimeoutExpired:return False
            return True
        if wait(6):return
        for subject in (self.peer,self.inner):
            if subject is not None and not pins._process_exited(subject[1]):
                pid,fd,fact=subject
                channel._alive(fd,pid)
                _need(self.net.proc(pid)==fact)
                try:signal.pidfd_send_signal(fd,signal.SIGTERM)
                except ProcessLookupError:pass
                if wait(5):return
        if self.launcher.poll() is None:
            channel._alive(self.lfd,self.launcher.pid)
            _need(os.getsid(self.launcher.pid)==self.launcher.pid)
            try:signal.pidfd_send_signal(self.lfd,signal.SIGTERM)
            except ProcessLookupError:pass
        _need(wait(5))

