"""Inner Linux transport. A connected child is NOT runtime admission.

The independently admitted supervisor must spawn the fixed reviewed entry alone
with close_fds=True, stdin=child_end, no other inherited channel, no ambient
env/Engine, and a distinct ordinary mapped UID. It supplies OS-based checks and
the closed method dispatcher. This module has no Docker command or grant issuer.
"""
import array
import json
import os
from pathlib import Path
import re
import select
import signal
import socket
import stat
import struct
import subprocess
from time import monotonic

MAX = 1 << 20
STEPS = ('preflight','dbOnly','bootstrap','beforeA','healthA','beforeB',
         'healthB','journal','ordinary','site','rooms')
METHODS = dict(preflight={'resolveCompose':1}, dbOnly={'records':0,'guardedExchange':1,'persist':2,
    'dbReceipt':0, 'requireBound':2}, bootstrap={'bootstrapTeacher':1},
    beforeA={'inspectDb':0,'settings':0,'requireBound':2},healthA={},
    beforeB={'inspectDb':0,'settings':0,'requireBound':2},healthB={},
    journal={'requireBound':2},ordinary={'requireBound':2,'inventory':0,'execute':2},
    site={'assertBrowser':0},rooms={'assertBrowser':0},close={'closeObserver':0})
MANY={'assertOwnedScope':2048,'guardedExchange':96,'persist':4,'requireBound':2,'inventory':2,'execute':32,'assertBrowser':32}
class Unproved(RuntimeError): pass
def need(test):
    if not test: raise Unproved('LEASE_CHANNEL_UNPROVEN')

def pair():
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_STREAM|socket.SOCK_CLOEXEC)
    a.setsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED,1)
    return a,b

def _unique(items):
    result={}
    for k,v in items:
        need(k not in result)
        result[k]=v
    return result

def _invalid(_):
    raise Unproved('LEASE_CHANNEL_UNPROVEN')

def _int(x):
    v=int(x);need(abs(v)<2**53);return v

def _json(data):
    return json.loads(data.decode('utf-8'),object_pairs_hook=_unique,
                      parse_constant=_invalid,parse_float=_invalid,parse_int=_int)

def _cred(s,n,expected):
    # SO_PEERCRED on a socketpair only identifies its creator. Require the
    # actual sending child on *each* fragment, including the frame length.
    b,meta,flags,_=s.recvmsg(n,socket.CMSG_SPACE(12)+socket.CMSG_SPACE(253*4),socket.MSG_CMSG_CLOEXEC)
    for level,typ,data in meta:
        if level==socket.SOL_SOCKET and typ==socket.SCM_RIGHTS:
            fds=array.array('i');fds.frombytes(data)
            for x in fds: os.close(x)
    need(b and not flags&(socket.MSG_CTRUNC|socket.MSG_TRUNC) and
         meta==[(socket.SOL_SOCKET,socket.SCM_CREDENTIALS,struct.pack('3i',*expected))])
    return b

def _alive(fd,pid):
    poll=select.poll();poll.register(fd,select.POLLIN)
    need(not poll.poll(0) and [int(l.split()[1]) for l in
        Path('/proc/self/fdinfo',str(fd)).read_text().splitlines() if l.startswith('Pid:')]==[pid])

def _proc(pid):
    p=Path('/proc',str(pid))
    stats=(p/'stat').read_text().rsplit(')',1)[1].split()
    ids={r.split(':',1)[0]:tuple(map(int,r.split()[1:])) for r in (p/'status').read_text().splitlines()
         if r.startswith(('Uid:','Gid:','NSpid:'))}
    return (int(stats[1]),int(stats[19]),ids['Uid'],ids['Gid'],ids['NSpid'])

class WorkerChannel:
    """Opened only for a direct, already pinned Node child of the inner monitor.
    'until' returns an absolute monotonic deadline; never restart it per frame.
    'dispatch' independently validates semantics; no generic commands, paths or
    caller-selected socket are implemented by this transport.
    """
    def __init__(self,child,channel,node,entry,until,dispatch,assert_bound,*,uid,gid):
        self.child,self.s,self.until,self.dispatch,self.bound=child,channel,until,dispatch,assert_bound
        self.owner=os.getpid()
        self.id=self.pos=0
        self.failed=self.busy=self.closed=False
        self.fd=None
        self.project=None
        self.cred=(child.pid,uid,gid)
        self.node,self.entry=Path(node),Path(entry)
        self.sock=os.fstat(channel.fileno())
        self.started=monotonic()
        try:
            need(isinstance(child,subprocess.Popen) and child.poll() is None and uid>0 and gid>0 and
                 all(x.is_absolute() and x.resolve()==x and x.is_file() for x in (self.node,self.entry)))
            need(channel.family==socket.AF_UNIX and channel.type==socket.SOCK_STREAM and
                 not channel.getsockname() and not channel.getpeername() and not channel.get_inheritable()
                 and stat.S_ISSOCK(self.sock.st_mode) and channel.getsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED)==1)
            self.fd=os.pidfd_open(child.pid)
            self.fact=_proc(child.pid)
            need(self.fact[0]==self.owner and self.fact[2:4]==((uid,)*4,(gid,)*4))
            self.identities=[x.stat() for x in (self.node,self.entry)]
            # Synchronize after exec + libuv argv relocation, before any
            # challenge or grant. A transient /proc/<pid>/cmdline read just
            # after Popen is not an authoritative Node entry identity.
            _alive(self.fd,child.pid)
            ready=_json(self._exact(int.from_bytes(self._exact(4),'big')))
            need(ready=={'ready':child.pid})
            self._check()
            rnd=os.urandom(32).hex()
            self._send({'challenge':rnd})
            need(self._get()=={'challenge':rnd,'pid':child.pid})
            x=self._get()
            need(set(x)=={'id','op','method','args'} and type(x['id']) is int and x['id']==1
                and x['op']=='bind' and x['method']=='bindProject' and type(x['args']) is list and
                len(x['args'])==1 and re.fullmatch('tas-scale07-[a-f0-9]{24}',x['args'][0]))
            self.project=x['args'][0]
            self.id=1
            self._send(dict(id=self.id,ok=True,value=True))
        except BaseException:
            self.abort()
            raise Unproved('WORKER_BIND_UNPROVEN') from None

    def _remain(self):
        remaining=min(self.until(),self.started+1080)-monotonic()
        need(0<remaining<=1080)
        return remaining

    def _check(self):
        need(self.owner==os.getpid() and not self.closed and self.child.poll() is None)
        self._remain()
        _alive(self.fd,self.child.pid)
        need(self.fact==_proc(self.child.pid) and os.path.samestat(self.sock,os.fstat(self.s.fileno())))
        p=Path('/proc',str(self.child.pid))
        need(os.path.samestat(self.identities[0],(p/'exe').stat()) and
             all(os.path.samestat(pin,path.stat()) and pin.st_ctime_ns==path.stat().st_ctime_ns
                 for pin,path in zip(self.identities,(self.node,self.entry))) and
             (p/'cmdline').read_bytes()==os.fsencode(self.node)+b'\0'+os.fsencode(self.entry)+b'\0')
        need(self.bound() is True)
        _alive(self.fd,self.child.pid)

    def _send(self,x):
        self._check()
        raw=json.dumps(x,separators=(',',':'),allow_nan=False).encode()
        need(0<len(raw)<=MAX)
        self.s.settimeout(self._remain())
        self.s.sendall(len(raw).to_bytes(4,'big')+raw)
        self._check()

    def _exact(self,n):
        need(0<n<=MAX)
        raw=bytearray()
        while len(raw)<n:
            self.s.settimeout(self._remain())
            raw.extend(_cred(self.s,n-len(raw),self.cred))
        return raw

    def _get(self):
        self._check()
        raw=self._exact(int.from_bytes(self._exact(4),'big'))
        self._check()
        x=_json(raw)
        need(type(x) is dict)
        return x

    def _drive(self,op):
        calls={}
        self.id+=1
        self._send(dict(step=op,id=self.id))
        while True:
            x=self._get()
            self.id+=1
            need(type(x.get('id')) is int and self.id==x['id']<=4096 and x['op']==op)
            if set(x)=={'id','op','done','evidence'}:
                if x['done'] is False and x['evidence'] is None:
                    self.failed=True
                    raise Unproved('WORKER_PHASE_UNPROVEN')
                r=x['evidence']
                need(x['done'] is True and type(r) is dict and r.get('op')==('closed' if op=='close' else op)
                     and r.get('runtimeAdmission')=='BLOCKED' and r.get('productAcceptance')=='NOT_RUN')
                return r
            need(set(x)=={'id','op','method','args'} and type(x['args']) is list)
            m,args=x['method'],x['args']
            methods=METHODS[op]
            calls[m]=calls.get(m,0)+1
            need(calls[m]<=MANY.get(m,1))
            if m=='assertOwnedScope':
                need(op!='close' and args==[self.project])
            else:
                need(m in methods and len(args)==methods[m])
            self._check()
            value=self.dispatch(op,m,args)
            self._check()
            self._send(dict(id=self.id,ok=True,value=value))

    def step(self,op):
        try:
            need(not self.closed and not self.failed and not self.busy and self.pos<len(STEPS) and op==STEPS[self.pos])
            self.busy=True;self.pos+=1
            return self._drive(op)
        except BaseException:
            if not self.failed: self.abort()
            raise Unproved('WORKER_PHASE_UNPROVEN') from None
        finally:
            self.busy=False

    def close(self):
        try:
            need(not self.closed and not self.busy)
            self.busy=True
            r=self._drive('close')
            self._send({'end':self.id})
            self.s.shutdown(socket.SHUT_WR)
            self.s.settimeout(min(5.,self._remain()))
            need(self.s.recv(1)==b'' and self.child.wait(timeout=min(5.,self._remain()))==0)
            poll=select.poll();poll.register(self.fd,select.POLLIN)
            need(poll.poll(0) and self.bound() is True)
            self.closed=True
            self.s.close();os.close(self.fd)
            return r
        except BaseException:
            self.abort()
            raise Unproved('WORKER_CLOSE_UNPROVEN') from None

    def abort(self):
        if self.closed:return
        self.failed=self.closed=True
        self.s.close()
        if self.fd is not None:
            try:
                if self.owner==os.getpid() and self.child.poll() is None:
                    try:
                        _alive(self.fd,self.child.pid)
                        signal.pidfd_send_signal(self.fd,signal.SIGTERM)
                        self.child.wait(timeout=2.)
                    except (ProcessLookupError,subprocess.TimeoutExpired,Unproved):pass
            finally:os.close(self.fd)
        # A forced, unknown or incomplete stop never yields a cleanup receipt.
        # The independent parent still owns cancellation of its whole private job.

