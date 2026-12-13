"""Read-only local snapshots for the dedicated private two-API gate. Not a launcher.
No namespaces are entered. Sample outside in the ordinary supervisor, and inside
only in a separately reviewed dedicated child born in the daemon's netns. These
observations are not an authority, an ownership lease, or a claim of admission.
"""
import hashlib
import ipaddress
import os
import re
import select
from pathlib import Path

ROLES = {'db': (15439, 5432), 'api_a': (18081, 8080), 'api_b': (18082, 8080)}
SITE = 8768
PROXY = '/usr/bin/docker-proxy'
PHASES = {'empty': (), 'db': ('db',), 'a': ('db', 'api_a'), 'b': tuple(ROLES),
          'browser': tuple(ROLES)}
class Unproved(RuntimeError): pass
def check(ok, code):
    if not ok: raise Unproved(code)
def full(x): return type(x) is str and bool(re.fullmatch('[a-f0-9]{64}',x))
def ns():
    s = os.stat('/proc/self/ns/net')
    return (s.st_dev, s.st_ino)
def listeners(outer=False):
    """Host returns only whether our four ports were free, never host metadata."""
    rows = {}
    for family in ('tcp','tcp6','udp','udp6'):
        with (Path('/proc/self/net')/family).open() as f:
            next(f)
            for line in f:
                fields = line.split()
                proto = family[:3]
                if proto == 'tcp' and fields[3] != '0A': continue
                addr, port = fields[1].split(':')
                port = int(port,16)
                if outer:
                    check(port not in {15439,18081,18082,SITE}, 'OUTER_PORT_OCCUPIED')
                    continue
                check(family == 'tcp' and addr == '0100007F' and port not in rows
                      and int(fields[9]) > 0, 'NON_PRIVATE_OR_DUPLICATE_LISTENER')
                rows[port] = int(fields[9])
    return rows
def outer_clear():
    identity = ns()
    listeners(outer=True)
    check(ns() == identity, 'OUTER_CHANGED')
    return identity

def targets(project, network, phase, inspected, receipts, images):
    """Input is the same already-owned inventory used by observeOrdinary, not new receipts."""
    check(re.fullmatch(r'tas-scale07-[a-f0-9]{24}',project) and full(network['Id'])
        and network['Name']==project+'_default' and network['Driver']=='bridge'
        and network['Scope']=='local' and network['Internal'] is False
        and network['EnableIPv6'] is False and network['Attachable'] is False
        and network['Id']==receipts['network']['id'], 'NETWORK')
    ipam, = network['IPAM']['Config']
    subnet = ipaddress.IPv4Network(ipam['Subnet'])
    check(16 <= subnet.prefixlen <= 29 and any(subnet.subnet_of(ipaddress.IPv4Network(x))
        for x in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')), 'SUBNET')
    check(set(inspected)==set(PHASES[phase]) and set(network['Containers'])==
        {receipts[r]['id'] for r in PHASES[phase]}, 'INVENTORY')
    check(set(images)=={'runtime','db'} and len(set(images.values()))==2 and all(
        x.startswith('sha256:') and full(x[7:]) for x in images.values()), 'IMAGES')
    seen=set()
    by_port={}
    for role in PHASES[phase]:
        c, receipt = inspected[role], receipts[role]
        cid, pid = c['Id'], c['State']['Pid']
        check(full(cid) and cid==receipt['id'] and receipt['service']==role
            and c['Image']==images['db' if role=='db' else 'runtime']
            and type(pid) is int and pid>0 and c['State']['Running'] is True
            and c['State']['Paused'] is False and c['State']['Restarting'] is False,'IDENTITY')
        n = c['NetworkSettings']
        check(set(n['Networks'])=={network['Name']} and c['HostConfig']['NetworkMode']==network['Name']
              and not c['HostConfig'].get('PublishAllPorts'), 'NETWORK_MODE')
        bind, port = ROLES[role]
        want={str(port)+'/tcp':[{'HostIp':'127.0.0.1','HostPort':str(bind)}]}
        check(c['HostConfig']['PortBindings']==n['Ports']==want, 'PORT_MAP')
        link = n['Networks'][network['Name']]
        addr = ipaddress.IPv4Address(link['IPAddress'])
        eid = link['EndpointID']
        seen.update((pid,cid,eid,str(addr)))
        check(len(seen)==4*(len(by_port)+1) and full(eid)
            and addr in subnet and addr not in (subnet.network_address,subnet.broadcast_address)
            and str(addr)!=ipam.get('Gateway') and link['NetworkID']==network['Id']
            and network['Containers'][cid]['EndpointID']==eid
            and network['Containers'][cid]['IPv4Address']==str(addr)+'/'+str(subnet.prefixlen)
            and not link.get('GlobalIPv6Address'), 'ENDPOINT')
        if role=='db': check('test-db' in (link['Aliases'] or []), 'DB_ALIAS')
        by_port[bind]=(str(addr),port)
    return by_port

def check_inside(before, inside, netid, targets_by_port, phase, listeners_by_port, links, paired_veths):
    check(before!=inside and len(before)==len(inside)==2 and
          all(type(n) is int and n>0 for n in (*before,*inside)), 'NAMESPACE')
    expected={ROLES[r][0] for r in PHASES[phase]}
    check(set(targets_by_port)==expected and full(netid),'ROLE_PORTS')
    check(set(listeners_by_port)==(expected|({SITE} if phase=='browser' else set()))
        and len(set(listeners_by_port.values()))==len(listeners_by_port)
        and all(type(v) is int and v>0 for v in listeners_by_port.values()),'LISTENERS')
    # Only independently bound link peers from the supervisor, never a veth* wildcard.
    check(len(paired_veths)==len(expected) and len(set(paired_veths))==len(expected)
        and all(re.fullmatch('veth[a-zA-Z0-9]{1,11}',v) for v in paired_veths)
        and sorted(links)==sorted(['lo','br-'+netid[:12],*paired_veths]), 'INTERFACES')
def binding_argv(host, ip, port):
    return [PROXY,'-proto','tcp','-host-ip','127.0.0.1','-host-port',str(host),
            '-container-ip',ip,'-container-port',str(port),'-use-listen-fd']
def _stable(pid, fd, start, parent, net):
    poll=select.poll()
    poll.register(fd,select.POLLIN)
    check(not poll.poll(0) and type(pid) is int and pid>1 and parent>0, 'PROCESS_EXIT')
    rows=Path('/proc/self/fdinfo',str(fd)).read_text().splitlines()
    check([int(r.split()[1]) for r in rows if r.startswith('Pid:')]==[pid], 'PIDFD')
    base=Path('/proc',str(pid))
    stat=(base/'stat').read_text().rsplit(')',1)[1].split()
    n=(base/'ns/net').stat()
    check(int(stat[1])==parent and int(stat[19])==start and (n.st_dev,n.st_ino)==net and net==ns(),'PROXY_DETACHED')
    return base
def proxy(pid_pin, dockerd, net, sha, host, target, inode):
    """pid_pin=(local PID,pidfd,start ticks) is held and rechecked by the enclosing supervisor."""
    check(full(sha) and host in {v[0] for v in ROLES.values()},'PROXY_PIN')
    p=_stable(*pid_pin,dockerd,net)
    check(os.readlink(p/'exe')==PROXY and hashlib.sha256((p/'exe').read_bytes()).hexdigest()==sha,'PROXY_BINARY')
    args=(p/'cmdline').read_bytes().split(b'\0')
    check(args==[v.encode('ascii') for v in binding_argv(host,*target)]+[b''],'PROXY_ARGV')
    check('socket:['+str(inode)+']' in [os.readlink(item) for item in (p/'fd').iterdir()],'PROXY_SOCKET')
    _stable(*pid_pin,dockerd,net)
def observe_inside(before,project,network,phase,inspected,receipts,images,dockerd,proxies,proxy_hash,paired_veths):
    """Read-only correlation. Bracket on outer side too; never use as a sole admission source."""
    wanted=targets(project,network,phase,inspected,receipts,images)
    check(set(proxies)==set(wanted) and len({p[0] for p in proxies.values()})==len(wanted),'PROXY_COUNT')
    inside=ns()
    with Path('/proc/self/net/dev').open() as device:
        links=[row.split(':',1)[0].strip() for row in device.readlines()[2:]]
    active=listeners()
    check_inside(before,inside,network['Id'],wanted,phase,active,links,paired_veths)
    for port,target in wanted.items():
        proxy(proxies[port],dockerd,inside,proxy_hash,port,target,active[port])
    check(inside==ns() and listeners()==active,'ENDPOINT_REPLACED')
    return dict(observed=len(wanted),browserPort=SITE in active,runtimeAdmission='BLOCKED',
                continuousExclusivity='NOT_PROVEN',productAcceptance='NOT_RUN')

def finish_outer(before, report):
    # Execute only in the enclosing host supervisor that took before=outer_clear().
    # Receive report over the authenticated one-job control pipe, never a saved receipt.
    check(outer_clear()==before, 'OUTER_CHANGED')
    check(report.get('runtimeAdmission')=='BLOCKED' and report.get('continuousExclusivity')=='NOT_PROVEN',
          'OBSERVATION_ONLY')
    return report
