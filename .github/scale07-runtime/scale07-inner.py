"""Private PID-namespace monitor. Not a general daemon launcher.
Requires a new approved root, one attributed parent, three one-use anonymous
channels, independently pinned helpers, a sealed graph and a sealed source.
No global Docker CLI, network downloads, deploy, listening host port or shell.
This file is NOT authorized for independent execution.
"""
from pathlib import Path
from contextlib import ExitStack, closing
from types import ModuleType, SimpleNamespace
import hashlib
import os
import re
import socket
import stat
import subprocess
import sys
import time

# Generated solely out of reviewed bytes, prior to publication. Unset means
# rejection BEFORE opening any endpoint, file transfer, or issuing a launcher.
PINS=(('chan', 'scale07_lease_channel.py', '0b91561af68d9d7725caa8efd55c4e45880292e9bf9dbd8265d07075f926c314'), ('admin', 'scale07_admin_fd.py', 'eb83846b8ae857a1e4e56208ab0e7ad38a4070f57f99bbd226640cb0fc94e224'), ('monitor', 'scale07_private_monitor.py', 'c642ddc260d466baae67a05eac4a0fbb6b6cda0f3069b26195b6132a995711f1'), ('stage', 'scale07_stage_pins.py', 'dc15d32a256676b53af4a4081e6d8359b111cd27571b9c2b964453833a75b3b8'), ('bridge', 'scale07_supervisor_bridge.py', 'd4afcc20c4fe19d4e967ae37c5bf37cec0aa334289175ba4e99f11421f149401'), ('launch', 'scale07_worker_launch.py', '25df7d04227e5b4c9650a80d85bc394bb6aab9441e2ff8b30a8996a634fca005'), ('browser', 'scale07_browser_witness.py', '7a87da49a1ae092463b0aee16acc062d980c4ff52ade3a347772303eb8b92e96'), ('retire', 'scale07_retire.py', '13255cb9952a4572a4d25b3ea50ec52597adfc1809486fe88d7c2f4fce3840f6'), ('seed', 'scale07-worker-seed.py', '5034de2691b29382388a6becc0f3adb2767a262ece25dca63aa6b2394053d45a'), ('source', 'scale07-source-snapshot.py', '3d4e9149e79dee442cd06e4dca58aaa94de808515d5dc0cad562b4f977485e32'), ('loop', 'scale07-loopback-witness.py', '0839a76fad7874cb9a6f5978a0d7e9206adb69f1f71a0a5c8a78d79a6b407ef0'), ('pair', 'scale07-paired-engine.py', 'b5d955fdab36762c725f2aaf9990bba63d36e73864949d562fafb5bb9cf10227'), ('compose', 'scale07-inner-compose.py', 'b6792f069bb41b4e85462d2b6c1e72ae73cfb9f20c452e57bbf26ec3d86c865f'), ('chrome', 'scale07-browser-source.py', '6e53c18c13fbc1e4a1ca34a41f0633e30fe666144052241ba3b5a7331b903df0'), ('roles', 'scale07_role_processes.py', 'd4191a63eaacc2c74a33730d3bcb9fecbf2e83274071e70be0f936ddedc523be'), ('veth', 'scale07_veth.py', '38e9676dfddacaf9dadf0cd754de6de5739247de9c2126488792a99c1c8a80f8'))
HERE=Path(__file__).parent
HOME=Path('/home/runner/work/testing-hosting/testing-hosting')

def _need(x):
    if not x:raise RuntimeError('PRIVATE_INNER_UNPROVEN')

def _proc(pid):
    p=Path('/proc',str(pid))
    statrow=(p/'stat').read_text().rsplit(')',1)[1].split()
    ids,=[l.split()[1:] for l in (p/'status').read_text().splitlines() if l.startswith('NSpid:')]
    return int(statrow[1]),int(statrow[19]),tuple(map(int,ids)),tuple(os.readlink(p/'ns'/k) for k in ('pid','user','mnt','net'))

def _children(pid):
    own=set()
    for task in Path('/proc',str(pid),'task').iterdir():
        try:own.update(map(int,(task/'children').read_text().split()))
        except FileNotFoundError:continue
    return own

def _handle(pid):
    before=_proc(pid)
    fd=os.pidfd_open(pid)
    try:_need(before==_proc(pid))
    except BaseException:os.close(fd);raise
    return fd,before

def _project(x):
    _need(re.fullmatch('tas-scale07-[a-f0-9]{24}',x))
    return x

def _id(x):
    _need(re.fullmatch('[a-f0-9]{64}',x))
    return x

# Failure-only code for the one-way bootstrap. Never an acknowledgement,
# timing extension, PID, path, exception text or an admission input.
_boot_step=1
def _load():
    global _boot_step
    result=SimpleNamespace()
    for i,(short,name,digest) in enumerate(PINS):
        _boot_step=32+i
        p=HERE/name
        st=p.lstat()
        _need(p.resolve()==p and p.parent==HERE and stat.S_ISREG(st.st_mode)
            and st.st_uid==st.st_gid==0 and 0<st.st_size<=1<<20
            and not st.st_mode&0o7022 and st.st_nlink==1 and short not in vars(result))
        b=p.read_bytes()
        _need(len(b)==st.st_size and hashlib.sha256(b).hexdigest()==digest)
        key=p.stem.replace('-','_')
        _need(key not in sys.modules)
        m=ModuleType(key)
        m.__file__=str(p)
        sys.modules[key]=m
        exec(compile(b,str(p),'exec'),vars(m))
        setattr(result,short,m)
        if short=='source':result.snapshot_code=b
    return result

def _clock(t):
    _need(0<t-time.monotonic()<=1080)
    return t

def _stamp(t):
    _need(type(t) is str and re.fullmatch('[0-9]{1,20}',t))
    return _clock(int(t)/1e9)

def _inventory():
    # os.listdir closes its own transient directory handle before returning.
    # EBADF is the only acceptable stale entry. Never infer absence via
    # exists(), which would also swallow permission errors and broken targets.
    import errno
    live=set()
    for name in os.listdir('/proc/self/fd'):
        fd=int(name)
        try:os.fstat(fd)
        except OSError as e:
            if e.errno!=errno.EBADF:raise
        else:live.add(fd)
    return live

def _sync_pipe():
    # Metadata only: never dup/open/read/write the protocol pipe itself.
    import fcntl
    parent=os.getppid()
    own=os.fstat(4)
    _need(stat.S_ISFIFO(own.st_mode) and own.st_nlink==1 and
        (own.st_uid,own.st_gid)==(os.getuid(),os.getgid()) and
        fcntl.fcntl(4,fcntl.F_GETFD)==0 and fcntl.fcntl(4,fcntl.F_GETFL)==os.O_WRONLY)
    ends=[]
    for pid in (os.getpid(),parent):
        p=Path('/proc',str(pid))
        handle=p/'fd/4'
        _need(os.path.samestat(own,handle.stat()) and os.readlink(handle)==f'pipe:[{own.st_ino}]')
        rows=[row.split() for row in (p/'fdinfo/4').read_text().splitlines()]
        def field(name,base=10):
            value,=[s[1] for s in rows if len(s)==2 and s[0]==name+':']
            return int(value,base)
        _need(field('flags',8)==os.O_WRONLY and field('ino')==own.st_ino)
        ends.append(field('mnt_id'))
    _need(ends[0]==ends[1]>0 and parent==os.getppid())
    return parent,own.st_dev,own.st_ino,ends[0]

def _bootstrap_fds(root):
    # v2.3.4 parent.setupFilesAndEnv passes pipeR,pipe2W as 3,4 without
    # activation. Child closes 3, but 4 can survive runAndReap's cmd.Start.
    # Only the matching write end inherited from the pinned reaper is disposable.
    _need(not {'LISTEN_FDS','LISTEN_PID','LISTEN_FDNAMES'}.intersection(os.environ))
    active=_inventory()
    if active=={0,1,2}:return
    _need(active=={0,1,2,4} and os.getppid()==1)
    reaper=_proc(1)
    _need(reaper[0]==0 and reaper[2]==(1,) and reaper[3]==_proc(os.getpid())[3])
    kit=root/'bin/rootlesskit'
    s=kit.lstat()
    exe=Path('/proc/1/exe')
    _need(kit.resolve()==kit and stat.S_ISREG(s.st_mode) and
        stat.S_IMODE(s.st_mode)==0o500 and s.st_uid==s.st_gid==0 and
        s.st_nlink==1 and 0<s.st_size<=32<<20 and os.path.samestat(s,exe.stat()))
    _need(hashlib.sha256(kit.read_bytes()).hexdigest()=='f967cf8587454a60f0a6fcfbf48b935dbfcf31baefc0ab60c41792d54d92a91e')
    pair=_sync_pipe()
    _need(pair[0]==1 and _proc(1)==reaper and os.path.samestat(s,exe.stat())
        and os.path.samestat(s,kit.lstat()) and _inventory()==active and _sync_pipe()==pair)
    os.close(4)  # our own copy only, once; failure cannot confer admission
    _need(_inventory()=={0,1,2})

def _entry(root):
    global _boot_step
    _boot_step=2
    _need(type(PINS) is tuple and len(PINS)==16 and sys.flags.isolated and sys.dont_write_bytecode
        and Path(sys.executable)==Path('/usr/bin/python3')
        and sys.version_info[:2]==(3,10) and sys.platform=='linux')
    _boot_step=3
    _need(os.getresuid()==os.getresgid()==(0,0,0) and os.getppid()==1 and os.getpid()>1)
    _boot_step=4
    _need(root.parent==HOME and root.resolve()==root and re.fullmatch('scale07-[a-z0-9_]{8}',root.name)
        and Path(__file__).resolve()==Path(__file__) and
        re.fullmatch('/tmp/s7-[a-z0-9_]{8}/repo/[.]github/scale07-runtime/scale07-inner[.]py',str(__file__)))
    for k in ('uid','gid'):
        _boot_step=5 if k=='uid' else 6
        rows=[tuple(map(int,l.split())) for l in Path('/proc/self',k+'_map').read_text().splitlines()]
        _need(rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1 and rows[1][0]==1
             and sum(n for i,a,n in rows[1:])>=65536)
    _boot_step=7
    s=root.lstat()
    _need(s.st_uid==s.st_gid==0 and stat.S_IMODE(s.st_mode)==0o700)
    _boot_step=8
    _need(_proc(1)[3]==_proc(os.getpid())[3] and _proc(os.getpid())[2]==(os.getpid(),))
    _boot_step=9
    _need(not _children(os.getpid()) and _children(1)=={os.getpid()})
    _boot_step=10
    _need(stat.S_ISSOCK(os.fstat(0).st_mode))
    # No inherited extra control handles. stdio 1/2 is never journal output.
    _need(all(os.path.samestat(os.fstat(i),os.stat('/dev/null')) for i in (1,2)))
    _boot_step=11
    _bootstrap_fds(root)
    _boot_step=12
    _need(os.environ.get('ROOTLESSKIT_STATE_DIR')==str(root/'kit'))
    _boot_step=13
    _need(os.environ.get('XDG_RUNTIME_DIR')==str(root/'runtime') and
         os.environ.get('XDG_CONFIG_HOME')==str(root/'config') and
         os.environ.get('HOME')==str(root/'home') and
         os.environ.get('TMPDIR')==str(root/'runtime') and
         os.environ.get('PATH')==str(root/'bin')+':/usr/bin:/bin:/usr/sbin:/sbin')
    _boot_step=14
    _need(all(not key.startswith(('GITHUB_','RUNNER_','ACTIONS_')) for key in os.environ))
    m=_load()
    _boot_step=15
    _need(sys.argv[1:]==m.monitor._args(root)[1:])
    n=SimpleNamespace(proc=_proc,children=_children,handle=_handle,project_key=_project,
                      full_id=_id,dead=m.monitor._process_exited)
    return m,n

def _role_folders(m,owner,worker,stage,until):
    # Only new, empty private directories through the original 0711 anchor.
    # No ownership change to any existing or host-selected path.
    for name in ('source','worker-home','worker-tmp','admin'):
        uid=1649 if name=='admin' else 1650
        os.mkdir(name,0o700,dir_fd=owner.s)
        with m.retire._entry(owner.s,name,m.retire.DIRECTORY) as fd:
            s=os.fstat(fd)
            _need(s.st_uid==s.st_gid==0 and stat.S_IMODE(s.st_mode)==0o700
                and not os.listdir(fd) and m.monitor._pin(fd)[2]==owner.original[1][2])
            os.fchown(fd,uid,uid)
            s=os.fstat(fd)
            _need(s.st_uid==s.st_gid==uid and stat.S_IMODE(s.st_mode)==0o700)
    snap=m.seed.source_snapshot(worker)
    _need(hashlib.sha256(snap).hexdigest()==m.source.SHA256)
    # The only Python body is the previously signed source decoder plus this
    # literal call. No content from the worker payload becomes executable code.
    argv=('/usr/bin/python3','-I','-B','-c',m.snapshot_code.decode('utf-8')+
       '\nimport sys\nrestore(sys.stdin.buffer.read(SIZE+1),Path.cwd())\n')
    p=subprocess.Popen(argv,cwd=stage/'source',env={'LANG':'C.UTF-8','PATH':'/usr/bin:/bin'},
        stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
        user=1650,group=1650,extra_groups=[],start_new_session=True,close_fds=True,umask=0o077)
    try:
        p.communicate(input=snap,timeout=min(30,_clock(until())-time.monotonic()))
        _need(p.returncode==0 and not _children(os.getpid()))
    finally:
        if p.stdin:p.stdin.close()
        if p.poll() is None:
            p.terminate()
            p.wait(timeout=2)

def _standalone_env(root):
    # Preserve only the needed standard RootlessKit variables, no GH or user
    # environment in this private daemon. Children inherit no launcher sockets.
    env={k:os.environ[k] for k in ('PATH','XDG_RUNTIME_DIR','HOME','TMPDIR',
         'XDG_CONFIG_HOME','ROOTLESSKIT_STATE_DIR','ROOTLESSKIT_PARENT_EUID','ROOTLESSKIT_PARENT_EGID')}
    _need(env['ROOTLESSKIT_PARENT_EUID'].isdecimal() and int(env['ROOTLESSKIT_PARENT_EUID'])>0)
    env['LANG']='C'
    return env

def _processes(m,root,child,until,stack):
    stop=min(until(),time.monotonic()+25)
    while child.poll() is None:
        _clock(stop)
        children=_children(child.pid)
        if all((root/p).exists() for p in ('daemon.pid','exec/containerd/containerd.pid','engine.sock')):
            if len(children)==1:break
        time.sleep(.05)
    _need(child.poll() is None)
    pins=[]
    for pid,parent,executable in ((child.pid,os.getpid(),m.monitor.DOCKER),(next(iter(children)),child.pid,'/usr/bin/containerd')):
        fd,fact=_handle(pid)
        stack.callback(os.close,fd)
        _need(fact[0]==parent and fact[3]==_proc(os.getpid())[3] and Path('/proc',str(pid),'exe').samefile(executable))
        pins.append((pid,fd,fact))
    _need(_children(child.pid)=={pins[1][0]} and not _children(pins[1][0]) and
        (root/'daemon.pid').read_text().strip()==str(child.pid) and
        (root/'exec/containerd/containerd.pid').read_text().strip()==str(pins[1][0]))
    return tuple(pins)


def _early_failure():
    # The only recipient can be the anonymous launch channel. No file,
    # environment variable, text stream, child output or persistent marker.
    if _boot_step not in (*range(1,17),*range(32,48)):return
    try:
        if not stat.S_ISSOCK(os.fstat(0).st_mode):return
        with socket.socket(fileno=os.dup(0)) as fd:
            if (fd.family==socket.AF_UNIX and fd.type==socket.SOCK_SEQPACKET
                    and not fd.getsockname() and not fd.getpeername()):
                fd.send(bytes([_boot_step]),socket.MSG_DONTWAIT|socket.MSG_NOSIGNAL)
    except Exception:pass

def _run():
    global _boot_step
    root=Path.cwd()
    m,n=_entry(root)
    _boot_step=16
    here=n.proc(os.getpid())
    def fixed():
        _need(os.getppid()==1 and _proc(os.getpid())==here)
        return True
    finish=time.monotonic()+1080
    until=lambda:finish
    sender=(0,0,0) # hidden outer PID, *not* used as an identity on its own
    with ExitStack() as stack:
        sock,admin_sock,seed_sock=m.bridge.export_inner(socket.socket(fileno=0),until)
        _boot_step=0
        # Reoccupy stdin with /dev/null, never an Engine/data handle.
        k=os.open('/dev/null',os.O_RDONLY|os.O_CLOEXEC)
        _need(k==0)
        for fd in (sock,admin_sock,seed_sock):stack.callback(fd.close)
        flow=m.bridge.Link(sock,until,sender,fixed)
        _,intro=flow.read('scope')
        ticket,stage_path,deadline,ids,outer,fields=intro
        _need(re.fullmatch('[a-f0-9]{64}',ticket) and len(outer)==2 and all(type(x) is int and x>0 for x in outer))
        stage=Path(stage_path)
        finish=_stamp(deadline)
        _need(tuple(outer)!=m.loop.ns() and list(socket.if_nameindex())==[(1,'lo')] and not m.loop.listeners())
        pending=m.admin.Holder(-1,tuple(map(int,fields['stamp'])),fields['digest'],fields['image_iid'],
                                 fields['payload'],fields['archive'])
        _need(fields==m.admin._metadata(pending))
        owner=stack.enter_context(closing(m.retire.MappedRoots(n,root,stage,ids,until)))
        admin=stack.enter_context(m.admin.receive_admin(admin_sock,pending,finish,sender))
        with m.seed.receive_worker(seed_sock,finish,sender) as holder:
            graph=m.seed.materialize_worker(holder,stage)
            _role_folders(m,owner,holder,stage,until)
        claims=owner.bind_roles()
        _need(graph() is True)
        flow.send('prepared',[ticket,claims])
        _need(flow.read('start-bound')==('start-bound',ticket))
        _clock(finish)
        owner._roots()
        _need(not _children(os.getpid()) and _children(1)=={os.getpid()})
        child=subprocess.Popen(m.monitor._args(root),cwd=root,env=_standalone_env(root),
            stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
            close_fds=True,start_new_session=True,umask=0o077)
        try:
            peer,cd=_processes(m,root,child,until,stack)
            owner.bind_daemon(child,peer,cd)
            flow.send('daemon',[peer[0],cd[0]])
            _need(flow.read('allow-client')==('allow-client',ticket))
            role=stack.enter_context(closing(m.roles.RoleProcesses(n,peer,cd,until)))
            browser=stack.enter_context(closing(m.browser.BrowserWitness(n,m.chrome,stage,owner.r)))
            def graph_pins():
                _clock(finish)
                _need(fixed() and owner.original==(m.monitor._pin(owner.r),m.monitor._pin(owner.s))
                      and stat.S_IMODE(os.fstat(owner.r).st_mode)==0o700 and child.poll() is None)
                for name,fd in owner.bound.items():
                    st=os.fstat(fd)
                    _need(os.path.samestat(m.retire._stat(owner.s,name),st))
                    uid=1649 if name=='admin' else 1650 if name in ('source','worker-home','worker-tmp') else 0
                    _need(st.st_uid==st.st_gid==uid and stat.S_IMODE(st.st_mode)==(0o700 if uid else 0o755))
                return True
            resolve=m.compose.prepare(stage/'source',root/'engine.sock',until,graph_pins)
            def admin_slot():
                _need(graph_pins() and role.phase('db',{'db':role.seen['db']}) is True
                    and set(role.seen)=={'db','migrate'} and role.stopped_once=={'migrate':2}
                    and inner.active=='bootstrap' and inner.worker is not None and not inner.worker.closed)
                return True
            bootstrap=m.launch.Admin(stage,admin,until,admin_slot)
            def make_proxy(project):
                _need(_children(os.getpid())=={child.pid,inner.worker.child.pid})
                return stack.enter_context(closing(m.monitor.ProxyPins(m.loop,n,peer,cd,tuple(outer),project)))
            veths=m.veth.bind_veths(n,role)
            inner=m.bridge.InnerWorker(flow,make_proxy=make_proxy,roles=role,veths=veths,
                site=m.monitor.owned_site,resolver=resolve,admin=bootstrap,
                teacher_environment=m.pair.teacher_environment,browser=browser)
            final=stack.enter_context(closing(m.retire.retirement_link(flow,until,fixed)))
            entry=m.seed.APP['worker/platform/scripts/scale07-private-admission.mjs']
            m.launch.run_worker(stage,entry,inner,until,graph,graph_pins)
            _need(browser.retired and not role.live and role.phase('empty',{}) is True
                and not inner.proxy.held and _children(os.getpid())=={child.pid})
            flow.close()
            owner.finish(final)
        finally:
            # Partial or ambiguous outcome: never touch uncertain files.
            # Terminate only our own original direct child if still alive.
            if child.poll() is None:
                child.terminate()
                child.wait(timeout=5)

if __name__=='__main__':
    try:_run()
    except BaseException:
        _early_failure()
        os._exit(73)
