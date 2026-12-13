"""Inner-only Node and Chromium continuity for the untouched SCALE07 private job.
A necessary witness, *not* an independent admission issuer. No socket opens,
no engine calls, no production access. Captures only already-owned children.
"""
from pathlib import Path
import os, stat
from scale07_lease_channel import _alive, WorkerChannel, need
from scale07_private_monitor import _pin, _process_exited, owned_site
from scale07_worker_launch import layout

def _status(pid):
    return {k:v.split() for k,v in (line.split(':',1) for line in
        Path('/proc',str(pid),'status').read_text().splitlines() if ':' in line)}

def _role_child(status,pid,parent):
    need(status['PPid']==[str(parent)] and status['Pid']==status['NSpid']==[str(pid)]
         and status['Uid']==status['Gid']==['1650']*4 and not status['Groups']
         and status['NoNewPrivs']==['1'] and all(int(status[k][0],16)==0 for k in
            ('CapAmb','CapPrm','CapEff','CapInh')))

def _idle():
    for tab in ('tcp','tcp6'):
        for row in Path('/proc/self/net',tab).read_text().splitlines()[1:]:
            r=row.split()
            need(r[3]!='0A' or int(r[1].split(':')[1],16)!=8768)
    return True

class BrowserWitness:
    """Parent-owned witness on the trusted side of the anonymous transport.
    Only the real pinned JS service decides when to open page(s). It supplies
    no PID/identity/classification data. The OS observation on the direct
    child remains bound until actual exit, including a partial teardown.
    """
    def __init__(self,net,source,stage,control):
        _,self.node,_,self.entry,_=layout(stage)
        need(os.getresuid()==os.getresgid()==(0,0,0) and os.getppid()==1)
        self.control=os.dup(control)
        self.key=_pin(control)
        self.owner=os.getpid()
        self.owner_fact=net.proc(self.owner)
        self.stage,self.net,self.source=stage,net,source
        self.original=None
        self.worker=self.browser=None
        self.endpoint=self.listener=None
        self.retired=False
        self.checks={'site':0,'rooms':0}
    def _checked(self,w):
        need(not self.retired and type(w) is WorkerChannel and self.owner==os.getpid()
          and self.owner_fact==self.net.proc(self.owner) and self.owner_fact[0]==1
          and self.key==_pin(self.control))
        root=os.fstat(self.control)
        need(root.st_uid==root.st_gid==0 and root.st_nlink>0 and stat.S_ISDIR(root.st_mode)
             and stat.S_IMODE(root.st_mode)==0o700)
        w._check()
        pid=w.child.pid
        need(w.node==self.node and w.entry==self.entry and w.cred==(pid,1650,1650))
        _role_child(_status(pid),pid,self.owner)
        fact=self.net.proc(pid)
        need(fact[0]==self.owner and fact[3]==self.owner_fact[3])
        if self.worker is None:self.worker=w;self.original=fact
        need(self.worker is w and fact==self.original)
        _alive(w.fd,pid)
        return pid
    def before(self,w,op):
        pid=self._checked(w)
        if self.browser is None:
            need(op!='rooms' and not self.net.children(pid) and _idle())
        else:
            need(op in ('rooms','close') and self.verify(w,'observe') is True)
    def verify(self,w,op):
        pid=self._checked(w)
        need(op in ('site','rooms','observe') and owned_site(w))
        inode,=[int(r[9]) for line in Path('/proc/self/net/tcp').read_text().splitlines()[1:]
            if (r:=line.split())[3]=='0A' and r[1]=='0100007F:2240']
        if self.listener is None:self.listener=inode
        need(self.listener==inode>0)
        if self.browser is None:
            need(op=='site')
            browser,=self.net.children(pid)
            fd=os.pidfd_open(browser)
            self.browser=(browser,fd)
        browser,fd=self.browser
        _alive(fd,browser)
        need(self.net.children(pid)=={browser})
        _role_child(_status(browser),browser,pid)
        key=self.source.observe_child(self.stage/'browsers',self.stage/'worker-tmp',pid,browser,fd)
        if self.endpoint is None:self.endpoint=key
        need(key==self.endpoint and self._checked(w)==pid and self.net.children(pid)=={browser})
        if op in self.checks:
            self.checks[op]+=1
            need(self.checks['site']==1 and self.checks['rooms']<=16)
        return True
    def after(self,w,op):
        if op=='close':
            need(self.worker is w and w.closed and w.child.returncode==0 and not self.retired
                 and _idle() and (self.browser is None or _process_exited(self.browser[1])))
            self.retired=True
        elif op in self.checks:
            need(self.checks[op]==(1 if op=='site' else 16) and self.verify(w,'observe'))
        else:
            need(self.browser is None and _idle() and not self.net.children(self._checked(w)))
        return True
    def close(self):
        if self.browser is not None:os.close(self.browser[1]);self.browser=None
        if self.control is not None:os.close(self.control);self.control=None
