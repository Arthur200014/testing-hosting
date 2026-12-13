"""Reversible SCALE07 bridge for a child *born in* the original inner namespace.
Never nsenter, connect to a named endpoint or send Engine descriptors/paths.
The launch pipe (fd 0 forwarded by RootlessKit) stays with the trusted monitor
only long enough to export a new anonymous, one-use relay and admin endpoint.
No transport grants runtime admission; before touching the Engine the enclosing
job must independently establish authority, binary hashes and OS exclusion.
"""
import array
import base64
import hashlib
from copy import deepcopy
import json
import os
import re
import socket
import struct
import time
from scale07_lease_channel import _alive,_cred,_json,need,MAX,STEPS,METHODS,MANY
import scale07_admin_fd as admin

def rendezvous():
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET|socket.SOCK_CLOEXEC)
    a.setsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED,1)
    return a,b

def _deadline(s,until):
    left=until()-time.monotonic()
    need(0<left<=1080)
    s.settimeout(left)

def export_inner(start,until):
    # The listening side gets a fresh connection, not a path. All FDs are
    # non-inheritable. The original launch FD is closed before spawning anyone.
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_STREAM|socket.SOCK_CLOEXEC)
    send,recv=admin.socketpair()
    push,pull=admin.socketpair()
    try:
        for x in (a,b):x.setsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED,1)
        with start,a,send,push:
            _deadline(start,until)
            buf=array.array('i',[a.fileno(),send.fileno(),push.fileno()])
            need(start.sendmsg([b'S07'],[(socket.SOL_SOCKET,socket.SCM_RIGHTS,buf)])==3)
        return b,recv,pull
    except BaseException:
        b.close();recv.close();pull.close()
        raise

def accept_outer(start,until,inner_pin):
    fds=[]
    try:
        pid,pfd=inner_pin
        _alive(pfd,pid)
        with start:
            _deadline(start,until)
            b,meta,flags,_=start.recvmsg(3,socket.CMSG_SPACE(12)+socket.CMSG_SPACE(253*4),socket.MSG_CMSG_CLOEXEC)
            for level,typ,data in meta:
                if level==socket.SOL_SOCKET and typ==socket.SCM_RIGHTS:
                    x=array.array('i');x.frombytes(data);fds.extend(x)
            expected=struct.pack('3i',pid,os.getuid(),os.getgid())
            need(b==b'S07' and len(fds)==3 and len(meta)==2 and not flags&(socket.MSG_CTRUNC|socket.MSG_TRUNC)
                 and (socket.SOL_SOCKET,socket.SCM_CREDENTIALS,expected) in meta)
        with socket.socket(fileno=fds.pop(0)) as link,socket.socket(fileno=fds.pop(0)) as send,socket.socket(fileno=fds.pop(0)) as push:
            need(link.type==socket.SOCK_STREAM and send.type==push.type==socket.SOCK_SEQPACKET)
            for s in (link,send,push):
                need(s.family==socket.AF_UNIX and not s.getsockname() and not s.getpeername()
                   and not s.get_inheritable() and s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12)==expected)
            _alive(pfd,pid)
            return link.dup(),send.dup(),push.dup()
    finally:
        for fd in fds:os.close(fd)

class Link:
    """One sequential original peer. Argument 'check' must recheck the original
    captured ancestry/namespace on each side, not parse a client declaration.
    Parent PID may appear as 0 in a private child. That is not independent proof:
    only the dedicated inherited endpoint and the verified outer pin bind it.
    """
    def __init__(self,sock,until,peer,check):
        self.s,self.until,self.peer,self.check=sock,until,peer,check
        need(sock.family==socket.AF_UNIX and sock.type==socket.SOCK_STREAM and
            sock.getsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED)==1 and not sock.get_inheritable())
        self.inode=os.fstat(sock.fileno())
        self.owner=os.getpid();self.seq=0
    def guard(self):
        need(self.owner==os.getpid() and os.path.samestat(self.inode,os.fstat(self.s.fileno())) and self.check() is True)
        _deadline(self.s,self.until)
    def send(self,kind,value):
        self.guard()
        self.seq+=1;need(self.seq<10000)
        raw=json.dumps([self.seq,kind,value],allow_nan=False,separators=(',',':')).encode('ascii')
        need(0<len(raw)<=MAX)
        self.s.sendall(len(raw).to_bytes(4,'big')+raw)
        self.guard()
    def exact(self,n):
        need(0<n<=MAX)
        r=bytearray()
        while len(r)<n:
            _deadline(self.s,self.until)
            r+=_cred(self.s,n-len(r),self.peer)
        return r
    def read(self,*kinds):
        self.guard()
        seq,k,v=_json(self.exact(int.from_bytes(self.exact(4),'big')))
        self.seq+=1;need(type(seq) is int and seq==self.seq<10000 and k in kinds)
        self.guard()
        return k,v
    def close(self):self.s.close()

def _wire(x):
    return json.dumps(x,ensure_ascii=True,separators=(',',':'),allow_nan=False).encode('ascii')

def _env(e):
    need(type(e) is dict and len(e)==24 and all(type(k) is str and type(v) is str
        and 0<len(k)<=160 and 0<len(v)<=512 and k.isascii() and v.isascii()
        and '\0' not in k+v for k,v in e.items()))
    raw=json.dumps(e,sort_keys=True,allow_nan=False,separators=(',',':')).encode('ascii')
    need(len(raw)<=16384)
    return hashlib.sha256(raw).hexdigest()

def _success(o):
    need(type(o) is dict and o==dict(exitCode=0,stopped=True,bootstrapOnly=True)
        and type(o['exitCode']) is int and o['stopped'] is True and o['bootstrapOnly'] is True)
    return o

class OuterWorker:
    def __init__(self,link,dispatch,*,loop=None):
        self.loop=loop
        self.current=None
        self.nested=set()
        self.live=True
        self.site=False
        self.link,self.route=link,dispatch
        self.busy=self.closed=self.close_ack=self.failed=False
        self.pos=0
        nonce=os.urandom(32).hex()
        link.send('begin',nonce)
        _,intro=link.read('ready')
        need(intro[0]==nonce and len(intro)==2 and re.fullmatch('tas-scale07-[a-f0-9]{24}',intro[1]))
        self.project=intro[1]
    def observe_inside(self,call,before,project,network,phase,inspected,owned,images,proxy_sha):
        need(self.live and not self.busy and self.loop is not None
            and call is self.loop.observe_inside and project==self.project)
        # A failed application step is still a failure. Only an acknowledged
        # close (same relay + observer release + worker exit) permits the
        # non-browser census for reverse teardown, never another work step.
        if self.failed or self.closed:
            need(self.closed and self.close_ack and phase in ('empty','db','a','b'))
        data=projection(before,project,network,phase,inspected,owned,images,proxy_sha)
        self.link.send('observe',data)
        _,result=self.link.read('observed')
        need(result[0]==phase and len(result)==3 and result[2] is (phase=='browser'))
        self.site=result[2]
        return result[1]
    def role(self,operation,name,value):
        need(self.live and not self.busy and operation in ('wait_role','web_only','stopped','phase'))
        self.link.send('role',[operation,name,value])
        need(self.link.read('witnessed')==('witnessed',[operation,name]))
        return True
    def finish_monitor(self):
        need(self.live and self.closed and self.close_ack and not self.site and self.loop is not None)
        self.live=False
        self.link.send('finish',None)
        need(self.link.read('finished')==('finished',None))
        self.link.close()
    def _nested(self,step,method,request):
        need(self.live and self.busy and not self.failed and not self.closed
            and self.current and self.current[:2]==(step,method) and step not in self.nested)
        self.nested.add(step)
        self.link.send('bound',[step,method,request])
        _,reply=self.link.read('result')
        need(reply[:2]==[step,method] and len(reply)==3)
        return reply[2]
    def bound_config(self,spec):
        need(self.current and self.current[:2]==('preflight','resolveCompose'))
        raw=_wire(self.current[2][0])
        need(spec['stdin']==raw and len(raw)<=65536 and b'$' not in raw)
        output=self._nested('preflight','resolveCompose',hashlib.sha256(raw).hexdigest())
        decoded=base64.b64decode(output,validate=True)
        need(0<len(decoded)<=65536 and base64.b64encode(decoded).decode('ascii')==output)
        return decoded
    def bootstrap_teacher(self,env):
        return _success(self._nested('bootstrap','bootstrapTeacher',_env(env)))
    def _invoke(self,op):
        need(not self.busy and not self.closed)
        self.busy=True
        try:
            self.link.send('step',op)
            calls={}
            while True:
                k,v=self.link.read('rpc','report','failed')
                if k=='report':
                    need(v['op']==('closed' if op=='close' else op) and v['runtimeAdmission']=='BLOCKED'
                       and v['productAcceptance']=='NOT_RUN')
                    if op=='close':
                        need(calls=={'closeObserver':1} and v==dict(op='closed',
                             runtimeAdmission='BLOCKED',productAcceptance='NOT_RUN'))
                    return v
                if k=='failed':
                    need(v==op)
                    self.failed=True
                    raise RuntimeError('WORKER_PHASE_UNPROVEN')
                phase,m,args=v
                need(phase==op and type(args) is list)
                calls[m]=calls.get(m,0)+1
                need(calls[m]<=MANY.get(m,1))
                if m=='assertOwnedScope':
                    need(args==[self.project] and op!='close')
                else:need(m in METHODS[op] and len(args)==METHODS[op][m])
                self.current=(op,m,deepcopy(args))
                try:value=self.route(phase,m,args)
                finally:self.current=None
                if op=='close':need(value is True)
                self.link.send('reply',value)
        except BaseException:
            if not self.failed:
                self.closed=True
                self.link.close()
            raise
        finally:self.busy=False
    def step(self,op):
        need(not self.failed and self.pos<len(STEPS) and op==STEPS[self.pos]);self.pos+=1
        return self._invoke(op)
    def close(self):
        result=self._invoke('close')
        self.close_ack=self.closed=True
        return result

class InnerWorker:
    def __init__(self,link,*,proxy=None,veths=None,site=None,resolver=None,admin=None,teacher_environment=None,browser=None,roles=None,make_proxy=None):
        self.roles,self.make_proxy=roles,make_proxy
        self.browser,self.worker=browser,None
        self.resolver,self.admin,self.teacher_environment=resolver,admin,teacher_environment
        self.project=self.services=None
        self.nested=set()
        self.proxy,self.veths,self.site=proxy,veths,site
        self.link=link
        self.active=None
    def dispatch(self,op,method,args):
        need(self.active==op)
        if method=='assertBrowser':
            need(op in ('site','rooms') and args==[] and self.worker and self.browser
                 and self.site(self.worker) is True and self.browser.verify(self.worker,op) is True)
            return True # no Node process handles into outer RPC
        self.link.send('rpc',[op,method,args])
        kind,value=self.link.read('reply','bound')
        if kind=='reply':return value
        need(value[:2]==[op,method] and len(value)==3 and op not in self.nested and len(args)==1)
        self.nested.add(op)
        if (op,method)==('preflight','resolveCompose'):
            raw=_wire(args[0])
            need(len(raw)<=65536 and b'$' not in raw and value[2]==hashlib.sha256(raw).hexdigest()
                 and args[0]['name']==self.project and self.services is None)
            self.services=deepcopy(args[0]['services'])
            reply=self.resolver(self.project,args[0])
            need(type(reply) is bytes and 0<len(reply)<=65536)
            result=base64.b64encode(reply).decode('ascii')
        else:
            need((op,method)==('bootstrap','bootstrapTeacher') and self.services is not None)
            env=self.teacher_environment(self.project,self.services,args[0])
            need(_env(env)==value[2])
            self.services=None
            result=_success(self.admin(env))
        self.link.send('result',[op,method,result])
        return self.link.read('reply')[1]
    def serve(self,worker):
        # WorkerChannel first verifies the actual Node peer on its OWN pair.
        # This second pair remains private to the two Python processes.
        try:
            _,nonce=self.link.read('begin')
            need(re.fullmatch('[a-f0-9]{64}',nonce))
            need(self.worker is None)
            self.worker=worker
            self.project=worker.project
            if self.make_proxy:
                need(self.proxy is None and self.roles and self.browser)
                self.proxy=self.make_proxy(self.project)
            self.link.send('ready',[nonce,worker.project])
            while True:
                kind,op=self.link.read('step','observe','finish','role')
                if kind=='role':
                    need(self.roles and self.active is None and len(op)==3)
                    what,name,views=op
                    if what=='phase':
                        need(name in ('empty','db','a','b','browser') and type(views) is dict)
                        fn=self.roles.phase
                    else:
                        need(what in ('wait_role','web_only','stopped')
                             and (not worker.closed or what=='stopped')
                             and name in ('db','migrate','api_a','api_b') and views['service']==name
                             and views['project']==self.project)
                        fn={'wait_role':self.roles.wait_role,'web_only':self.roles.web_only,
                            'stopped':self.roles.stopped}[what]
                    need(fn(name,views) is True)
                    self.link.send('witnessed',[what,name])
                    continue
                if kind=='finish':
                    need(worker.closed and self.proxy is not None and op is None and not self.proxy.held)
                    self.link.send('finished',None)
                    return
                if kind=='observe':
                    need(self.proxy is not None and self.active is None and op[1]==worker.project)
                    op[0]=tuple(op[0])
                    need(self.roles and self.roles.pair_pids(op[4]) is True)
                    peers=self.veths(op[2],op[4])
                    row=self.proxy.observe(*op,peers)
                    now=op[3]=='browser'
                    if now:need(not worker.closed and self.site(worker) is True and self.browser
                        and self.browser.verify(worker,'observe') is True)
                    self.link.send('observed',[op[3],row,now])
                    continue
                need(not worker.closed)
                self.active=op
                try:
                    if self.browser:self.browser.before(worker,op)
                    r=worker.close() if op=='close' else worker.step(op)
                    if self.browser:self.browser.after(worker,op)
                except BaseException:
                    self.link.send('failed',op)
                    need(not worker.closed and op!='close')
                else:
                    self.link.send('report',r)
                    if op=='close' and self.proxy is None:return
                finally:self.active=None
        finally:
            if not worker.closed:worker.abort()

def projection(before,project,network,phase,inspected,owned,images,proxy_sha):
    """Only the fields read by loop.targets; no Config.Env, labels, tokens or
    DB data go to the observer. The parent already verified its full census.
    """
    def keep(obj,*fields):
        return {k:obj[k] for k in fields}
    n=keep(network,'Id','Name','Driver','Scope','Internal','EnableIPv6','Attachable')
    n['IPAM']={'Config':[{k:item[k] for k in ('Subnet','Gateway') if k in item}
        for item in network['IPAM']['Config']]}
    n['Containers']={cid:keep(c,'EndpointID','IPv4Address','MacAddress') for cid,c in network['Containers'].items()}
    r={'network':keep(owned['network'],'id')}
    out={}
    for role,svc in inspected.items():
        need(role in ('api_a','api_b','db'))
        r[role]=keep(owned[role],'id','service')
        s=out[role]=keep(svc,'Id','Image')
        s['State']=keep(svc['State'],'Pid','Running','Paused','Restarting')
        host=svc['HostConfig']
        s['HostConfig']=keep(host,'NetworkMode','PortBindings')
        s['HostConfig']['PublishAllPorts']=host.get('PublishAllPorts')
        ns=svc['NetworkSettings']
        s['NetworkSettings']={'Ports':ns['Ports'],'Networks':{
            k:{f:v[f] for f in ('IPAddress','EndpointID','NetworkID','GlobalIPv6Address','Aliases','MacAddress') if f in v}
            for k,v in ns['Networks'].items()}}
    return [list(before),project,n,phase,out,r,keep(images,'db','runtime'),proxy_sha]
