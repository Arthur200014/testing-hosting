"""SCALE07: private-scope disposal only. No CLI, Docker call or admission flag.

The job owns the runner/controller. Every untrusted test client has a separate
identity and/or private container filesystem and no inherited control FD. An
unrelated writer with host runner credentials is NOT in this trust boundary.
The same inner monitor remains alive after the last client + dockerd exit.
It can remove its own mapped PG and VFS inodes without host root or mounts.
Any discrepancy is terminal: no broader retry, recursive fallback or by-name
volume API. Launcher state is deliberately left until the launcher exits.
"""
from pathlib import Path
import contextlib
import hashlib
import os
import re
import stat
import time

from scale07_private_monitor import _pin, _alive, _process_exited, need
from scale07_stage_pins import _safe, SLOTS
from scale07_supervisor_bridge import Link

HOME=Path('/home/runner/work/testing-hosting/testing-hosting')
DIRECTORY=os.O_CLOEXEC|os.O_NOFOLLOW|os.O_RDONLY|os.O_DIRECTORY
POINT=os.O_CLOEXEC|os.O_NOFOLLOW|os.O_PATH
MAX_ITEMS=600000
MAX_DEPTH=96

def _mounts(paths):
    for line in Path('/proc/self/mountinfo').read_bytes().splitlines():
        # mountinfo encodes tabs, spaces, newlines and backslash as octal
        root,point=line.split()[3:5]
        for field in (root,point):
            field=re.sub(rb'\\([0-7]{3})',lambda m:bytes([int(m[1],8)]),field)
            for path in paths:
                target=os.fsencode(path)
                need(field!=target and not field.startswith(target+b'/'))

def _clock(stop):
    need(0<stop-time.monotonic()<=1080)

@contextlib.contextmanager
def _entry(parent,name,flags):
    need(name not in ('','.','..') and '/' not in name)
    fd=os.open(name,flags,dir_fd=parent)
    try:yield fd
    finally:os.close(fd)

def _fixed(st):
    return st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid

def _names(fd):
    names=sorted(os.listdir(fd))
    need(len(names)<=MAX_ITEMS)
    return names

def _stat(fd,name):
    return os.stat(name,dir_fd=fd,follow_symlinks=False)

class _Census:
    """Precompute a complete digest per directory (not a list of name prefixes).
    Aliases are counted and must be internal to the *same* private tree. A link
    is unlinked, never followed. Contents, symlink payloads and names never
    leave the process. Re-check the inode on every open and link count after
    every unlink. Directories hash their pre-descent metadata, then their own
    zero-link receipt, so child removals can't be confused with substitution.
    """
    def __init__(self,fd,stop):
        self.stop=stop
        self.top=_pin(fd)
        self.dirs={}
        self.links={}
        self.count=0
        self.retired=0
        self._scan(fd,0)
        need(all(cnt==initial for initial,cnt in self.links.values()))
        self.links={k:v[0] for k,v in self.links.items()}
    def _mode(self,st):
        need(st.st_dev==self.top[0] and st.st_nlink>0 and
            (stat.S_ISDIR(st.st_mode) or stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode)))
    def _entries(self,fd,first):
        _clock(self.stop)
        pin=_pin(fd)
        need(pin[0]==self.top[0] and pin[2]==self.top[2])
        g=hashlib.sha256()
        entries=[]
        for name in _names(fd):
            if not len(entries)%128:_clock(self.stop)
            st=_stat(fd,name)
            self._mode(st)
            key=st.st_dev,st.st_ino
            directory=stat.S_ISDIR(st.st_mode)
            if first:
                self.count+=1
                need(self.count<=MAX_ITEMS)
                if not directory and st.st_nlink>1:
                    n,k=self.links.get(key,(st.st_nlink,0))
                    need(n==st.st_nlink and k<n)
                    self.links[key]=n,k+1
            if not directory and key in self.links:
                if not first:need(st.st_nlink==self.links[key])
                stamp=None # removing another internal name changes both ctime and nlink
            else:
                stamp=st.st_nlink,st.st_ctime_ns
            g.update(os.fsencode(name)+b'\0')
            g.update(repr((_fixed(st),st.st_size,st.st_mtime_ns,stamp)).encode('ascii')+b'\0')
            entries.append((name,st))
        signature=g.digest()
        if first:
            need(pin not in self.dirs)
            self.dirs[pin]=signature
        else:need(self.dirs.pop(pin)==signature)
        return entries
    def _scan(self,fd,depth):
        need(depth<MAX_DEPTH)
        for name,st in self._entries(fd,True):
            if stat.S_ISDIR(st.st_mode):
                with _entry(fd,name,DIRECTORY) as child:
                    need(_fixed(os.fstat(child))==_fixed(st))
                    self._scan(child,depth+1)
    def _erase_children(self,fd,depth):
        need(depth<MAX_DEPTH)
        for name,st in self._entries(fd,False):
            if not self.retired%128:_clock(self.stop)
            directory=stat.S_ISDIR(st.st_mode)
            with _entry(fd,name,DIRECTORY if directory else POINT) as child:
                held=os.fstat(child)
                need(_fixed(held)==_fixed(st) and _pin(child)[2]==self.top[2])
                key=st.st_dev,st.st_ino
                if directory:
                    self._erase_children(child,depth+1)
                    need(not os.listdir(child) and _fixed(_stat(fd,name))==_fixed(held))
                    os.rmdir(name,dir_fd=fd)
                    need(not os.fstat(child).st_nlink)
                else:
                    n=self.links.get(key,1)
                    need(held.st_nlink==n and (held.st_size,held.st_mtime_ns)==(st.st_size,st.st_mtime_ns)
                        and (key in self.links or st.st_ctime_ns==held.st_ctime_ns)
                        and _fixed(_stat(fd,name))==_fixed(held))
                    os.unlink(name,dir_fd=fd)
                    need(os.fstat(child).st_nlink==n-1)
                    if key in self.links:self.links[key]-=1
                self.retired+=1
        need(not os.listdir(fd))
    def empty(self,fd):
        need(_pin(fd)==self.top and self.retired==0)
        self._erase_children(fd,0)
        need(self.retired==self.count and not self.dirs and not any(self.links.values()))
        os.fsync(fd)
        _clock(self.stop)
        return self.count

def _remove_empty(parent,name,fd):
    need(not os.listdir(fd) and _fixed(_stat(parent,name))==_fixed(os.fstat(fd))
         and _pin(fd)[2]==_pin(parent)[2])
    os.rmdir(name,dir_fd=parent)
    need(not os.fstat(fd).st_nlink)
    os.fsync(parent)

def retirement_link(original,until,verify):
    """Both reliable peers retain a duplicate before finish_monitor. No parallel
    readers: transfer only after the final response of the worker protocol."""
    need(type(original) is Link)
    original.guard()
    return Link(original.s.dup(),until,original.peer,verify)

def _ids(fd):
    return [str(x) for x in _pin(fd)[:2]]

def _owner(pid,net):
    # No host pid inventory. This test precedes ALL namespace-local child reads.
    need(os.getpid()==pid and pid>1 and os.getppid()==1
        and os.getresuid()==os.getresgid()==(0,0,0))
    for k in ('uid_map','gid_map'):
        rows=[tuple(map(int,l.split())) for l in Path('/proc/self',k).read_text().splitlines()]
        need(len(rows)>1 and rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1
             and rows[1][0]==1 and rows[1][1]>0 and sum(n for _,_,n in rows[1:])>=65536)
    fact=net.proc(pid)
    need(fact[0]==1 and fact[2]==(pid,) and net.proc(1)[3]==fact[3])
    return fact

class MappedRoots:
    """Construct in the same authenticated inner owner *before* dockerd.
    The controller must supply both identities over the original link
    independently of what this process sees. Neither helper takes a path
    from a caller-selected cleanup message or a name reported by a client.
    """
    def __init__(self,net,root,stage,identities,until):
        self.pid=os.getpid()
        self.owner=_owner(self.pid,net)
        self.until=until
        self.net=net
        self.spent=False
        self.fds=[]
        self.bound=None
        self.daemon=None
        self.paths=(root,stage)
        _clock(until())
        need(_safe(stage) and root.parent==HOME and root.resolve()==root
             and re.fullmatch('scale07-[a-z0-9_]{8}',root.name)
             and not net.children(self.pid) and net.children(1)=={self.pid})
        _mounts(self.paths)
        try:
            self.r=self._open(root)
            self.tmp=self._open(stage.parent)
            self.s=self._open(stage.name,self.tmp)
            need(identities==[_ids(self.r),_ids(self.s)] and self.r!=self.s
                 and _pin(self.tmp)[2]==_pin(self.s)[2])
            self.original=_pin(self.r),_pin(self.s)
            self._roots()
            need(set(os.listdir(self.s))=={'browsers'} and
                not {'data','engine.sock','daemon.pid','exec','paired.jsonl','image.jsonl'}.intersection(os.listdir(self.r)))
            self.b=self._open('browsers',self.s)
            os.mkdir('data',0o700,dir_fd=self.r)
            self.d=self._open('data',self.r)
            need(not os.listdir(self.d) and _pin(self.d)[2]==_pin(self.r)[2])
            self.data=_pin(self.d)
        except BaseException:
            self.close()
            raise
    def _open(self,name,parent=None):
        fd=os.open(name,DIRECTORY,dir_fd=parent)
        self.fds.append(fd)
        return fd
    def _roots(self):
        need(_owner(self.pid,self.net)==self.owner)
        _clock(self.until())
        for fd,identity,path,mode in zip((self.r,self.s),self.original,self.paths,(0o700,0o711)):
            s=os.fstat(fd)
            need(_pin(fd)==identity and path.resolve()==path and os.path.samestat(path.lstat(),s)
                 and s.st_uid==s.st_gid==0 and stat.S_IMODE(s.st_mode)==mode)
    def bind_roles(self):
        """Must complete before starting either untrusted client or dockerd."""
        self._roots()
        need(self.bound is None and not self.net.children(self.pid) and set(os.listdir(self.s))==SLOTS)
        roles={}
        for name in sorted(SLOTS):
            uid=1649 if name=='admin' else 1650 if name in ('source','worker-home','worker-tmp') else 0
            fd=self.b if name=='browsers' else self._open(name,self.s)
            st=os.fstat(fd)
            need(st.st_uid==st.st_gid==uid and _pin(fd)[2]==self.original[1][2]
                and stat.S_IMODE(st.st_mode)==(0o700 if uid else 0o755)
                and os.path.samestat(_stat(self.s,name),st))
            roles[name]=fd
        self.bound=roles
        return _ids(self.d),{n:_ids(fd) for n,fd in roles.items()}
    def bind_daemon(self,child,peer,containerd):
        self._roots()
        need(self.bound is not None and not self.spent and self.daemon is None
            and peer[0]==child.pid and child.poll() is None)
        for (pid,fd,fact),parent in zip((peer,containerd),(self.pid,child.pid)):
            _alive(fd,pid)
            need(self.net.proc(pid)==fact and fact[0]==parent and fact[3]==self.owner[3])
        self.daemon=(child,peer,containerd)
    def _quiescent(self):
        self._roots()
        need(self.daemon and self.daemon[0].poll()==0 and all(_process_exited(fd) for _,fd,_ in self.daemon[1:])
             and self.net.children(1)=={self.pid} and not self.net.children(self.pid)
             and not {'engine.sock','daemon.pid'}.intersection(os.listdir(self.r)))
        # Every descendant still present would either retain a parent or be
        # adopted by this private init. No same-UID host process search.
        _mounts(self.paths)
        need(self.data==_pin(self.d) and os.path.samestat(_stat(self.r,'data'),os.fstat(self.d))
             and set(self.bound)==set(os.listdir(self.s))==SLOTS)
        for name,fd in self.bound.items():
            need(os.path.samestat(_stat(self.s,name),os.fstat(fd)))
    def finish(self,link):
        """Dedicated final exchange after the original Node + browser exits.
        No second attempt is ever allowed after a surprise or timeout.
        """
        need(type(link) is Link and self.daemon and not self.spent)
        self.spent=True
        self._roots()
        child,peer,containerd=self.daemon
        need(child.poll() is None and self.net.children(self.pid)=={child.pid})
        for pid,fd,_ in (peer,containerd):_alive(fd,pid)
        link.send('last-child',_ids(self.d))
        need(child.wait(timeout=max(0,self.until()-time.monotonic()))==0)
        self._quiescent()
        link.send('services-exited',0)
        _,permit=link.read('retire-bound')
        need(permit==[_ids(self.r),_ids(self.s),_ids(self.d)])
        self._quiescent()
        data=_Census(self.d,self.until())
        roles=_Census(self.s,self.until())
        self._quiescent()
        count=data.empty(self.d)
        _remove_empty(self.r,'data',self.d)
        n=roles.empty(self.s)
        _remove_empty(self.tmp,self.paths[1].name,self.s)
        need(all(not os.fstat(fd).st_nlink for fd in (self.s,self.d,*self.bound.values())))
        need(_owner(self.pid,self.net)==self.owner and not self.net.children(self.pid)
             and self.net.children(1)=={self.pid})
        link.send('retired',[count,n])
        need(link.read('observed-unlinked')==('observed-unlinked',None))
        return count,n
    def close(self):
        while self.fds:os.close(self.fds.pop())

class Outside:
    """Independently held namespace-side evidence of actual link retirement.
    This is still NOT whole-job proof. The issuer must dispose the dedicated
    remaining launcher envelope after the launcher exits. No release by name.
    """
    def __init__(self,daemon,stage,rootfd,claims):
        from scale07_private_monitor import PinnedDaemon
        from scale07_stage_pins import StagePins
        need(type(daemon) is PinnedDaemon and type(stage) is StagePins and daemon.check()
             and stage.check() and set(stage.pins)==SLOTS and _pin(rootfd)[:2]==daemon.root_id[:2])
        self.daemon,self.stage=daemon,stage
        self.spent=False
        self.root=os.dup(rootfd)
        self.fd=None
        try:
            self.fd=os.open('data',DIRECTORY,dir_fd=self.root)
            need(_pin(self.fd)[2]==_pin(self.root)[2] and
                 list(claims)==[_ids(self.fd),{k:_ids(v[0]) for k,v in stage.pins.items()}])
            self.expected=[_ids(self.root),_ids(self.stage.fd),_ids(self.fd)]
        except BaseException:
            self.close()
            raise
    def stop(self,link,until):
        need(type(link) is Link and not self.spent and self.daemon.check() and self.stage.check())
        self.spent=True
        need(link.read('last-child')==('last-child',self.expected[-1]))
        self.daemon.request_graceful_stop()
        need(link.read('services-exited')==('services-exited',0) and self.daemon.services_dead())
        _mounts((self.daemon.root,self.stage.path))
        need(self.stage.check() and os.path.samestat(_stat(self.root,'data'),os.fstat(self.fd)))
        link.send('retire-bound',self.expected)
        _,counts=link.read('retired')
        need(len(counts)==2 and all(type(n) is int and 0<n<=MAX_ITEMS for n in counts)
            and self.stage.disposed()['stageRootGone'] and not os.fstat(self.fd).st_nlink
            and 'data' not in os.listdir(self.root) and self.daemon.services_dead())
        link.send('observed-unlinked',None)
        need(self.daemon.launcher.wait(timeout=max(0,until()-time.monotonic()))==0)
        need(self.daemon.prove_stopped()['launcherExit']==0)
        return dict(dataEntries=counts[0],stageEntries=counts[1],wholeState='NOT_PROVEN')
    def close(self):
        if self.fd is not None:os.close(self.fd);self.fd=None
        if self.root is not None:os.close(self.root);self.root=None
