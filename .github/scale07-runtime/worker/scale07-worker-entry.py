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

def main():
    need(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv)==1
         and os.getresuid()==os.getresgid()==(1650,1650,1650) and os.getgroups()==[])
    for idmap in ('uid_map','gid_map'):
        rows=[tuple(map(int,line.split())) for line in Path('/proc/self',idmap).read_text().splitlines()]
        need(rows[0][0]==0 and rows[0][1]>0 and rows[0][2]==1
             and any(first>0 and ext>0 and first<=1650<first+n for first,ext,n in rows))
    # Linux NO_NEW_PRIVS is set only for this already-unprivileged worker and
    # its descendants. No other process, system setting, mount or role changes.
    libc=ctypes.CDLL(None,use_errno=True)
    need(libc.prctl(38,1,0,0,0)==0)
    status=dict(line.split(':',1) for line in Path('/proc/self/status').read_text().splitlines())
    need(status['NoNewPrivs'].strip()=='1' and len(status['NSpid'].split())==1
         and all(int(status[k],16)==0 for k in ('CapInh','CapPrm','CapEff','CapAmb')))
    root=Path.cwd()
    stage=root.parent
    need(root.name=='source' and re.fullmatch('/tmp/scale07-[a-f0-9]{24}',str(stage))
        and Path(__file__)==stage/'worker/scale07-worker-entry.py'
        and os.environ==dict(PATH='/usr/bin:/bin',HOME=str(stage/'worker-home'),TMPDIR=str(stage/'worker-tmp'),
            PLAYWRIGHT_BROWSERS_PATH=str(stage/'browsers'),LANG='C.UTF-8',TZ='UTC',CI='1'))
    # No inherited auxiliary descriptors. stderr/stdout are /dev/null.
    with socket.socket(fileno=os.dup(0)) as fd:
        need(fd.family==socket.AF_UNIX and fd.type==socket.SOCK_STREAM and
            not fd.getsockname() and not fd.getpeername() and stat.S_ISSOCK(os.fstat(0).st_mode))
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
    node=stage/'node/bin/node'
    worker=stage/'worker/platform/scripts/scale07-private-admission.mjs'
    for p in (stage,stage/'worker',node,worker,stage/'browsers'):
        need(p.resolve()==p and p.stat().st_uid==0 and not os.access(p,os.W_OK))
    need(os.access(node,os.X_OK) and os.access(worker,os.R_OK))
    os.execve(node,[str(node),str(worker)],dict(os.environ))

if __name__=='__main__':main()

