"""Inner worker launcher only, for the later reviewed supervisor.
No factory, admission grant or CLI. Takes the already checked held graph
and pre-existing dedicated read-only stage; never copies or installs files.
"""
from pathlib import Path
import hashlib
import os
import re
import stat
import subprocess
from scale07_lease_channel import WorkerChannel,pair,need
from scale07_supervisor_bridge import InnerWorker

NODE_SHA='33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f'
ENTRY_SHA='a62b787048fba7942ca12c71611c1334076f15c6e7b33e2ed4333ef5b9cd5104'

def layout(stage):
    need(type(stage) is type(Path('/')) and re.fullmatch('/tmp/scale07-[a-f0-9]{24}',str(stage)))
    return (stage/'source',stage/'node/bin/node',stage/'worker/scale07-worker-entry.py',
        stage/'worker/platform/scripts/scale07-private-admission.mjs',
        dict(PATH='/usr/bin:/bin',HOME=str(stage/'worker-home'),TMPDIR=str(stage/'worker-tmp'),
            PLAYWRIGHT_BROWSERS_PATH=str(stage/'browsers'),LANG='C.UTF-8',TZ='UTC',CI='1'))

def _dir(path,owner,mode):
    s=path.lstat()
    need(path.resolve()==path and stat.S_ISDIR(s.st_mode) and s.st_uid==s.st_gid==owner and stat.S_IMODE(s.st_mode)==mode)

def _file(path,digest):
    s=path.lstat()
    need(path.resolve()==path and stat.S_ISREG(s.st_mode) and s.st_uid==s.st_gid==0
        and not s.st_mode&0o7022 and s.st_nlink==1 and 0<s.st_size<=130000000)
    with path.open('rb') as f:
        need(os.path.samestat(s,os.fstat(f.fileno())) and hashlib.sha256(f.read()).hexdigest()==digest)
    return s

def run_worker(stage,entry_sha,inner,until,assert_graph,assert_pins):
    """Call only from the authenticated inner Python monitor; its outer holder
    retains process cleanup irrespective of this call's outcome. The caller
    rechecks the full reviewed module manifest through assert_graph;
    the hashes here are necessary, not sufficient, for a role transition.
    """
    source,node,helper,entry,env=layout(stage)
    need(type(inner) is InnerWorker and os.getresuid()==os.getresgid()==(0,0,0)
         and os.getppid()==1 and os.getpid()>1 and re.fullmatch('[a-f0-9]{64}',entry_sha))
    for k in ('uid_map','gid_map'):
        rows=[tuple(map(int,line.split())) for line in Path('/proc/self',k).read_text().splitlines()]
        need(rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1
             and any(first>0 and ext>0 and first<=1650<first+n for first,ext,n in rows))
    _dir(stage,0,0o711)
    for k in ('source','worker-home','worker-tmp'):_dir(stage/k,1650,0o700)
    for k in ('worker','node','browsers'):_dir(stage/k,0,0o755)
    need(not os.statvfs(stage).f_flag & os.ST_NOEXEC)
    need(assert_graph() is True)
    ns=_file(node,NODE_SHA)
    need(ns.st_size==126954960 and bool(ns.st_mode&0o001))
    _file(helper,ENTRY_SHA)
    _file(entry,entry_sha)
    a,b=pair()
    with a,b:
        child=subprocess.Popen(['/usr/bin/python3','-I','-B',str(helper)],cwd=source,env=env,
            stdin=b,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,close_fds=True,
            user=1650,group=1650,extra_groups=[],umask=0o077,start_new_session=True)
        b.close()
        # The immutable graph is checked before and after the role lifetime.
        # Only pinned role/control roots need a per-frame stat: no test role
        # can modify the graph (mapped owner 0, parent 0711, files 0644).
        worker=WorkerChannel(child,a,node,entry,until,inner.dispatch,assert_pins,uid=1650,gid=1650)
        inner.serve(worker)
        need(worker.closed and child.returncode==0 and assert_graph() is True)

ADMIN_SHA='27f6ec062f36743487b4e5ab1b3b800b2c1d780d4f708cee63b97d0781ec2e1e'
class Admin:
    """Single bootstrap slot under the same approved controller as the worker.
    This is not a continuous DB/process-budget issuer. The enclosing operator
    must authorize the fresh slot strictly after migration + seed connection
    exit and before A. No arbitrary command or inherited Engine descriptors.
    """
    def __init__(self,stage,holder,until,assert_slot):
        layout(stage)
        self.stage,self.holder,self.until,self.assert_slot=stage,holder,until,assert_slot
        self.used=False
    def __call__(self,env):
        import time, signal
        from scale07_admin_fd import _check_fd
        from scale07_lease_channel import _alive
        from scale07_supervisor_bridge import _env
        _env(env)
        need(not self.used and os.getresuid()==os.getresgid()==(0,0,0) and os.getppid()==1
            and self.assert_slot() is True and self.until()>time.monotonic())
        self.used=True
        _check_fd(self.holder)
        _dir(self.stage,0,0o711)
        root=self.stage/'admin'
        _dir(root,1649,0o700)
        need(not os.listdir(root))
        entry=self.stage/'worker/scale07-admin-entry.py'
        _file(entry,ADMIN_SHA)
        _file(entry.with_name('scale07-admin-source.py'),'f1ef993c2d5a32189b43d3690c9cf31779e429cc3a5383201b6224c31e5093a9')
        argv=['/usr/bin/python3','-I','-B',str(entry),*tuple(self.holder)[2:]]
        child=subprocess.Popen(argv,cwd=root,env={**env,'LANG':'C.UTF-8'},
            stdin=self.holder.fd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
            close_fds=True,user=1649,group=1649,extra_groups=[],start_new_session=True,umask=0o077)
        fd=os.pidfd_open(child.pid)
        try:
            _alive(fd,child.pid)
            need(self.assert_slot() is True)
            rc=child.wait(timeout=max(0,self.until()-time.monotonic()))
            need(type(rc) is int and rc==0 and self.assert_slot() is True and time.monotonic()<self.until())
            return dict(exitCode=0,stopped=True,bootstrapOnly=True)
        finally:
            try:
                if child.poll() is None:
                    _alive(fd,child.pid)
                    signal.pidfd_send_signal(fd,signal.SIGTERM)
                    child.wait(timeout=2)
            finally:os.close(fd)

