"""Inner role-bound observations, not a continuous-limit or daemon issuer.

Only the original owner in the private PID namespace may construct this
monitor. No scans of the host, no namespace changes, environment reads,
process signals, arbitrary target callbacks or container commands. Missing
startup/exit evidence, a race, an unreadable task or a new ID is a refusal.
Use alongside (never instead of) independent admission and lifecycle limits.
"""
import math
import os
from pathlib import Path
import re
import select
import stat
import time

PROC = Path('/proc')
SHIM = '/usr/bin/containerd-shim-runc-v2'
ORDER = ('db', 'migrate', 'api_a', 'api_b')
PHASES = {'empty': (), 'db': ('db',), 'a': ('db','api_a'),
          'b': ('db','api_a','api_b'), 'browser': ('db','api_a','api_b')}
PG = ('postgres', '-c', 'max_connections=100', '-c', 'superuser_reserved_connections=3',
      '-c', 'reserved_connections=0')
WEB = ('dotnet', '/app/Platform.Api.dll')
MIGRATE = WEB + ('--migrate',)
ENTRY = ('/bin/sh', '/app/runtime-entrypoint.sh')
ID = re.compile('[0-9a-f]{64}')


def _need(condition):
    if not condition:
        raise RuntimeError('ROLE_PROCESS_UNPROVEN')


def _read(p, limit=16384):
    with p.open('rb') as f:
        data = f.read(limit+1)
    _need(0 < len(data) <= limit)
    return data


def _argv(pid):
    raw = _read(PROC/str(pid)/'cmdline', 4096)
    _need(raw.endswith(b'\0'))
    return tuple(os.fsdecode(a) for a in raw[:-1].split(b'\0'))


def _fields(path, keys):
    rows = {}
    for line in _read(path).splitlines():
        key, _, value = line.partition(b':')
        if key in keys:
            _need(key not in rows)
            rows[key] = tuple(map(int, value.split()))
    _need(set(rows) == set(keys))
    return rows


def _children(pid):
    # A Go parent can delegate to any of its threads. Missing children files
    # or a changing thread inventory are not equivalent to an empty list.
    tasks = PROC/str(pid)/'task'
    first = set(tasks.iterdir())
    _need(0 < len(first) <= 512)
    children = set()
    for task in first:
        with (task/'children').open('rb') as f:
            raw = f.read(16385)
        _need(len(raw) <= 16384)
        found = [int(x) for x in raw.split()]
        _need(all(x > 1 for x in found) and len(found) == len(set(found))
              and not children.intersection(found))
        children.update(found)
    _need(len(children) <= 256 and first == set(tasks.iterdir()))
    return children


def _exited(fd):
    poll = select.poll()
    poll.register(fd, select.POLLIN)
    result = poll.poll(0)
    if not result:
        return False
    _need(len(result) == 1 and result[0][0] == fd and result[0][1] & select.POLLIN)
    return True


class _Pin:
    def __init__(self, pid, parent):
        _need(type(pid) is int and pid > 1 and type(parent) is int and parent > 0 and pid != parent)
        self.pid, self.parent = pid, parent
        self.fd = os.pidfd_open(pid)
        self.stamp = None
        try:
            self.identity()
        except BaseException:
            self.close()
            raise

    def identity(self):
        pid, par = self.pid, self.parent
        _need(not _exited(self.fd))
        info = _fields(PROC/'self'/'fdinfo'/str(self.fd), (b'Pid', b'NSpid'))
        root = PROC/str(pid)
        row = _fields(root/'status', (b'Pid', b'Tgid', b'PPid', b'Uid', b'Gid', b'NSpid'))
        data = _read(root/'stat').rsplit(b')',1)[1].split()
        ns, uid, gid = row[b'NSpid'], row[b'Uid'], row[b'Gid']
        _need(row[b'Pid'] == row[b'Tgid'] == info[b'Pid'] == (pid,)
              and row[b'PPid'] == (par,) and ns == info[b'NSpid'] and ns[0] == pid
              and uid == (uid[0],)*4 and gid == (gid[0],)*4 and data[0] in (b'S',b'R',b'D')
              and int(data[1]) == par and int(data[19]) > 0 and not _exited(self.fd))
        stamp = (ns, int(data[19]))
        if self.stamp is None:
            self.stamp = stamp
        _need(self.stamp == stamp)
        return ns,uid[0],gid[0]

    def close(self):
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None


def _identity(receipt, role, project):
    _need(role in ORDER and type(receipt) is dict and
          set(receipt) == {'id','service','project','token','type'}
          and receipt['service'] == role and receipt['type'] == 'container'
          and type(project) is str and re.fullmatch('tas-scale07-[a-f0-9]{24}', project)
          and receipt['project'] == project and receipt['id'] != receipt['token']
          and all(type(receipt[k]) is str and ID.fullmatch(receipt[k]) for k in ('id','token')))


def _state(role, user, group, argv):
    if role == 'db' and user == group and user in (0,70):
        if user == 70 and argv == PG:
            return 'postgres'
        if argv == ('bash','/usr/local/bin/docker-entrypoint.sh',*PG):
            return 'initializing'
    if role in ORDER[1:] and user == group == 1654:
        if role == 'migrate':
            if argv == MIGRATE:
                return 'migration'
            if argv == (*ENTRY,'--migrate'):
                return 'initializing'
        elif argv == WEB:
            return 'web'
        elif argv == ENTRY:
            return 'initializing'
    raise RuntimeError('ROLE_COMMAND_UNPROVEN')


def _namespace_owner():
    owner = os.getpid()
    _need(owner > 1 and os.getppid() == 1 and os.getresuid() == os.getresgid() == (0,0,0))
    _need(_fields(PROC/'self/status',(b'NSpid',))[b'NSpid'] == (owner,))
    for kind in ('uid','gid'):
        rows = [tuple(map(int,row.split())) for row in _read(PROC/'self'/(kind+'_map')).splitlines()]
        _need(rows[0][0] == 0 and rows[0][1] > 0 and rows[0][2] == 1 and
              all(any(i > 0 and u > 0 and i <= x < i+n for i,u,n in rows) for x in (70,1654)))
    return owner


def _listener_rows(ipv4, ipv6):
    # Only the isolated, identified web process's network namespace. An
    # already bound listener on any different address is never readiness.
    found = []
    for data, width in ((ipv4,8),(ipv6,32)):
        rows = data.splitlines()
        _need(rows and rows[0].split()[1] == b'local_address')
        for line in rows[1:]:
            parts = line.split()
            _need(len(parts) >= 10)
            host,port = parts[1].split(b':')
            if port == b'1F90' and parts[3] == b'0A':
                _need(host == b'0'*width and parts[7] == b'1654'
                      and parts[9].isdigit() and int(parts[9]) > 0)
                found.append(int(parts[9]))
    _need(len(found) <= 1)
    return found[0] if found else None


def _host_binary():
    p = Path(SHIM)
    s = p.lstat()
    _need(p.resolve() == p and stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode) == 0o755
          and s.st_uid not in (0,70,1654) and not os.access(p,os.W_OK))
    return (s.st_dev,s.st_ino,s.st_size,s.st_ctime_ns)


class RoleProcesses:
    """On the inside of the authenticated relay only. Never infer the budget
    from these observations. The owner pins the package, image and commands,
    separately serializes health/observer/admin, and enforces the ceilings.
    An exception permanently disqualifies this monitor for forward progress.
    """
    def __init__(self, net, peer, cd, until):
        self.owner = _namespace_owner()
        self.net, self.peer, self.cd, self.until = net, peer, cd, until
        self.live, self.seen, self.stopped_once = {}, {}, {}
        self.paired, self.sockets, self.networks = {}, {}, {}
        self.pins = []
        self.bad = self.closing = False
        self.project = None
        self.shim = _host_binary()
        self._clock()
        args = _argv(peer[0])
        root, = [v[12:] for v in args if v.startswith('--exec-root=')]
        _need(re.fullmatch('/home/runner/work/testing-hosting/testing-hosting/scale07-[a-z0-9_]{8}/exec',root))
        self.address = root+'/containerd/containerd.sock'
        _need(_argv(cd[0])[1:] == ('--config', root+'/containerd/containerd.toml'))
        self._tree()

    def _clock(self):
        limit = self.until()
        _need(not self.bad and type(limit) is float and math.isfinite(limit) and time.monotonic() < limit
              and self.owner == os.getpid() and os.getppid() == 1)
        here = self.net.proc(self.owner)
        for (pid,fd,fact),parent in ((self.peer,self.owner),(self.cd,self.peer[0])):
            _need(fact[0] == parent and fact[2] == (pid,) and fact[3] == here[3]
                  and not _exited(fd) and self.net.proc(pid) == fact)
        return limit

    def _keepers(self):
        self._clock()
        first, second = _children(1), _children(self.cd[0])
        _need(self.owner in first and not first.intersection(second))
        first.remove(self.owner)
        return {**dict.fromkeys(first,1), **dict.fromkeys(second,self.cd[0])}

    def _shim(self, pin, receipt):
        _need(pin.identity() == ((pin.pid,),0,0) and _host_binary() == self.shim
              and _argv(pin.pid) == (SHIM, '-namespace','moby','-id',receipt['id'],'-address',self.address)
              and (PROC/str(pin.pid)/'exe').samefile(SHIM)
              and pin.identity() == ((pin.pid,),0,0))

    def _pin(self,pid,parent):
        pin = _Pin(pid,parent)
        self.pins.append(pin)
        return pin

    def _tree(self):
        want = {shim.pid:shim.parent for shim,_ in self.live.values()}
        _need(len(want) == len(self.live) and self._keepers() == want)
        for role,(shim,init) in self.live.items():
            self._shim(shim,self.seen[role])
            _need(_children(shim.pid) == {init.pid})
            _need(self._view(role,init) == ('postgres' if role == 'db' else 'web'))
            if role != 'db':
                _need(not _children(init.pid))
                self._listening(role, init, first=False)
            else:
                # A census is not a connection count. Every postmaster child
                # must have the expected binary name and mapped identity;
                # the DB-only check additionally requires the five exact
                # background workers, outside any health or SQL observation.
                for child in _children(init.pid):
                    k = _Pin(child,init.pid)
                    try:
                        ns,u,g = k.identity()
                        _need(ns[1:] and len(ns)==2 and ns[1]>1 and u == g == 70)
                        _need(_read(PROC/str(child)/'comm',64) == b'postgres\n')
                        k.identity()
                    finally:
                        k.close()
            init.identity()
        _need(self._keepers()==want)

    @staticmethod
    def _view(role,init):
        ns,u,g = init.identity()
        _need(ns==(init.pid,1))
        state = _state(role,u,g,_argv(init.pid))
        _need(init.identity()==(ns,u,g))
        return state

    def _listening(self, role, init, first):
        # Wait only for this process's port, before the two authoritative
        # HTTP checks. No outbound traffic and no retry of either request.
        _need(role in ('api_a','api_b') and (role not in self.sockets) is first)
        stop = min(self._clock(),time.monotonic()+20.)
        base = PROC/str(init.pid)
        def identity():
            _need(self._view(role,init) == 'web')
            key = os.readlink(base/'ns/net')
            _need(re.fullmatch(r'net:\[[1-9][0-9]*\]',key) and key != os.readlink(PROC/'self/ns/net')
                  and self.networks.setdefault(role,key) == key and
                  len(set(self.networks.values())) == len(self.networks))
        def table():
            identity()
            result = _listener_rows(_read(base/'net/tcp',131072),_read(base/'net/tcp6',131072))
            identity()
            return result
        while True:
            _need(time.monotonic() < stop)
            self._clock()
            inode = table()
            if inode is not None:
                break
            _need(first)
            time.sleep(.05)
        # TCP tables cover the container, not the owning PID. Never rely on
        # the port alone: require that exact process to retain the socket.
        want = 'socket:[' + str(inode) + ']'
        entries = list((base/'fd').iterdir())
        _need(0 < len(entries) <= 4096 and any(os.readlink(f)==want for f in entries))
        _need(self.sockets.setdefault(role,inode) == inode and table()==inode and time.monotonic()<stop)

    def _wait_exit(self, role):
        shim, init = self.live[role]
        for task in (init,shim):
            poll = select.poll()
            poll.register(task.fd, select.POLLIN)
            while not _exited(task.fd):
                left = self._clock() - time.monotonic()
                _need(left > 0)
                poll.poll(min(100,max(1,math.ceil(left*1000))))
        _need(shim.pid not in self._keepers())
        del self.live[role]
        self.paired.pop(role,None)
        self._tree()

    def _start(self, role, receipt):
        self._clock()
        _need(not self.closing and len(self.seen) < len(ORDER)
              and role == ORDER[len(self.seen)] and
              set(self.live) == set(((),('db',),('db',),('db','api_a'))[len(self.seen)]))
        if self.project is None:
            self.project = self.net.project_key(receipt['project'])
        _identity(receipt,role,self.project)
        _need(all(b['id'] != receipt['id'] and b['token'] != receipt['token'] for b in self.seen.values()))
        self.seen[role] = dict(receipt)
        # Task creation already returned its unique ID. Accept a *single* new
        # shim only in the two allowed subreaper branches and never by name.
        current = {s.pid:s.parent for s,_ in self.live.values()}
        keep = self._keepers()
        _need(current.items() <= keep.items())
        new, = keep.keys() - current.keys()
        shim = self._pin(new,keep[new])
        self._shim(shim,receipt)
        pid, = _children(new)
        init = self._pin(pid,new)
        self.live[role] = shim,init
        while True:
            status = self._view(role,init)
            if status != 'initializing':
                break
            # This input is the shipped entrypoint, not independent evidence
            # of its subprocess limit. No owner transition until it execs.
            self._clock()
            self._shim(shim,receipt)
            _need(_children(new) == {pid})
            time.sleep(.025)
        if role == 'migrate':
            _need(status == 'migration' and not _children(pid))
            self._wait_exit(role)
        else:
            _need(status == ('postgres' if role == 'db' else 'web'))
            if role in ('api_a','api_b'):
                self._listening(role,init,first=True)
            self._tree()

    def _match(self, phase, owned):
        _need(phase in PHASES and type(owned) is dict and set(owned) == set(PHASES[phase]) == set(self.live))
        _need(all(owned[r] == self.seen[r] for r in self.live))
        self._tree()

    def _pair(self, inspected):
        _need(type(inspected) is dict and set(inspected) == set(self.live))
        self._tree()
        for role,svc in inspected.items():
            state = svc['State']
            p = state['Pid']
            _need(svc['Id'] == self.seen[role]['id'] and type(p) is int and p == self.live[role][1].pid
                  and state['Running'] is True and state['Paused'] is False and state['Restarting'] is False)
            _need(self.paired.setdefault(role,p) == p)
        self._tree()

    def _web(self, role, receipt):
        _need(role in ('api_a','api_b') and role in self.paired and not self.closing
              and self.seen[role] == receipt and self.live[role][1].pid == self.paired[role])
        self._tree()

    def _stop(self, role, receipt):
        _need(role in self.seen and receipt == self.seen[role])
        count = self.stopped_once.get(role,0)
        _need(count in (0,1))
        if role != 'migrate' and not count:
            _need(self.live and role == next(reversed(self.live)))
            self.closing = True
            self._wait_exit(role)
        _need(role not in self.live)
        self._tree()
        self.stopped_once[role] = count + 1

    def _guard(self, op, *args):
        try:
            self._clock()
            op(*args)
            self._clock()
            return True
        except BaseException:
            self.bad = True
            raise RuntimeError('ROLE_PROCESS_UNPROVEN') from None

    def wait_role(self,role,receipt):
        return self._guard(self._start,role,receipt)

    def web_only(self,role,receipt):
        return self._guard(self._web,role,receipt)

    def stopped(self,role,receipt):
        return self._guard(self._stop,role,receipt)

    def phase(self,phase,owned):
        # The outer owner verifies network and volume separately; receipts
        # sent here are exactly the currently held containers and nothing else.
        return self._guard(self._match,phase,owned)

    def pair_pids(self,inspected):
        return self._guard(self._pair,inspected)

    def borrow_pid(self,role):
        """For the inner endpoint witness only. Caller must not close fd."""
        self._guard(self._tree)
        _need(role in self.paired and self.live[role][1].pid == self.paired[role])
        init = self.live[role][1]
        return init.pid,init.fd

    def close(self):
        self.bad = True
        while self.pins:
            self.pins.pop().close()
