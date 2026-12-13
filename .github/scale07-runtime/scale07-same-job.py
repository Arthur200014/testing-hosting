"""SCALE07, single-job dispatcher. No CLI, workflow, default socket or live issuer.

Receipts are produced by an already admitted private supervisor, not read from
a path, supplied as JSON or inferred from a scan. The image-only lease is
consumed once, closed, and NEVER extended, cleared or reused for the DB phase.
The independent supervisor must retain every original pin across handoff,
including cancellation ownership. The normal route disposes the owned whole
scope, not a DELETE by volume name or an image-only release with a live DB.
"""
from contextlib import ExitStack, closing
from copy import deepcopy
from hashlib import sha256
import json
import math
import os
import re
from pathlib import Path
import time
import sys
import stat
from types import ModuleType


def _module(name, pin):
    src = Path(__file__).with_name(name)
    data = src.read_bytes()
    if sha256(data).hexdigest() != pin:
        raise ImportError('wrong private module')
    m = ModuleType('_' + src.stem.replace('-', '_'))
    m.__file__ = str(src)
    exec(compile(data, str(src), 'exec'), vars(m))
    return m


vfs = _module('scale07-vfs-lifecycle.py', '7b5ca9e58e09dcafd7ebe066e31a8b8d112b7f3e482e4f58a04af3084864c7c5')
loop = _module('scale07-loopback-witness.py', '0839a76fad7874cb9a6f5978a0d7e9206adb69f1f71a0a5c8a78d79a6b407ef0')
pg_archive = _module('scale07-pg-archive.py', '1d7dccf6b8472ea713554cde7df74519e7f74fb4731ef216ace26afa13f8e164')
paired = _module('scale07-paired-engine.py', '8312d9d60a4a4fbbabae1ac1fc97706d4905487adf9dada3bdf678276d89cdc2')
channel = _module('scale07_lease_channel.py', '0b91561af68d9d7725caa8efd55c4e45880292e9bf9dbd8265d07075f926c314')
observers = _module('scale07-observer-dispatch.py', '547c2f3af73dc0a4719f2ba2357593ed4cf14d2b344851bcf4beccae701d6660')
if 'scale07_lease_channel' in sys.modules:
    raise ImportError('foreign channel')
sys.modules['scale07_lease_channel'] = channel
try:
    worker_seed = _module('scale07-worker-seed.py', '5034de2691b29382388a6becc0f3adb2767a262ece25dca63aa6b2394053d45a')
    admin_fd = _module('scale07_admin_fd.py', 'eb83846b8ae857a1e4e56208ab0e7ad38a4070f57f99bbd226640cb0fc94e224')
finally:
    del sys.modules['scale07_lease_channel']
stage, net, require = vfs.stage, vfs.net, vfs.require

SOURCE = '1e313d50b17209f2ffce99834417bd0b56c8458b'
V6 = 'f1aa13b2a52c5c0073c58d66913fec344f88e66e'
PG_INDEX = 'sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67'
PG_MANIFEST = 'sha256:a47ffc115cc828d446c940effea9911ff81d845434449b821e260fbeab6bbf11'
PG_LOCAL = 'postgres:17-alpine'
PROXY_SHA = '926cbaa770646e436c0858c9d388a00695f29218ff165562eb29d28daceca774'

# Cumulative caps within the original single 18-minute ceiling. No additions
# on transition, retries, or grace period borrowed from 120s cleanup reserve.
LIMITS = dict(preparation=480, db=540, migration=630, a=720, b=810,
              ordinary=870, rooms=960, cleanup=1080)


# No traces, paths, local data, worker-provided errors or free-form strings
# may cross the launcher. Keep only the first known, pinned-frame site in
# each lane; these are triage hints, not evidence for admission or cleanup.
_sites = dict(work=(0, 0), cleanup=(0, 0))


def failure_sites():
    return {k: list(v) for k, v in _sites.items()}


def _note(lane, error):
    if _sites[lane] != (0, 0):
        return
    try:
        locations = (None, stage, paired, observers, net, vfs, loop, pg_archive,
                     channel, sys.modules.get('scale07_supervisor'))
        frames = {id(globals()): 1}
        frames.update({id(vars(m)): i for i, m in enumerate(locations, 1) if type(m) is ModuleType})
        tb = BaseException.__traceback__.__get__(error)
        while tb is not None:
            code = tb.tb_frame.f_code
            unit = frames.get(id(tb.tb_frame.f_globals))
            if unit and code.co_name not in ('require', 'need', '_need', '_must') and 0 < tb.tb_lineno <= 9999:
                _sites[lane] = (unit, tb.tb_lineno)
            tb = tb.tb_next
    except Exception:
        pass  # A failed diagnostic must never mask the refusal or delay teardown.


def _chains(pg, runtime):
    require(pg.iid == vfs.PG and pg.index == PG_INDEX and pg.manifest == PG_MANIFEST and pg.ref == PG_LOCAL
            and len(pg.layers) == 9 and runtime.commit == SOURCE,
            'UNRECOGNIZED_POSTGRES_OR_RUNTIME')
    chains = []
    for layer in pg.layers:
        stage._digest(layer)
        chains.append(vfs._hash((chains[-1] + ' ' + layer).encode('ascii')) if chains else layer)
    require(len(set(chains + list(vfs._chains(runtime)) + [pg.iid, runtime.iid])) == 18,
            'UNBOUND_CHAINS')
    return tuple(chains)


def _paired_catalog(pg, runtime, records, pg_inspect, app_inspect, app_size):
    """Two *specific* images only. The PG tag is a local alias, never a source."""
    require(type(records) is list and len(records) == 2, 'PAIRED_INVENTORY')
    apps = [x for x in records if x['Id'] == runtime.iid]
    require(stage._inventory(apps, runtime) == stage._inspect(app_inspect, runtime) == app_size,
            'RUNTIME_REPLACED')
    item, = [x for x in records if x['Id'] == pg.iid]
    size = item['Size']
    require(type(size) is int and size > 0 and item['ParentId'] == '' and item['Containers'] == -1,
            'PG_SUMMARY')
    for row in (item, pg_inspect):
        require(row['Id'] == pg.iid and row['RepoTags'] == [PG_LOCAL] and row['RepoDigests'] == []
                and row.get('Descriptor') is None and not row.get('Manifests') and row['Size'] == size,
                'PG_REPLACED')
    cfg = pg_inspect['Config']
    require(pg_inspect['Parent'] == '' and pg_inspect['Os'] == 'linux'
            and pg_inspect['Architecture'] == 'amd64' and not pg_inspect.get('Variant')
            and not pg_inspect.get('OsVersion') and pg_inspect['RootFS'] == dict(Type='layers', Layers=list(pg.layers))
            and pg_inspect['GraphDriver'] == dict(Name='vfs', Data=None)
            and cfg['WorkingDir'] == '/' and cfg['StopSignal'] == 'SIGINT'
            and cfg['Entrypoint'] == ['docker-entrypoint.sh'] and cfg['Cmd'] == ['postgres']
            and tuple(cfg['Env']) == pg.env and cfg.get('User', '') == ''
            and cfg.get('Volumes') == {'/var/lib/postgresql/data': {}}
            and cfg.get('ExposedPorts') == {'5432/tcp': {}}
            and all(x in ([{}, None] if not pg.labels else [dict(pg.labels)])
                    for x in (item.get('Labels'), cfg.get('Labels'))), 'PG_INSPECT')
    return size


def _pin_postgres(parent, app_roots, runtime, pg, size):
    """Add the nine PG chain directories and roots beside seven still-held app roots.

    No traversal, deletion, or chmod of layer contents. During writable phases
    require the supervisor's independent mount/alias and full-set enforcement.
    """
    refs = vfs._Roots(parent, runtime)
    try:
        app_roots._check()
        refs.phase = 'CAPTURING'
        refs._shape()
        chains = _chains(pg, runtime)
        refs._only(vfs.CONTENT, {pg.iid[7:], runtime.iid[7:]})
        raw = refs._read(vfs.CONTENT + (pg.iid[7:],), 1 << 20)
        require(vfs._hash(raw) == pg.iid and json.loads(raw)['rootfs'] ==
                dict(type='layers', diff_ids=list(pg.layers)), 'PG_IID')
        refs._only(vfs.CHAINS, {x[7:] for x in (*chains, *app_roots.chains)})
        dirs = {p[-1] for p in app_roots.subject if p[:-1] == vfs.CACHE}
        require(len(dirs) == 7, 'RUNTIME_ROOTS')
        total = 0
        for i, chain in enumerate(chains):
            d = vfs.CHAINS + (chain[7:],)
            refs._open(d, subject=True)
            refs._only(d, {'diff', 'cache-id', 'size', 'tar-split.json.gz'} | ({'parent'} if i else set()))
            if i:
                require(refs._read(d + ('parent',)) == chains[i-1].encode(), 'PG_PARENT')
            require(refs._read(d + ('diff',)) == pg.layers[i].encode(), 'PG_DIFF')
            raw = refs._read(d + ('size',))
            require(re.fullmatch(rb'0|[1-9][0-9]{0,12}', raw), 'PG_SIZE')
            total += int(raw)
            cache = net.full_id(refs._read(d + ('cache-id',)).decode('ascii'))
            require(cache not in dirs, 'PG_SHARED_CACHE')
            dirs.add(cache)
            refs._open(d + ('tar-split.json.gz',), file=True, subject=True)
            refs._open(vfs.CACHE + (cache,), subject=True)
        require(total == size, 'PG_SUMMARY_MISMATCH')
        refs._only(vfs.CACHE, dirs)
        refs.phase = 'PAIRED'
        refs._check()
        app_roots._check()
        require(len({(r.pins[p][1].st_dev, r.pins[p][1].st_ino)
                     for r in (refs, app_roots) for p in r.subject}) == 112, 'SHARED_ROOTS')
        return refs
    except BaseException:
        refs.close()
        raise


def _gone(held):
    # This proves release of the original 49+63 pinned entries only. Separate
    # PGDATA, writable layer, network, and entire owned-state evidence is required.
    require(len(held) == 2, 'INCOMPLETE_PINS')
    for refs in held:
        for path in refs.subject | {()}:
            fd, initial = refs.pins[path]
            now = os.fstat(fd)
            require(os.path.samestat(now, initial) and vfs._mount(fd) == refs.mount
                    and now.st_nlink == 0, 'VFS_RELEASE_UNPROVEN')


def _empty_census(pair, owned, network=None):
    """Only before/after all containers. Require all six + unfiltered inventories."""
    project = pair.project
    for kind in net.TYPES:
        for mode in net.MODES:
            listed = net.rows(kind, pair.list_owned(kind, mode))
            net.exact_set(project, kind, listed, owned, network)
        all_rows = net.rows(kind, pair.list_owned(kind, 'unfiltered'))
        if kind == 'network':
            builtins = [(n['Name'], n['Driver'], net.full_id(n['Id'])) for n in all_rows
                        if n['Name'] in ('host', 'none')]
            require(len(builtins) == 2 and set(builtins) == pair.builtin, 'BUILTIN_CHANGED')
            all_rows = [n for n in all_rows if n['Name'] not in ('host', 'none')]
        net.exact_set(project, kind, all_rows, owned, network)


def _resources(pair):
    """Controller must fsync ENTER/INTENT and reply in its own one-shot ledger."""
    project = pair.project
    _empty_census(pair, {})
    nonce = os.urandom(32).hex()
    v = pair.create_volume_once(nonce, net.empty_volume_create(project, nonce))
    receipt = net.created_receipt(pair.root, project, nonce, v.response, v.start, v.end)
    require(v.issued == receipt, 'VOLUME_RECEIPT')
    net.verify_event(v.event, receipt['name'], v.start, v.end)
    owned = dict(volume=receipt)
    _empty_census(pair, owned)
    net.exact_set(project, 'volume', [pair.inspect_volume()], owned)
    key = os.urandom(32).hex()
    require(key != nonce, 'OPERATION_REPLAY')
    n = pair.create_network_once(key, net.network_packet(project, key))
    network = net.network_receipt(project, key, n.response, pair.builtin)
    require(n.issued == network, 'NETWORK_RECEIPT')
    net.network_event(n.event, network, n.start, n.end)
    owned['network'] = network
    view = pair.inspect_network()
    created = net.verify_empty_network(view, network)
    require(n.start // 1000 <= created <= n.end // 1000, 'NETWORK_TIMESTAMP')
    _empty_census(pair, owned, view)
    return owned


def _snapshot(pair, phase, owned, images):
    # No host listener test is ever taken from the worker or vice versa.
    before = loop.outer_clear()
    project = pair.project
    expected = set(loop.PHASES[phase])
    require(set(owned) == {'network', 'volume'} | expected, 'RECEIPT_SCOPE')
    require(pair.assert_bound(phase, deepcopy(owned)) is True, 'LIVE_LEASE_UNPROVEN')
    network, inspected = pair.current_inventory()
    require(network.get('Labels') == net.labels(project, 'network', owned['network']['token']),
            'NETWORK_LABEL')
    for role in expected:
        item, r = inspected[role], owned[role]
        require(item['Name'] == '/' + net.canonical(project, role) and r['project'] == project
                and all(item['Config']['Labels'][k] == v
                        for k, v in net.labels(project, role, r['token']).items()), 'ROLE_BINDING')
    loop.targets(project, network, phase, inspected, owned, images)
    # This operation must be performed by the separate, already-authenticated
    # daemon-side monitor, never by entering another process's namespace.
    report = pair.observe_inside(loop.observe_inside, before, project, network, phase,
                                 inspected, deepcopy(owned), images, PROXY_SHA)
    require(loop.finish_outer(before, report) == dict(
        observed=len(expected), browserPort=(phase == 'browser'), runtimeAdmission='BLOCKED',
        continuousExclusivity='NOT_PROVEN', productAcceptance='NOT_RUN'), 'LOOPBACK_WITNESS')
    if phase == 'browser':
        require(pair.editor_listener_bound() is True, 'SITE_SOCKET_UNVERIFIED')
    require(pair.assert_bound(phase, deepcopy(owned)) is True, 'LIVE_LEASE_UNPROVEN')


def _start(pair, role, image, owned, used):
    # Includes the original, individually persisted create response, a
    # pre-start owned-ID inspection, and no restart/port substitution.
    require(role in loop.ROLES and role not in used, 'ROLE_REPLAY')
    used.add(role)
    r = deepcopy(pair.start_role_once(role, image))
    cid, nonce = net.full_id(r['id']), net.full_id(r['token'])
    require(r == dict(project=pair.project, type='container', service=role, id=cid, token=nonce)
            and all(cid != o.get('id') and nonce != o['token'] for o in owned.values()), 'SERVER_SCOPE')
    owned[role] = r


def _migration(pair, runtime, owned):
    m = pair.migrate_once(runtime.iid)
    r = m.receipt
    require(r == dict(project=pair.project, type='container', service='migrate',
                      id=net.full_id(r['id']), token=net.full_id(r['token']))
            and all(r['id'] != o.get('id') and r['token'] != o['token'] for o in owned.values())
            and m.image == runtime.iid and m.database_id == owned['db']['id']
            and m.terminated is True and m.removed is True and m.oom is False
            and type(m.exit_code) is int and m.exit_code == 0, 'MIGRATION_UNPROVEN')


class _Progress:
    def __init__(self, absolute_deadline):
        # The outer launcher starts the clock BEFORE Git. The preparation
        # and final cleanup reserve run on that same clock, not a fresh 18m.
        now = time.monotonic()
        self.valid = (type(absolute_deadline) is float and math.isfinite(absolute_deadline)
                      and now + 120 < absolute_deadline <= now + LIMITS['cleanup'])
        self.stop = absolute_deadline if self.valid else now
        self.start = min(now, self.stop - LIMITS['cleanup'])
        self.status = {k: 'NOT_RUN' for k in LIMITS}
        self.active = self.primary = self.original_failure = None
        self.until = self._mark = None

    def markers(self, stack, workspace):
        # Pre-existing, fixed parent marker only: no caller-selected output.
        # Hold the original descriptor through all phases, never recreate or
        # follow a replacement. Values are not used as authority or success.
        require(self._mark is None and self.active == 'preparation' and
                Path.cwd() == workspace == workspace.resolve() and
                re.fullmatch('/tmp/s7-[a-z0-9_]{8}', str(workspace)), 'PHASE_SCOPE')
        path = workspace/'phase'
        fd = os.open(path, os.O_RDWR | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK)
        stack.callback(os.close, fd)
        old = b'pg-sealed'

        def check(data):
            st = os.fstat(fd)
            require(os.path.samestat(st, path.lstat()) and stat.S_ISREG(st.st_mode)
                    and stat.S_IMODE(st.st_mode) == 0o600 and st.st_nlink == 1
                    and st.st_uid == os.getuid() and st.st_gid == os.getgid()
                    and st.st_size == len(data) and os.pread(fd, 64, 0) == data, 'PHASE_FILE')

        def mark(name):
            nonlocal old
            require(name in LIMITS and name != 'preparation', 'PHASE_NAME')
            next_value = ('private-' + name).encode('ascii')
            check(old)
            require(os.pwrite(fd, next_value, 0) == len(next_value), 'PHASE_WRITE')
            os.ftruncate(fd, len(next_value))
            check(next_value)
            old = next_value
        check(old)
        self._mark = mark

    def begin(self, name, cap):
        require(self.valid and name in self.status and self.status[name] == 'NOT_RUN', 'PHASE_REPLAY')
        now = time.monotonic()
        reserve = 120 if name != 'cleanup' else 0
        self.until = min(now + cap, self.start + LIMITS[name], self.stop - reserve)
        self.active = name
        self.status[name] = 'INCOMPLETE'
        if self._mark is not None:
            try:
                self._mark(name)
            except Exception:
                # A reporting error must never prevent owner teardown.
                if name != 'cleanup':
                    raise
        require(self.until > now, 'DEADLINE')
        return self.until

    def end(self):
        require(time.monotonic() < self.until, 'DEADLINE')
        self.status[self.active] = 'OBSERVED'

    def output(self, reason):
        return dict(status='BLOCKED', reason=reason, latest=self.primary or self.active or 'prerequisites',
                    phases=dict(self.status), runtimeAdmission='BLOCKED',
                    productAcceptance='NOT_RUN', capacity='NOT_RUN')


def _node(worker, op):
    doc = worker.step(op)
    require(doc.get('op') == op and doc.get('runtimeAdmission') == 'BLOCKED'
            and doc.get('productAcceptance') == 'NOT_RUN', 'WORKER_SEQUENCE')
    if op == 'preflight':
        require(doc['pins'] == 12 and doc['allocated'] == [49, 49, 76, 88, 88, 88], 'WORKER_PINS')
    elif op in ('dbOnly', 'beforeA', 'beforeB'):
        n = doc['observedOtherClients']
        require(type(n) is int and 0 <= n <= (28 if op == 'beforeB' else 1), 'UNEXPLAINED_CLIENTS')
    elif op in ('healthA', 'healthB'):
        require(doc['checks'] == 2, 'READINESS_UNVERIFIED')
    elif op == 'ordinary':
        require(doc['owners'] == {'a': 1, 'b': 1}, 'OWNER_COUNT')
    elif op == 'rooms':
        require(doc['status'] == 'CRITERION_MATCH' and doc['rooms'] == 2 and doc['members'] == 4
                and doc['strokes'] == 4 and doc['reconnects'] == 2 and doc['head'] == [2, 2]
                and doc['journalSnapshots'] == 2, 'TWO_ROOM_EVIDENCE')


class _Controls:
    """Front half binds exactly one normalized Compose result. After the
    controller handoff only the fixed owner/observer RPCs remain reachable.
    """
    def __init__(self, job, source):
        self.job = job
        self.source = source
        self.project = self.socket = self.fixture = self.pair = None

    def initial(self, engine):
        require(self.project is None and type(engine) is net.LiveEngine and not engine._closed,
                'CONTROL_REUSE')
        self.project, self.socket = net.project_key(engine._scope), engine._check()

    def attach(self, pair):
        require(self.fixture and self.pair is None and pair.project == self.project, 'CONTROL_SCOPE')
        self.pair = pair

    def dispatch(self, op, method, args):
        if op == 'close':
            require(method == 'closeObserver' and not args and self.job.close_observer(self.pair) is True,
                    'OBSERVER_NOT_RELEASED')
            return True
        require(self.project and self.job.assert_worker_scope(op, self.project) is True, 'WORKER_UNBOUND')
        if method == 'assertOwnedScope':
            require(args == [self.project], 'WORKER_SCOPE_CHANGED')
            return True
        if op == 'preflight' and method == 'resolveCompose':
            require(self.fixture is None and self.pair is None, 'COMPOSE_REPLAY')
            raw, = args
            self.fixture = deepcopy(raw)
            spec = paired.compose_input(self.project, raw, self.source, self.socket)
            # Output is independently validated by verifyResolved and
            # verifyOwnerTopology in the same worker before preflight returns.
            result = self.job.resolve_compose(spec)
            require(type(result) is bytes and 0 < len(result) <= spec['maximum_bytes'], 'COMPOSE_READ')
            return paired._decode(result)
        require(self.pair is not None, 'NO_CONTROLLER')
        if method == 'requireBound':
            expected = {'dbOnly': ['migration', 49], 'beforeA': ['start-a', 49],
                        'beforeB': ['start-b', 76], 'journal': ['journal-setup', 88],
                        'ordinary': ['ordinary', 88]}
            require(op in expected and args == expected[op] and self.job.require_bound(*args) is True,
                    'PROCESS_ENVELOPE')
            return True
        return self.pair.dispatch_worker(op, method, args)


class _Cleanup:
    """Registered before the first acquisition, entered even on cancellation.

    The admitted owner retains separate original process/FD custody. On an
    unacknowledged mutation, timer loss, or missing pin, deliberately do not
    repair this lease by name search; its independent emergency path is the
    only permitted fallback and this controller cannot certify success.
    """
    def __init__(self, p, job):
        self.p, self.job = p, job
        self.worker = self.monitor = self.pair = self.owned = None
        self.outer = self.held = self.confirm = None
        self.attempted = False
        # A method on an arbitrary caller never qualifies: _run requires the
        # original supervisor before entering the job or acquiring artifacts.
        require(callable(getattr(job, 'emergency_cleanup', None)), 'EMERGENCY_OWNER_UNAVAILABLE')

    def arm(self, monitor, pair, outer, held, owned, confirm):
        require(self.worker and self.pair is None and
                monitor.arm(held, deepcopy(owned)) is True, 'ROLE_PINS_MISSING')
        self.monitor, self.pair, self.outer = monitor, pair, outer
        self.held, self.owned, self.confirm = held, owned, confirm

    def _reverse(self, complete):
        pair, owned = self.pair, self.owned
        require(pair is not None and self.worker is not None, 'INCOMPLETE_SCOPE')
        order, count = pair.begin_release(deepcopy(owned))
        stages = {(): 'empty', ('db',): 'db', ('api_a','db'): 'a', ('api_b','api_a','db'): 'b'}
        require(order in stages and type(count) is int and
                count in {(): (0,), ('db',): (1, 2), ('api_a','db'): (3,), ('api_b','api_a','db'): (4,)}[order]
                and (not complete or count == 4), 'UNCONFIRMED_SCOPE')
        self.confirm(stages[order])
        for i, role in enumerate(order):
            require(pair.stop_and_release_exact(deepcopy(owned[role])) is True, 'RELEASE_UNPROVEN')
            del owned[role]
            self.confirm(stages[order[i+1:]])
        _empty_census(pair, owned, pair.inspect_network())
        require(pair.stop_disposable_scope(self.held) is True, 'SCOPE_DISPOSAL_UNPROVEN')
        _gone(self.held)
        require(self.monitor.prove_unlinked() == dict(roleRootLinksGone=7*count,
                pgdataRootGone=True, wholeState='NOT_PROVEN'), 'ROLE_LINKS_UNPROVEN')
        require(loop.outer_clear() == self.outer, 'OUTER_CHANGED')
        require(self.job.require_terminal_proof() is True, 'TERMINAL_UNPROVEN')

    def finish(self, complete):
        require(not self.attempted, 'CLEANUP_REPLAY')
        self.attempted = True
        p = self.p
        if not complete:
            p.primary = p.active or 'prerequisites'
        released = False
        try:
            # Always attempt to settle the authorized worker, even if the
            # cleanup clock has expired. The channel enforces its own bound.
            try:
                require(self.job.deadline(p.begin('cleanup', 120), cleanup=True) is True, 'PHASE_TIMER')
            finally:
                if self.worker is not None:
                    require(self.worker.close() == dict(op='closed', runtimeAdmission='BLOCKED',
                                                       productAcceptance='NOT_RUN'), 'WORKER_CLOSE')
            # Before arm() there is no verified paired scope. Never invent
            # a failed release for it, nor infer that the launcher was idle.
            # Only the original job owner can contain a partial acquisition.
            if complete or self.pair is not None:
                self._reverse(complete)
                p.end()
                released = True
        except BaseException as error:
            _note('cleanup', error)
            if complete:
                raise
        finally:
            if not released:
                # No retry or unscoped operations here. A missing, lost, or
                # ambiguous scope is INCOMPLETE even if containment succeeds.
                p.status['cleanup'] = 'INCOMPLETE'
                try:
                    self.job.emergency_cleanup()
                except Exception as error:
                    # Preserve the primary phase, record a real owner failure
                    # if no earlier cleanup step already failed.
                    _note('cleanup', error)



def _run(p, checkout, workspace, supervisor):
    # This gate still rejects all unverified callers before any I/O. Bootstrap
    # must independently bind the reviewed executable, clock, private worker,
    # full process ceilings and emergency containment, even on BaseException.
    stage._require_vfs_supervisor(supervisor)
    with supervisor.job(SOURCE, V6, p.stop) as job, ExitStack() as stack:
        cleanup = _Cleanup(p, job)
        complete = False
        try:
            require(job.deadline(p.begin('preparation', 480)) is True, 'PHASE_TIMER')
            # Both acquisitions are within the one approved preparation scope;
            # do not transfer the earlier CI receipt or substitute registry tags.
            app, afd, ast, admin, seed = stack.enter_context(
                stage._fresh_build(checkout, workspace, admin=True, worker=worker_seed))
            worker_seed._pin(seed)
            require(stage._fd_pin(seed.fd) == seed.stamp and seed.digest == worker_seed.DIGEST,
                    'WORKER_IDENTITY')
            require((admin.payload, admin.image_iid, admin.archive) == (app.payload, app.iid, app.archive)
                    and stage._fd_pin(admin.fd) == admin.stamp, 'ADMIN_IDENTITY')
            pg, pfd, pst = stack.enter_context(pg_archive.fresh_pg(workspace, stage))
            p.markers(stack, workspace)
            _chains(pg, app)
            require(ast[:2] != pst[:2] and app.source ==
                    'f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac', 'ARCHIVE_BINDING')
            for _ in stage._chunks(pfd, pst, pg.archive):
                pass
            outer = loop.outer_clear()
            control = _Controls(job, None)
            worker = cleanup.worker = job.private_worker(channel.WorkerChannel, control.dispatch, admin_fd, admin,
                                                         worker_seed, seed)
            net.project_key(worker.project)
            control.source = job.source_root
            require(type(control.source) is type(Path('/')) and
                    re.fullmatch('/tmp/scale07-[a-f0-9]{24}/source', str(control.source)), 'PRIVATE_SOURCE')
            engine = stack.enter_context(supervisor.owned_scope(app, worker.project))
            require(type(engine) is net.LiveEngine and engine._scope == worker.project, 'JOB_PROJECT')
            control.initial(engine)
            _node(worker, 'preflight')
            require(control.fixture is not None, 'MISSING_COMPOSE')
            with closing(engine):
                journal = stack.enter_context(closing(stage._Ledger(engine)))
                require(not journal._ledger, 'STALE_IMPORT')
                roots = stack.enter_context(closing(vfs._Roots(journal.parent, app)))
                roots.empty_start()
                observed = stage._stage(supervisor, engine, app, afd, ast, journal)
                token, size = vfs._issued(journal, engine, app, ast)
                require(token == observed['token'] and observed['runtimeAdmission'] == 'BLOCKED',
                        'IMPORT_RECEIPT')
                witness = roots.capture(size)
                roots.recheck()
                # Seal this controller permanently. An atomic transfer under the
                # job parent, not re-entry into LiveEngine.reconcile/confirm_volume.
                handoff = job.seal_import(engine, journal, app, witness, roots)
                daemon, root, builtin = engine._daemon, engine._root, frozenset(engine._builtin)
            require(engine._closed and engine._attempted, 'IMPORT_STILL_ACTIVE')
            monitor = job.consume_once(handoff, app, pg)
            pair = paired.bind(stage, supervisor, monitor, engine, app, pg, control.fixture, observers)
            control.attach(pair)
            require(pair.project == worker.project and pair.daemon == daemon and pair.root == root
                    and frozenset(pair.builtin) == builtin and loop.outer_clear() == outer, 'TRANSFER_CHANGED')
            roots.recheck()
            journal.check()
            # PG producer keeps the pinned deployment-local alias, which gives
            # a different stream record from the untagged application image.
            reply = pair.import_pg_once(pg, pfd, pst)
            require(reply.response == {'stream': 'Loaded image: postgres:17-alpine\n'}
                    and reply.receipt == pg.receipt(), 'PG_REPLY')
            stage._event(reply.load_event, pg, reply.start, reply.end)
            def catalog():
                return _paired_catalog(pg, app, pair.images(), pair.inspect_pg(), pair.inspect_app(), size)
            pg_size = catalog()
            pg_roots = stack.enter_context(closing(_pin_postgres(journal.parent, roots, app, pg, pg_size)))
            held = (roots, pg_roots)
            images = dict(runtime=app.iid, db=pg.iid)

            def pinned():
                require(stage._fd_pin(afd) == ast and stage._fd_pin(pfd) == pst, 'IMAGE_REPLACED')
                journal.check()
                for r in held:
                    r._check()
                require(catalog() == pg_size, 'CATALOG_REPLACED')

            owned = _resources(pair)
            def confirm(phase):
                pinned()
                _snapshot(pair, phase, owned, images)

            cleanup.arm(monitor, pair, outer, held, owned, confirm)
            confirm('empty')
            p.end()
            used = set()
            require(job.deadline(p.begin('db', 60)) is True, 'PHASE_TIMER')
            _start(pair, 'db', pg.iid, owned, used)
            confirm('db')
            require(monitor.pgdata_mapped() is True, 'PGDATA_MAP_UNPROVEN')
            _node(worker, 'dbOnly')
            p.end()

            require(job.deadline(p.begin('migration', 90)) is True, 'PHASE_TIMER')
            confirm('db')
            _migration(pair, app, owned)
            confirm('db')
            _node(worker, 'bootstrap')
            confirm('db')
            p.end()
            for letter in ('a', 'b'):
                require(job.deadline(p.begin(letter, 90)) is True, 'PHASE_TIMER')
                _node(worker, 'before' + letter.upper())
                _start(pair, 'api_' + letter, app.iid, owned, used)
                confirm(letter)
                _node(worker, 'health' + letter.upper())
                require(pair.require_sole_web('api_' + letter) is True, 'WEB_PROCESS')
                p.end()

            require(job.deadline(p.begin('ordinary', 60)) is True, 'PHASE_TIMER')
            _node(worker, 'journal')
            confirm('b')
            _node(worker, 'ordinary')
            p.end()
            require(job.deadline(p.begin('rooms', 90)) is True, 'PHASE_TIMER')
            # Snapshot matches are necessary, not sufficient, for a live browser.
            require(job.require_browser_lease() is True, 'BROWSER_UNPROVEN')
            _node(worker, 'site')
            confirm('browser')
            _node(worker, 'rooms')
            confirm('browser')
            p.end()
            complete = True
        except BaseException as error:
            p.original_failure = error
            _note('work', error)
            raise
        finally:
            cleanup.finish(complete)


def run_once(checkout, workspace, supervisor, *, absolute_deadline=None):
    """Fixed aggregate result, never forward exceptions, credentials or receipts."""
    paired._http_failure = ()
    paired._start_cause = (0, 0)
    _sites.update(work=(0, 0), cleanup=(0, 0))
    p = _Progress(absolute_deadline)
    if not p.valid:
        return p.output('INVALID_JOB_DEADLINE')
    try:
        _run(p, checkout, workspace, supervisor)
    except Exception as failure:
        _note('cleanup' if p.active == 'cleanup' and p.original_failure is not failure else 'work', failure)
        # Outer context exit is part of terminal disposal. A failure there
        # cannot convert an otherwise complete run to a cleanup observation.
        if p.original_failure is not failure and p.status['cleanup'] == 'OBSERVED':
            p.status['cleanup'] = 'INCOMPLETE'
        return p.output('EXCLUSIVE_POPULATED_VFS_DISPOSAL_NOT_ATTESTED'
                        if p.active is None else 'PRIVATE_PHASE_OR_CLEANUP_UNPROVEN')
    if p.primary is not None or set(p.status.values()) != {'OBSERVED'}:
        return p.output('PRIVATE_PHASE_OR_CLEANUP_UNPROVEN')
    return p.output('OBSERVATION_ONLY')
