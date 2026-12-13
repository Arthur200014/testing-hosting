"""Pin one newly created private, non-hosted SCALE07 role staging directory.
This is a binding witness only. Never unlink an observed path by name, never
delete objects; disposal needs its own continuously authorized private owner.
"""
from pathlib import Path
import os, re, stat
from scale07_private_monitor import _pin,need

COMMON={'browsers','node','worker'}
PRIVATE={'source','worker-home','worker-tmp','admin'}
SLOTS=COMMON|PRIVATE

def _safe(p):
    return p.is_absolute() and p.resolve()==p and re.fullmatch('/tmp/scale07-[a-f0-9]{24}',str(p))

def _unique(fd):
    need(os.fstat(fd).st_nlink>0 and not os.get_inheritable(fd))
    return _pin(fd)

class StagePins:
    """The outside owner can retain O_PATH references even after mapped UIDs
    take over private 0700 folders. The scope is never recreated/adopted.
    The uid translation comes from the original authenticated user map.
    """
    def __init__(self):
        need(os.geteuid()==os.getuid()>0 and os.getegid()==os.getgid()>0)
        self.path=Path('/tmp')/('scale07-'+os.urandom(12).hex())
        need(_safe(self.path) and not os.statvfs(self.path.parent).f_flag&os.ST_NOEXEC)
        self.fd=None;self.pins={}
        self.owner=os.getpid()
        self.parent=os.open('/tmp',os.O_CLOEXEC|os.O_NOFOLLOW|os.O_DIRECTORY|os.O_RDONLY)
        try:
            os.mkdir(self.path.name,0o700,dir_fd=self.parent)
            self.fd=os.open(self.path.name,os.O_CLOEXEC|os.O_NOFOLLOW|os.O_DIRECTORY|os.O_RDONLY,dir_fd=self.parent)
            self.root=_unique(self.fd)
            s=os.fstat(self.fd)
            need(self.root[2]==_pin(self.parent)[2] and s.st_uid==os.getuid() and s.st_gid==os.getgid()
                and stat.S_IMODE(s.st_mode)==0o700 and not os.listdir(self.fd))
            # Only this newly created empty directory. Access to the contents
            # is governed separately; there is never a directory listing for others.
            os.fchmod(self.fd,0o711)
            self.check()
        except BaseException:
            self.close()
            raise
    def check(self,*,between=False):
        need(os.getpid()==self.owner and _unique(self.fd)==self.root and _safe(self.path))
        s=os.fstat(self.fd)
        need(stat.S_IMODE(s.st_mode)==0o711 and (s.st_uid,s.st_gid)==(os.getuid(),os.getgid())
            and os.path.samestat(s,os.stat(self.path.name,dir_fd=self.parent,follow_symlinks=False)))
        names=set(os.listdir(self.fd))
        need(names.issubset(SLOTS) and (names==set(self.pins) or between))
        for name,(fd,k,ids,mode) in self.pins.items():
            t=os.fstat(fd)
            need(_unique(fd)==k and _pin(fd)[2]==self.root[2] and (t.st_uid,t.st_gid)==ids
                and stat.S_IMODE(t.st_mode)==mode)
            fresh=os.open(name,os.O_CLOEXEC|os.O_NOFOLLOW|os.O_DIRECTORY|os.O_PATH,dir_fd=self.fd)
            try:need(_unique(fresh)==k)
            finally:os.close(fresh)
        return True
    def bind(self,slot,ids):
        """One first handoff per slot. The launcher must check the receipt of
        that actual creation. A census is not a substitute for that receipt.
        """
        need(slot in SLOTS and slot not in self.pins)
        self.check(between=True)
        mode=0o755 if slot in COMMON else 0o700
        if slot in COMMON:
            need(ids==(os.getuid(),os.getgid()))
        else:
            need(len(ids)==2 and all(type(x) is int and x>0 for x in ids)
                 and ids[0]!=os.getuid() and ids[1]!=os.getgid())
            for key,(_,_,old,_) in self.pins.items():
                if key in COMMON:continue
                if (key=='admin')==(slot=='admin'):need(old==ids)
                else:need(all(a!=b for a,b in zip(ids,old)))
        fd=os.open(slot,os.O_PATH|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=self.fd)
        try:
            p=_unique(fd)
            need(p[2]==self.root[2] and all(x[1]!=p for x in self.pins.values()))
            self.pins[slot]=(fd,p,ids,mode)
            self.check(between=True)
        except BaseException:
            self.pins.pop(slot,None)
            os.close(fd)
            raise
    def disposed(self):
        need(os.getpid()==self.owner and set(self.pins)==SLOTS and _pin(self.fd)==self.root and
          not os.fstat(self.fd).st_nlink and not os.path.lexists(self.path))
        need(all(_pin(fd)==p and not os.fstat(fd).st_nlink for fd,p,_,_ in self.pins.values()))
        return {'roleRootLinksGone':len(self.pins),'stageRootGone':True,'allContentsDisposed':'NOT_PROVEN'}
    def close(self):
        for fd,_,_,_ in self.pins.values():os.close(fd)
        self.pins.clear()
        if self.fd is not None:os.close(self.fd);self.fd=None
        if self.parent is not None:os.close(self.parent);self.parent=None

