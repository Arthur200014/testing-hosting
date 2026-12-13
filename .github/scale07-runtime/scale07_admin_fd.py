"""One-way local transfer for a fresh admin archive. No launch or extraction.
Only use the anonymous inner endpoint returned by the authenticated job
monitor. Never reuse RootlessKit's inherited stdin as the admin channel.
"""
from array import array
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
import re
import socket
import stat
import struct
import time
from typing import NamedTuple
from scale07_lease_channel import _alive, _json, need

class Holder(NamedTuple):
    fd:int
    stamp:tuple
    digest:str
    image_iid:str
    payload:str
    archive:str

def socketpair():
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET|socket.SOCK_CLOEXEC)
    b.setsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED,1)
    return a,b

def _check(channel,deadline,receiving=False):
    need(channel.family==socket.AF_UNIX and channel.type==socket.SOCK_SEQPACKET and
         not channel.getsockname() and not channel.getpeername() and not channel.get_inheritable()
         and channel.getsockopt(socket.SOL_SOCKET,socket.SO_PASSCRED)==int(receiving))
    t=deadline-time.monotonic()
    need(0<t<=1080)
    channel.settimeout(min(t,5))

def _metadata(h):
    need(all(type(i) is int and i>0 for i in h.stamp) and len(h.stamp)==3 and h.stamp[2]<=260<<20)
    need(re.fullmatch('[a-f0-9]{64}',h.payload) and all(re.fullmatch('sha256:[a-f0-9]{64}',x)
            for x in (h.image_iid,h.archive,h.digest)))
    # Serialize inode numbers as canonical decimal strings, never JS numbers.
    return dict(stamp=list(map(str,h.stamp)),digest=h.digest,image_iid=h.image_iid,payload=h.payload,archive=h.archive)

def _check_fd(h):
    st=os.fstat(h.fd)
    need(st.st_uid==os.getuid() and stat.S_ISREG(st.st_mode) and not st.st_nlink
          and not os.get_inheritable(h.fd) and (st.st_dev,st.st_ino,st.st_size)==tuple(h.stamp)
          and fcntl.fcntl(h.fd,fcntl.F_GET_SEALS)==(fcntl.F_SEAL_WRITE|fcntl.F_SEAL_GROW|
          fcntl.F_SEAL_SHRINK|fcntl.F_SEAL_SEAL))

def send_admin(channel,holder,deadline,inner_pin):
    """Outer end. The inner monitor created this pair. Require SO_PEERCRED
    from that exact process and its independently captured original pidfd.
    """
    with channel:
        _check(channel,deadline)
        pid,pfd=inner_pin
        _alive(pfd,pid)
        peer=channel.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12)
        need(peer==struct.pack('3i',pid,os.getuid(),os.getgid()))
        packet=json.dumps(_metadata(holder),separators=(',',':')).encode('ascii')
        _check_fd(holder)
        need(channel.sendmsg([packet],[(socket.SOL_SOCKET,socket.SCM_RIGHTS,array('i',[holder.fd]))])==len(packet))
        _alive(pfd,pid)
        channel.shutdown(socket.SHUT_WR)

@contextmanager
def receive_admin(channel,expected,deadline,sender):
    """One message, one sealed descriptor; expected is bound by the supervisor,
    not reconstructed from the received bytes. This proves content, not authority.
    A host parent may map to PID zero in the child namespace. Zero is *not* an
    independently attested sender identity; bind that case at the outer end.
    """
    fds=[]
    try:
        with channel:
            _check(channel,deadline,True)
            raw,meta,flags,_=channel.recvmsg(1024,socket.CMSG_SPACE(12)+socket.CMSG_SPACE(253*4),socket.MSG_CMSG_CLOEXEC)
            for level,typ,data in meta:
                if level==socket.SOL_SOCKET and typ==socket.SCM_RIGHTS:
                    x=array('i');x.frombytes(data);fds.extend(x)
            need(len(fds)==1 and len(meta)==2 and raw and not flags&(socket.MSG_CTRUNC|socket.MSG_TRUNC)
                and (socket.SOL_SOCKET,socket.SCM_CREDENTIALS,struct.pack('3i',*sender)) in meta)
            need(_json(raw)==_metadata(expected))
            h=Holder(fds[0],*tuple(expected)[1:])
            _check_fd(h)
            digest=hashlib.sha256()
            for pos in range(0,h.stamp[2],1<<20):
                count=min(1<<20,h.stamp[2]-pos)
                b=os.pread(h.fd,count,pos)
                need(len(b)==count and time.monotonic()<deadline)
                digest.update(b)
            need(h.digest=='sha256:'+digest.hexdigest())
            _check_fd(h)
        yield h
    finally:
        for fd in fds:os.close(fd)

