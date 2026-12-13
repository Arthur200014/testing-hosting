"""SCALE07 OS pins. Linux observations, no admission issuer / Docker launcher.

An approved enclosing job must capture launcher, init, inner monitor, daemon
and containerd before any import; retain these handles through cancellation.
The outer and inner parts MUST run in their own original namespaces; no setns.
No path address from a client, no Docker CLI, network access or file deletion.
"""
from pathlib import Path
import hashlib
import json
import os
import re
import select
import signal
import stat
import time
from scale07_lease_channel import _alive, _proc, need

DOCKER='/usr/bin/dockerd'
PROXY='/usr/bin/docker-proxy'
DOCKER_SHA='2e45748e04a7037110e1b8fbfa94871bd58d9de0f2b9bba2243d10f6af0331f8'
PROXY_SHA='926cbaa770646e436c0858c9d388a00695f29218ff165562eb29d28daceca774'
ROLES=('db','migrate','api_a','api_b')
SERVING=('db','api_a','api_b')
PORTS={15439,18081,18082}
MOUNTS=('data','image','vfs','layerdb','mounts')
CACHE=('data','vfs','dir')
CONTAINERS=('data','containers')
def _id(x):return type(x) is str and bool(re.fullmatch('[a-f0-9]{64}',x))
def _component(x):return type(x) is str and bool(re.fullmatch('[a-z0-9][a-z0-9_.-]{0,80}',x))
def _pin(fd):
    s=os.fstat(fd)
    m,=[int(l.split()[1]) for l in Path('/proc/self/fdinfo',str(fd)).read_text().splitlines() if l.startswith('mnt_id:')]
    return (s.st_dev,s.st_ino,m)
def _process_exited(fd):
    p=select.poll();p.register(fd,select.POLLIN)
    return p.poll(0)==[(fd,select.POLLIN)] or any(ev&select.POLLIN for _,ev in p.poll(0))
def _binary(path,want):
    p=Path(path)
    s=p.lstat()
    need(stat.S_ISREG(s.st_mode) and not s.st_mode&0o022 and s.st_uid==0
        and stat.S_IMODE(s.st_mode)==0o755 and p.resolve()==p and hashlib.sha256(p.read_bytes()).hexdigest()==want)
    return s
def _args(root):
    return [DOCKER,'--rootless','--config-file='+str(root/'config/daemon.json'),
            '--host=unix://'+str(root/'engine.sock'),'--data-root='+str(root/'data'),
            '--exec-root='+str(root/'exec'),'--pidfile='+str(root/'daemon.pid'),
            '--storage-driver=vfs','--bridge=none','--iptables=false','--ip6tables=false',
            '--ip-forward=false','--ip-masq=false','--live-restore=false','--userland-proxy=true',
            '--userland-proxy-path='+PROXY]
def _argv(pid):return (Path('/proc',str(pid))/'cmdline').read_bytes().split(b'\0')
def _asargv(args):return [os.fsencode(x) for x in args]+[b'']

class PinnedDaemon:
    """Outer, after independent original launch. Pin an already authenticated
    peer, not a discovery result. No API connection or admitting mutation.
    """
    def __init__(self,net,engine,launcher,init,inner,peer,containerd,deadline):
        self.net,self.root,self.until=net,engine._root,deadline
        self.socket_path=self.root/'engine.sock'
        self.root_id,self.socket_id=engine._identity,engine._socket_id
        self.launcher=launcher
        self.pins=(init,inner,peer,containerd)
        self.peer=peer[0]
        self.owner=os.getpid()
        self.stopped=self.sent=False
        need(type(engine) is net.LiveEngine and self.peer>1 and self.root.is_absolute()
          and self.root.parent==Path.cwd() and re.fullmatch('scale07-[a-z0-9_]{8}',self.root.name))
        self.launchfd=os.pidfd_open(launcher.pid)
        self.sockfd=None
        try:
            self.sockfd=os.open(self.socket_path,os.O_PATH|os.O_NOFOLLOW|os.O_CLOEXEC)
            self.launchfact=net.proc(launcher.pid)
            self.binaries=(_binary(DOCKER,DOCKER_SHA),_binary(PROXY,PROXY_SHA))
            self.check()
        except BaseException:
            self.close()
            raise
    def close(self):
        for k in ('sockfd','launchfd'):
            fd=getattr(self,k,None)
            if fd is not None:os.close(fd);setattr(self,k,None)
    def check(self):
        root,net=self.root,self.net
        need(self.owner==os.getpid() and not self.sent and self.launcher.poll() is None
            and time.monotonic()<self.until and net.identity(root)==self.root_id
            and root.resolve()==root and stat.S_IMODE(root.lstat().st_mode)==0o700
            and self.root_id[2:]==(os.getuid(),stat.S_IFDIR)
            and net.identity(self.socket_path)==self.socket_id and self.socket_id[2:]==(os.getuid(),stat.S_IFSOCK)
            and os.path.samestat(os.fstat(self.sockfd),self.socket_path.lstat()))
        lp=self.launcher.pid
        _alive(self.launchfd,lp)
        need(self.launchfact==net.proc(lp) and self.launchfact[0]==self.owner and os.getsid(lp)==lp)
        init,inner,peer,cd=self.pins
        need(init[2][2][-1]==1 and all(x!=y for x,y in zip(init[2][3],self.launchfact[3])))
        need(net.children(lp)=={init[0]} and inner[0] in net.children(init[0]))
        need(Path('/proc',str(lp),'exe').samefile(root/'bin/rootlesskit') and all(
            os.fsencode(x) in _argv(lp) for x in ('--pidns','--net=none','--port-driver=none',
            '--disable-host-loopback','--state-dir='+str(root/'kit'))))
        for (pid,fd,fact),parent in zip(self.pins,(lp,init[0],inner[0],peer[0])):
            _alive(fd,pid)
            need(net.proc(pid)==fact and fact[0]==parent and fact[3]==init[2][3])
            need(Path('/proc',str(pid),'cgroup').read_bytes()==Path('/proc/self/cgroup').read_bytes())
        need(_argv(peer[0])==_asargv(_args(root)) and
            _argv(cd[0])[1:]==_asargv(['--config',root/'exec/containerd/containerd.toml']))
        need(Path('/proc',str(cd[0]),'exe').samefile(net.tool('containerd'))
             and Path('/proc',str(peer[0]),'exe').samefile(DOCKER)
             and (root/'daemon.pid').read_text().strip()==str(peer[2][2][-1])
             and (root/'exec/containerd/containerd.pid').read_text().strip()==str(cd[2][2][-1]))
        for old,p in zip(self.binaries,(DOCKER,PROXY)):
            s=os.lstat(p)
            need(os.path.samestat(old,s) and s.st_ctime_ns==old.st_ctime_ns)
        return True
    def verify_peer(self,pid,uid,gid):
        need((pid,uid,gid)==(self.peer,os.getuid(),os.getgid()))
        return self.check()
    def request_graceful_stop(self):
        # Only the owner after reconciling its entire job. A sent signal is NOT
        # evidence of stop; the inner monitor remains alive for final checks.
        self.check()
        self.sent=True
        signal.pidfd_send_signal(self.pins[2][1],signal.SIGTERM)
    def mapped_clients(self):
        """Actual host identities, never a convenience assumption about UID 1."""
        self.check()
        ids=(70,1649,1650,1654)
        values={}
        for kind,owner in (('uid',os.getuid()),('gid',os.getgid())):
            self.net.mapped(self.peer,kind,owner)
            data=Path('/proc',str(self.peer),kind+'_map').read_text()
            rows=[tuple(map(int,l.split())) for l in data.splitlines()]
            need(rows[0]==(0,owner,1))
            for n in ids:
                v,=[outside+n-inside for inside,outside,count in rows if inside<=n<inside+count]
                need(v>0 and v!=owner)
                values.setdefault(n,[]).append(v)
        need(all(len(set(row))==len(ids) for row in zip(*values.values())))
        self.check()
        return {k:tuple(v) for k,v in values.items()}
    def services_dead(self):
        need(self.owner==os.getpid() and self.sent and not self.stopped
             and self.launcher.poll() is None and time.monotonic()<self.until)
        _alive(self.launchfd,self.launcher.pid)
        for pid,fd,fact in self.pins[:2]:
            _alive(fd,pid)
            need(self.net.proc(pid)==fact)
        need(all(_process_exited(fd) for _,fd,_ in self.pins[2:])
            and self.net.children(self.launcher.pid)=={self.pins[0][0]}
            and self.net.children(self.pins[0][0])=={self.pins[1][0]}
            and not self.net.children(self.pins[1][0])
            and self.net.identity(self.root)==self.root_id
            and os.fstat(self.sockfd).st_nlink==0
            and all(not os.path.lexists(self.root/n) for n in ('engine.sock',
             'exec/containerd/containerd.sock','exec/containerd/containerd.sock.ttrpc')))
        return True
    def prove_stopped(self):
        need(self.owner==os.getpid() and self.sent and not self.stopped
             and self.launcher.poll()==0 and _process_exited(self.launchfd)
             and all(_process_exited(fd) for _,fd,_ in self.pins)
             and os.fstat(self.sockfd).st_nlink==0
             and all(not os.path.lexists(self.root/n) for n in ('engine.sock',
                    'exec/containerd/containerd.sock','exec/containerd/containerd.sock.ttrpc')))
        self.stopped=True
        return dict(launcherExit=0,originalPinsExited=5,scopeDisposal='NOT_PROVEN')

class ProxyPins:
    """Daemon-side original monitor, born in private netns as dockerd's
    direct parent. No host routing, entering other namespaces or shell.
    Bind reported listener inodes to real processes for their whole observed
    lifetime, not a freshly looked-up PID every time.
    """
    def __init__(self,loop,net,dockerd,containerd,outer,project):
        self.loop,self.net,self.d,self.cd=loop,net,dockerd,containerd
        self.outer,self.project=outer,net.project_key(project)
        self.here=loop.ns()
        self.owner=os.getpid()
        self.held={}
        self.retired=set()
        need(self.here!=outer and self.d[2][0]==self.owner)
        self._check()
    def _check(self):
        need(self.owner==os.getpid() and self.here==self.loop.ns())
        for pid,fd,fact in (self.d,self.cd):
            _alive(fd,pid)
            need(self.net.proc(pid)==fact and fact[3]==self.net.proc(self.owner)[3])
        need(self.cd[2][0]==self.d[0] and Path('/proc',str(self.d[0]),'exe').samefile(DOCKER))
    def observe(self,before,project,network,phase,inspected,owned,images,proxy_sha,peers):
        self._check()
        need(before==self.outer and project==self.project and proxy_sha==PROXY_SHA)
        targets=self.loop.targets(project,network,phase,inspected,owned,images)
        pids=self.net.children(self.d[0])
        need(self.cd[0] in pids and len(pids)==1+len(targets) and not self.retired.intersection(targets))
        for port in set(self.held)-targets.keys():
            pid,fd,_=self.held[port]
            need(_process_exited(fd) and pid not in pids)
            os.close(fd);del self.held[port];self.retired.add(port)
        for port,t in targets.items():
            argv=_asargv(self.loop.binding_argv(port,*t))
            found,=[pid for pid in pids if pid!=self.cd[0] and _argv(pid)==argv]
            if port not in self.held:
                fd,f=self.net.handle(found)
                self.held[port]=(found,fd,f[1])
            pid,fd,_=self.held[port]
            _alive(fd,pid)
            need(pid==found)
        r=self.loop.observe_inside(before,project,network,phase,inspected,owned,images,
            self.d[0],self.held,proxy_sha,peers)
        self._check()
        need(pids==self.net.children(self.d[0]))
        return r
    def close(self):
        for _,fd,_ in self.held.values():os.close(fd)
        self.held.clear()

class Journal:
    """A *second* O_EXCL inode bound to the exact root, not image.jsonl."""
    def __init__(self,parent):
        self.parent=os.dup(parent)
        self.root=_pin(parent)
        self.log=None
        self._ledger=b''
        try:
            self.log=os.open('paired.jsonl',os.O_RDWR|os.O_APPEND|os.O_EXCL|os.O_CREAT|os.O_NOFOLLOW
                |os.O_CLOEXEC,0o600,dir_fd=self.parent)
            os.fsync(self.parent)
            self.check()
        except BaseException:
            self.close()
            raise
    def check(self):
        st=os.fstat(self.log)
        need(self.root==_pin(self.parent) and st.st_nlink==1 and stat.S_ISREG(st.st_mode)
            and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o600
            and _pin(self.log)[2]==self.root[2]
            and os.path.samestat(st,os.stat('paired.jsonl',dir_fd=self.parent,follow_symlinks=False))
            and os.pread(self.log,len(self._ledger)+1,0)==self._ledger)
        return True
    def record(self,event,**kwargs):
        self.check()
        need(re.fullmatch('[A-Z_]{1,48}',event) and 'event' not in kwargs)
        raw=json.dumps(dict(event=event,**kwargs),allow_nan=False,separators=(',',':')).encode('ascii')+b'\n'
        need(len(raw)<16384 and len(self._ledger)+len(raw)<1<<20
             and not re.search(rb'"(?:password|authorization|body|environment|commandline|cookie|secret|argv)"\s*:',raw,re.I))
        need(os.write(self.log,raw)==len(raw))
        os.fsync(self.log)
        self._ledger+=raw
        self.check()
    def close(self):
        for name in ('log','parent'):
            fd=getattr(self,name,None)
            if fd is not None:os.close(fd);setattr(self,name,None)

class RoleRoots:
    """Hold only metadata and root inodes. Never enumerate PGDATA, writable layer
    contents or container config. A link proof does not authorize removal.
    Mount and initial parent IDs are read via the original layerdb/mounts
    handles, not guessed from a name or from a container's API address.
    """
    def __init__(self,root,project):
        need(re.fullmatch('tas-scale07-[a-f0-9]{24}',project))
        self.project=project
        self.root=_pin(root)
        self.held={():os.dup(root)}
        self.retired=[]
        self.roles={}
        self.base=None
        self.volume=None
        self.used=set()
    def _open(self,path,regular=False,opaque=False):
        if path in self.held:return self.held[path]
        need(_component(path[-1]) or (path==self.volume and path[-1]=='_data'))
        fd=os.open(path[-1],os.O_CLOEXEC|os.O_NOFOLLOW|
            (os.O_PATH if regular or opaque else os.O_RDONLY|os.O_DIRECTORY),dir_fd=self._open(path[:-1]))
        self.held[path]=fd
        s=os.fstat(fd)
        need(_pin(fd)[2]==self.root[2] and s.st_dev==self.root[0] and s.st_nlink>0
          and (stat.S_ISREG(s.st_mode) and s.st_nlink==1 if regular else stat.S_ISDIR(s.st_mode))
          and s.st_uid==os.getuid() and not s.st_mode&0o022)
        return fd
    def _read(self,path):
        fd=self._open(path,regular=True)
        s=os.fstat(fd)
        need(0<s.st_size<=80)
        tmp=os.open(path[-1],os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=self.held[path[:-1]])
        try:
            need(_pin(fd)==_pin(tmp))
            raw=os.pread(tmp,81,0)
            need(len(raw)==s.st_size and os.fstat(fd).st_ctime_ns==s.st_ctime_ns)
            return raw.decode('ascii')
        finally:os.close(tmp)
    def arm(self,volume,base):
        need(self.volume is None and self.base is None and volume['project']==self.project
            and volume['name']==self.project+'_postgres-data' and volume['type']=='volume' and _id(volume['token']))
        need(len(set(base))==16 and all(_id(x) for x in base))
        self.base=frozenset(base)
        self.volume=('data','volumes',volume['name'],'_data')
        fd=self._open(self.volume)
        need(os.listdir(fd)==[] and set(os.listdir(self._open(CACHE)))==self.base)
        self._open(CONTAINERS)
        need(not os.listdir(self.held[CONTAINERS]))
        self._open(MOUNTS[:-1])
        self.check()
    def check(self):
        need(self.base is not None and _pin(self.held[()])==self.root)
        for path,fd in self.held.items():
            s=os.fstat(fd)
            need(s.st_nlink>0)
            if path:
                parent=self.held[path[:-1]]
                tmp=os.open(path[-1],os.O_PATH|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=parent)
                try:need(_pin(fd)==_pin(tmp))
                finally:os.close(tmp)
        for fd in self.retired:need(os.fstat(fd).st_nlink==0)
        ids={v['id'] for v in self.roles.values()}
        rw={n for r in self.roles.values() for n in r['names']}
        need(len(ids)==len(self.roles) and len(rw)==len(ids)*2 and not self.base.intersection(rw)
             and set(os.listdir(self.held[CACHE]))==self.base|rw
             and set(os.listdir(self.held[CONTAINERS]))==ids)
        contents=set(os.listdir(self.held[MOUNTS[:-1]]))
        if 'mounts' in contents:need(set(os.listdir(self._open(MOUNTS)))==ids)
        else:need(not ids)
        for item in self.roles.values():
            path=MOUNTS+(item['id'],)
            need(set(os.listdir(self.held[path]))=={'mount-id','init-id','parent'}
                 and [self._read(path+(name,)) for name in ('mount-id','init-id','parent')]==
                  [*item['names'],item['parent']])
        return True
    def capture(self,role,receipt,expected_parent):
        cid=receipt['id']
        need(self.volume and role in ROLES and role not in self.used and _id(cid)
             and receipt['project']==self.project and receipt['type']=='container'
             and receipt['service']==role and _id(receipt['token'])
             and re.fullmatch('sha256:[a-f0-9]{64}',expected_parent))
        self.used.add(role)
        self._open(CONTAINERS+(cid,),opaque=True)
        path=MOUNTS+(cid,)
        mount=self._read(path+('mount-id',))
        need(_id(mount) and self._read(path+('init-id',))==mount+'-init'
             and self._read(path+('parent',))==expected_parent)
        names=(mount,mount+'-init')
        for n in names:self._open(CACHE+(n,),opaque=True)
        self.roles[role]=dict(id=cid,token=receipt['token'],names=names,parent=expected_parent)
        return self.check()
    def pgdata_mapped(self,ids):
        need('db' in self.roles and len(ids)==2 and all(type(i) is int and i>0 for i in ids))
        self.check()
        s=os.fstat(self.held[self.volume])
        need((s.st_uid,s.st_gid)==ids and stat.S_IMODE(s.st_mode)==0o700 and s.st_nlink>2)
        return True
    def released(self,role,receipt):
        r=self.roles[role];cid=r['id']
        need(receipt==dict(project=self.project,type='container',service=role,id=cid,token=r['token']))
        paths=[path for path in self.held if path[:len(MOUNTS)+1]==MOUNTS+(cid,) or
            path==CONTAINERS+(cid,) or (path[:-1]==CACHE and path[-1] in r['names'])]
        need(len(paths)==7 and all(os.fstat(self.held[p]).st_nlink==0 for p in paths))
        self.retired.extend(self.held.pop(p) for p in paths)
        del self.roles[role]
        return self.check()
    def prove_unlinked(self):
        need(self.volume is not None and not self.roles and self.used==set(ROLES[:len(self.used)]) and len(self.retired)==7*len(self.used) and
             all(os.fstat(fd).st_nlink==0 for fd in (*self.held.values(),*self.retired)))
        return dict(roleRootLinksGone=len(self.retired),pgdataRootGone=True,wholeState='NOT_PROVEN')
    def close(self):
        for fd in (*self.held.values(),*self.retired):os.close(fd)
        self.held.clear();self.retired.clear()

def owned_site(worker):
    """Match :8768 to the established Node child at the same instant.
    Does not prove Chromium launch identity, sandbox or isolation.
    """
    import socket
    worker._check()
    rows=[]
    for f in ('tcp','tcp6'):
        for line in Path('/proc/self/net',f).read_text().splitlines()[1:]:
            q=line.split()
            ip,port=q[1].split(':')
            if q[3]=='0A' and int(port,16)==8768:
                need(f=='tcp' and ip=='0100007F' and int(q[9])>0)
                rows.append('socket:['+q[9]+']')
    inode,=rows
    fds=Path('/proc',str(worker.child.pid),'fd')
    need(sum(os.readlink(p)==inode for p in fds.iterdir())==1)
    worker._check()
    return True


class Monitor:
    """Pair-facing observation half. NO issuer: never promote point-in-time
    observations to continuous resource, process or mutation authority.
    Keep the existing _require_vfs_supervisor and channel grants shut.
    """
    def __init__(self,daemon,journal,roles,until,*,bridge=None,chains=None):
        need(type(daemon) is PinnedDaemon and type(journal) is Journal and type(roles) is RoleRoots
            and journal.root==roles.root and daemon.root_id[:2]==roles.root[:2] and not journal._ledger
            and bridge is not None and roles.project==bridge.project
            and set(chains)=={'db','runtime'} and len(set(chains.values()))==2)
        self.daemon,self.journal,self.roots,self._until=daemon,journal,roles,until
        self.socket_path=daemon.socket_path
        self.bridge,self.chains=bridge,dict(chains)
        self.refs=None
        self.ids=daemon.mapped_clients()
        self.image_pins=[]
        self.pg_ready=self.bootstrapped=False
    def arm(self,held,owned):
        self.identity()
        need(self.refs is None and not self.image_pins and set(owned)=={'network','volume'}
            and owned['network']['project']==self.roots.project and len(held)==2)
        keys=set()
        base=set()
        try:
            for n,refs in zip((7,9),held):
                refs._check()
                need(_pin(refs.pins[()][0])==self.roots.root and len(refs.subject)==7*n)
                layers={p[-1] for p in refs.subject if p[:-1]==CACHE}
                need(len(layers)==n and base.isdisjoint(layers))
                base.update(layers)
                for path in refs.subject:
                    fd,st=refs.pins[path]
                    key=_pin(fd)
                    need(key[2]==self.roots.root[2] and key[:2]==(st.st_dev,st.st_ino)
                        and key not in keys and os.fstat(fd).st_nlink>0)
                    keys.add(key)
                    self.image_pins.append((os.dup(fd),key))
            need(len(keys)==112)
            self.roots.arm(owned['volume'],base)
            self.refs=held
            return self.assert_bound()
        except BaseException:
            self.close()
            raise
    def pgdata_mapped(self):
        self.assert_bound()
        need(self.refs and not self.pg_ready and self.roots.used=={'db'}
            and self.daemon.mapped_clients()==self.ids
            and self.roots.pgdata_mapped(self.ids[70]) is True)
        self.pg_ready=True
        return True
    def prove_unlinked(self):
        need(self.refs and len(self.image_pins)==112 and self.daemon.stopped
            and all(_pin(fd)==k and os.fstat(fd).st_nlink==0 for fd,k in self.image_pins))
        return self.roots.prove_unlinked()
    def close(self):
        while self.image_pins:os.close(self.image_pins.pop()[0])
    @property
    def live_until(self):return min(self.daemon.until,self._until())
    def verify_peer(self,pid,uid,gid):return self.daemon.verify_peer(pid,uid,gid)
    def identity(self):
        self.daemon.check()
        self.journal.check()
        need(time.monotonic()<self.live_until and self.bridge.project==self.roots.project)
        return True
    def assert_bound(self):
        self.identity()
        # Bridge and process pins cannot attest continuous role exclusion.
        # This is deliberately not pluggable with a fake success callback.
        raise RuntimeError('EXCLUSIVE_WHOLE_JOB_AUTHORITY_UNPROVEN')
    def observe_inside(self,call,before,project,network,phase,inspected,owned,images,proxy_sha):
        self.identity()
        need(proxy_sha==PROXY_SHA)
        answer=self.bridge.observe_inside(call,before,project,network,phase,inspected,owned,images,proxy_sha)
        self.identity()
        return answer
    def editor_listener_bound(self):
        self.identity()
        need(not self.bridge.closed and self.bridge.site is True)
        return True
    def hold_phase(self,phase,owned):
        self.identity()
        expect=self.bridge.loop.PHASES[phase]
        need(set(owned)=={'network','volume',*expect} and set(self.roots.roles)==set(expect))
        for role in expect:need(self.roots.roles[role]['id']==owned[role]['id'])
        self.roots.check()
        if 'db' in expect and self.pg_ready:self.roots.pgdata_mapped(self.ids[70])
        return self.assert_bound()
    def before_create(self,role,owned):
        need(self.refs and role in ROLES and self.roots.used==set(ROLES[:ROLES.index(role)])
             and (role=='db' or self.pg_ready)
             and (role in ('db','migrate') or self.bootstrapped))
        return self.hold_phase({'db':'empty','migrate':'db','api_a':'db','api_b':'a'}[role],owned)
    def before_start(self,role,receipt):
        self.identity()
        self.roots.capture(role,receipt,self.chains['db' if role=='db' else 'runtime'])
        return self.assert_bound()
    def _active(self,role,receipt):
        self.identity()
        held=self.roots.roles[role]
        need(receipt==dict(project=self.roots.project,type='container',service=role,id=held['id'],token=held['token']))
        self.roots.check()
    def wait_role(self,role,receipt):
        self._active(role,receipt)
        raise RuntimeError('CONTINUOUS_ROLE_BUDGET_UNPROVEN')
    def web_only(self,role,receipt):
        self._active(role,receipt)
        need(role in ('api_a','api_b'))
        raise RuntimeError('WEB_PROCESS_UNPROVEN')
    def bootstrap_teacher(self,env):
        need(self.assert_bound() is True and self.pg_ready and not self.bootstrapped
            and self.roots.used=={'db','migrate'} and set(self.roots.roles)=={'db'}
            and self.roots.pgdata_mapped(self.ids[70]) is True)
        self.bootstrapped=True
        result=self.bridge.bootstrap_teacher(env)
        need(self.assert_bound() is True and self.roots.pgdata_mapped(self.ids[70]) is True)
        return result
    def before_stop(self,role,receipt):
        self._active(role,receipt)
        need(role in SERVING and role==[r for r in SERVING if r in self.roots.roles][-1])
        return self.assert_bound()
    def stopped(self,role,receipt):
        self._active(role,receipt)
        raise RuntimeError('EXIT_UNPROVEN')
    def before_release(self,role,receipt):return self.stopped(role,receipt)
    def released(self,role,receipt):
        self.identity()
        return self.roots.released(role,receipt)
    def dispose_owned_state(self,held,owned):
        self.hold_phase('empty',owned)
        raise RuntimeError('POPULATED_WHOLE_SCOPE_DISPOSAL_UNPROVEN')

