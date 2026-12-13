"""Inner-only Docker bridge witness. Fixed kernel GETLINK, no dump or setns."""
from contextlib import ExitStack
import os, re, socket, struct
from scale07_lease_channel import _alive, need
from scale07_private_monitor import _pin
from scale07_role_processes import _namespace_owner

def _attrs(buf,keys):
    out={}
    while buf:
        n,k=struct.unpack_from('=HH',buf)
        end=(n+3)&~3
        need(4<=n and end<=len(buf))
        k&=0x3fff
        if k in keys:
            need(k not in out)
            out[k]=buf[4:n]
        buf=buf[end:]
    need(out.keys()==keys)
    return out

def _get(idx,kind):
    need(type(idx) is int and 1<idx<2**31)
    # Linux rtnetlink: RTM_GETLINK, NLM_F_REQUEST, AF_UNSPEC, one index.
    with socket.socket(socket.AF_NETLINK,socket.SOCK_RAW|socket.SOCK_CLOEXEC,socket.NETLINK_ROUTE) as s:
        s.settimeout(.75)
        s.bind((0,0))
        port,group=s.getsockname()
        msg=struct.pack('=IHHII BBHiII',32,18,1,1,port,0,0,0,idx,0,0)
        need(port and group==0 and s.sendto(msg,(0,0))==32)
        data,anc,flags,src=s.recvmsg(65536)
        need(src==(0,0) and not flags and not anc and
             struct.unpack_from('=IHHII',data)==(len(data),16,0,1,port))
    _,_,hw,i,fl,_=struct.unpack_from('=BBHiII',data,16)
    need(hw==1 and i==idx and fl&1)
    # IFLA_IFNAME, LINKINFO -> INFO_KIND, plus LINK/MASTER/LINK_NETNSID.
    a=_attrs(data[32:],{3,18} if kind=='bridge' else {3,18,5,10,37})
    need(_attrs(a[18],{1})[1]==kind.encode('ascii')+b'\0' and a[3][-1:]==b'\0')
    name=a[3][:-1].decode('ascii')
    if kind=='bridge':return name
    need(re.fullmatch('veth[a-zA-Z0-9]{1,11}',name))
    return (name,*(struct.unpack('=i',a[k])[0] for k in (5,10,37)))

def _eth(pid,pfd):
    # Only the already paired PID's own read-only sysfs; no observer /sys.
    with ExitStack() as stack:
        def op(parent,name,flags=os.O_DIRECTORY):
            fd=os.open(name,flags|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_RDONLY,dir_fd=parent)
            stack.callback(os.close,fd)
            return fd
        proc=op(None,'/proc/'+str(pid))
        _alive(pfd,pid)
        with os.fdopen(os.open('mountinfo',os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW,dir_fd=proc),'rb') as f:
            data=f.read(1<<20)
        need(len(data)<1<<20)
        m,=[x.split() for x in data.splitlines() if x.split()[4]==b'/sys']
        need(m[3]==b'/' and m[m.index(b'-')+1]==b'sysfs' and
             {b'ro',b'noexec',b'nosuid',b'nodev'}<=set(m[5].split(b',')))
        parent=proc
        for name in ('root/sys','devices','virtual','net','eth0'):
            parent=op(parent,name)
            need(_pin(parent)[2]==int(m[0]))
        def attr(name):
            fd=op(parent,name,os.O_NONBLOCK)
            need(_pin(fd)[2]==int(m[0]))
            raw=os.read(fd,64)
            need(1<len(raw)<64 and raw[-1:]==b'\n' and not os.read(fd,1))
            return raw[:-1].decode('ascii')
        need(attr('type')=='1')
        row=(_pin(parent),int(attr('ifindex')),int(attr('iflink')),attr('address'))
        _alive(pfd,pid)
        return row

def bind_veths(net,roles):
    owner=_namespace_owner()
    me=net.proc(owner)
    remembered={}
    gone=set()
    def once(n,inspected):
        need(_namespace_owner()==owner and me==net.proc(owner))
        network,name=n['Id'],n['Name']
        need(re.fullmatch('[a-f0-9]{64}',network) and re.fullmatch('tas-scale07-[a-f0-9]{24}_default',name)
             and n['Driver']=='bridge' and n['Scope']=='local'
             and set(inspected) in (set(),{'db'},{'db','api_a'},{'db','api_a','api_b'})
             and set(n['Containers'])=={x['Id'] for x in inspected.values()})
        br='br-'+network[:12]
        bridge=socket.if_nametoindex(br)
        need(_get(bridge,'bridge')==br)
        binding=(network,name,bridge)
        need(remembered.setdefault('_',binding)==binding)
        result={}
        for role,c in inspected.items():
            pid,fd=roles.borrow_pid(role)
            need(role not in gone and pid==c['State']['Pid'] and c['State']['Running'] is True)
            _alive(fd,pid)
            fact=net.proc(pid)
            need(fact[2]==(pid,1) and all(fact[3][k]!=me[3][k] for k in (0,2,3)))
            cid=c['Id']
            link=c['NetworkSettings']['Networks'][name]
            peer=n['Containers'][cid]
            eid=peer['EndpointID']
            need(link['NetworkID']==network and link['EndpointID']==eid
                 and all(re.fullmatch('[a-f0-9]{64}',z) for z in (cid,eid)))
            obj,ix,other,mac=_eth(pid,fd)
            need(mac==peer['MacAddress']==link['MacAddress'] and ix>1 and other!=bridge)
            dev,remote,master,nsid=_get(other,'veth')
            need(remote==ix and master==bridge and nsid>=0)
            need((pid,fd)==roles.borrow_pid(role) and fact==net.proc(pid))
            _alive(fd,pid)
            row=(dev,other,nsid,mac,eid,fact[3][3],fact[3][2],pid,cid,ix,fd,fact,obj)
            need(remembered.setdefault(role,row)==row)
            result[role]=row
        need(all(len(set(col))==len(result) for col in list(zip(*result.values()))[:9]))
        gone.update(remembered.keys()-result.keys()-{'_'})
        need(me==net.proc(owner))
        return result
    def veths(network,inspected):
        result=once(network,inspected)
        need(result==once(network,inspected))
        return tuple(v[0] for v in result.values())
    return veths
