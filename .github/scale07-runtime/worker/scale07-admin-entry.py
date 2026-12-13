#!/usr/bin/python3 -IB
"""One fixed reducing exec, in a *pre-existing* private mapped user namespace.
No role setup of the host, no configurable binary, connection or broker.
"""
import ctypes
import os
from pathlib import Path
import re
import socket
import stat
import sys

def need(ok):
    if not ok:raise RuntimeError('WORKER_INPUT_UNPROVEN')

def admin_main():
    need(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv)==5
         and os.getresuid()==os.getresgid()==(1649,1649,1649) and os.getgroups()==[])
    for idmap in ('uid_map','gid_map'):
        rows=[tuple(map(int,line.split())) for line in Path('/proc/self',idmap).read_text().splitlines()]
        need(rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1
             and any(first>0 and ext>0 and first<=1649<first+n for first,ext,n in rows))
    # Linux NO_NEW_PRIVS is set only for this already-unprivileged worker and
    # its descendants. No other process, system setting, mount or role changes.
    libc=ctypes.CDLL(None,use_errno=True)
    need(libc.prctl(38,1,0,0,0)==0)
    status=dict(line.split(':',1) for line in Path('/proc/self/status').read_text().splitlines())
    need(status['NoNewPrivs'].strip()=='1' and len(status['NSpid'].split())==1
         and all(int(status[k],16)==0 for k in ('CapInh','CapPrm','CapEff','CapAmb')))
    root=Path.cwd()
    stage=root.parent
    need(root.name=='admin' and re.fullmatch('/tmp/scale07-[a-f0-9]{24}',str(stage))
        and Path(__file__)==stage/'worker/scale07-admin-entry.py')
    # No inherited auxiliary descriptors. stderr/stdout are /dev/null.
    os.set_inheritable(0,False)
    need(all(os.path.samestat(os.stat('/dev/null'),os.fstat(n)) for n in (1,2)))
    for n in os.listdir('/proc/self/fd'):
        if int(n)>2:need(not os.path.exists('/proc/self/fd/'+n))
    # Resolve only the controller root from the launcher's exact daemon argument.
    # Prove DAC traversal refusal without opening any Engine endpoint.
    parent=Path('/proc',str(os.getppid()))
    cmd=(parent/'cmdline').read_bytes().split(b'\0')
    need(len(cmd)==20 and cmd[4]==b'--rootless')
    host=cmd[6].decode('ascii')
    need(re.fullmatch(r'--host=unix:///home/runner/work/testing-hosting/testing-hosting/scale07-[a-z0-9_]{8}/engine\.sock',host))
    control=Path(host.removeprefix('--host=unix://')).parent
    try:
        mode=control.lstat()
    except PermissionError:
        pass # the enclosing controller independently holds the original 0700 root
    else:
        need(stat.S_ISDIR(mode.st_mode) and mode.st_uid==mode.st_gid==0 and stat.S_IMODE(mode.st_mode)==0o700
             and not os.access(control,os.X_OK,effective_ids=True))
    import hashlib, types
    fields=set('''Database__ConnectionString Jwt__Issuer Jwt__Audience Jwt__LifetimeMinutes
        ASPNETCORE_ENVIRONMENT ASPNETCORE_URLS DOTNET_EnableDiagnostics BoardPrototype__Enabled
        BoardPrototype__PermitLifetimeSeconds BoardSignalR__Enabled BoardSignalR__AdmissionTest
        BoardSignalR__PreviewDiagnostics BoardSignalR__Scale1000Fixture StudentSessions__RateLimitPermitLimit
        StudentSessions__RateLimitWindowSeconds Cors__AllowedOrigins__0 Cors__AllowedOrigins__1
        Jwt__SigningKey StudentCodes__Pepper BoardPrototype__SigningKey BoardPrototype__SceneRootKey
        TeacherBootstrap__Workspace TeacherBootstrap__Email TeacherBootstrap__Password'''.split())
    env=dict(os.environ)
    need(env.pop('LANG')=='C.UTF-8' and set(env)==fields and env['ASPNETCORE_ENVIRONMENT']=='IntegrationTests'
        and env['DOTNET_EnableDiagnostics']=='0'
        and re.fullmatch('Host=127[.]0[.]0[.]1;Port=15439;Database=platform_tests;Username=platform_tests;'
            'Password=[a-f0-9]{48};Maximum Pool Size=12;Minimum Pool Size=0',env['Database__ConnectionString']))
    p=stage/'worker/scale07-admin-source.py'
    s=p.lstat()
    need(s.st_uid==0 and s.st_gid==0 and p.resolve()==p and stat.S_ISREG(s.st_mode)
         and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o644 and not os.access(p,os.W_OK))
    raw=p.read_bytes()
    need(hashlib.sha256(raw).hexdigest()=='f1ef993c2d5a32189b43d3690c9cf31779e429cc3a5383201b6224c31e5093a9')
    source=types.ModuleType('source')
    exec(compile(raw,str(p),'exec'),vars(source))
    st=os.fstat(0)
    holder=source.AdminHolder(0,(st.st_dev,st.st_ino,st.st_size),*sys.argv[1:])
    spec=source.materialize(holder,root)
    need(spec.argv==(str(root/'runtime/dotnet'),str(root/'app/Platform.Api.dll'),'--bootstrap-teacher'))
    # Drop the only sealed input before the CLI. Never log child output.
    with open('/dev/null','rb') as dev:os.dup2(dev.fileno(),0,inheritable=True)
    for n in os.listdir('/proc/self/fd'):
        if int(n)>2:need(not os.path.exists('/proc/self/fd/'+n))
    need(all(os.path.samestat(os.stat('/dev/null'),os.fstat(n)) for n in (0,1,2)))
    env.update(PATH='/usr/bin:/bin',HOME=spec.home,TMPDIR=spec.tmp,DOTNET_ROOT=spec.dotnet_root,
        LANG='C.UTF-8',TZ='UTC',DOTNET_CLI_TELEMETRY_OPTOUT='1',DOTNET_NOLOGO='1')
    os.chdir(spec.cwd)
    os.execve(spec.argv[0],spec.argv,env)

if __name__=='__main__':admin_main()

