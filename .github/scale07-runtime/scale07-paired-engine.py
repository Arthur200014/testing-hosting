"""Private paired Engine v1.48 I/O. No CLI, paths, URLs or restart API.

Install in the one-shot dispatcher only after a reviewed parent binds the
original pidfds/daemon/socket/storage to the complete phase monitor. Neither
this file nor a supplied command/receipt can do that. Keep issuer closed.
"""
from copy import deepcopy
from datetime import datetime
import hashlib
import http.client
import io
import json
import os
import re
import socket
import struct
import time
from types import SimpleNamespace


def _must(ok, reason='PAIRED_UNPROVEN'):
    if not ok:
        raise ValueError(reason)


def _unique(items):
    _must(len(items) == len(dict(items)), 'DUPLICATE_KEY')
    return dict(items)


def _decode(raw):
    def invalid(_):
        raise ValueError('NON_FINITE')
    return json.loads(raw.decode('utf-8'), object_pairs_hook=_unique, parse_constant=invalid)


class _Clocked(io.RawIOBase):
    """Bound each recv to the same deadline, including split HTTP frames."""
    def __init__(self, conn, deadline):
        super().__init__()
        self.conn, self.deadline = conn, deadline

    def readable(self):
        return True

    def makefile(self, mode):
        _must(mode == 'rb')
        return io.BufferedReader(self)

    def readinto(self, buf):
        self.deadline()
        return self.conn.recv_into(buf)


# First categorized HTTP refusal in this one-shot controller only. Callsites
# bind the method+route enum. Never retain request bytes, peer text, or body.
_http_failure = ()


# Observation only. No error text, identifier or length crosses the receipt.
# 0 = unavailable; 1 = valid but no matching stage. Only match anchored,
# versioned wrappers, never a keyword somewhere in a user-controlled suffix.
_start_cause = (0, 0)


class _StartResponse(http.client.HTTPResponse):
    # CPython collapses HTTP/1.x >= 1.1 to 11. Keep the old guard, but
    # exclude other versions and interim responses from error diagnostics.
    def _read_status(self):
        result = super()._read_status()
        self.single11 = not hasattr(self, 'single11') and result[0] == 'HTTP/1.1'
        return result


def _stage(text):
    # Moby v28.0.4: volume/mounts, daemon/container_operations_unix,
    # libnetwork/{network,endpoint,sandbox_linux,osl,drivers/bridge}.
    if text.startswith(("error while mounting volume '", "error while creating mount source path '")):
        return 10
    if text.startswith('mounting shm tmpfs: '):
        return 11
    if re.fullmatch(r'(?:open|mkdir|write|chmod|chown|rename) /[^\r\n]+: (?:no space left on device|read-only file system)', text):
        return 13
    # daemon/start_linux.go:37 wraps allocateNetwork only.
    wrapper = 'failed to set up container networking: '
    wrapped = text.startswith(wrapper)
    text = text.removeprefix(wrapper)
    endpoint = re.match(r'failed to create endpoint [\w.-]+ on network [\w.-]+: ', text)
    detail = text[endpoint.end():] if endpoint else text
    if (re.match(r'failed to add the host \([^()]+\) <=> sandbox \([^()]+\) pair interfaces: ', detail)
            or detail.startswith(('bridge port not forwarding after ', 'failed to create bridge "',
                                  'failed to set MTU on host interface ', 'failed to set MTU on sandbox interface '))):
        return 21
    if endpoint or text.startswith('failed to add endpoint: '):
        return 20
    if (re.match(r'failed to add interface [\w.-]+ to sandbox: ', text)
            or text.startswith(('failed to set namespace on link "', 'failed get network namespace "',
                                'failed to create a netlink handle: ', 'failed to set IPv4 default route: ',
                                'failed to set IPv6 default route: ', 'failed to set gateway: '))):
        return 22
    ext = re.match(r'driver failed programming external connectivity on endpoint [\w.-]+ \([0-9a-f]{64}\): ', text)
    detail = text[ext.end():] if ext else text
    if detail.startswith(('failed to bind host port ', 'failed to listen on TCP socket: ')):
        return 23
    if detail.startswith(('failed to start userland proxy for port mapping ', 'failed to create socket for userland proxy for ',
                          'failed to bind socket for userland proxy for ')):
        return 24
    if ext:
        return 25
    if wrapped:
        return 26
    # Moby v28.0.4 daemon/{oci_linux,apparmor_default}.
    if text in ("rootless systemd driver doesn't support cgroup v1",
                'option WritableCgroups conflicts with user namespaces and rootless mode',
                'mount options conflict: ReadOnlyNonRecursive && ReadOnlyForceRecursive',
                '$ROOTLESSKIT_PARENT_EUID is not set (requires RootlessKit v0.8.0)') or text.startswith(
                    ('populateCommonSpec: BaseFS of container ', 'invalid $ROOTLESSKIT_PARENT_EUID: ')):
        return 30
    if text.startswith('Could not check if docker-default AppArmor profile was loaded: '):
        return 31
    if text.startswith('AppArmor enabled on system but the docker-default profile could not be loaded: '):
        return 34
    # Moby libcontainerd/remote/client.go:237; containerd v2.4.2
    # core/runtime/v2/task_manager, cmd/containerd-shim-runc-v2/{manager,runc,process}.
    task = 'failed to create task for container: '
    if not text.startswith(task):
        return 1
    text = text[len(task):]
    if text.startswith('failed to validate OCI runtime features: '):
        return 32
    if text.startswith('failed to start shim: '):
        detail = text.removeprefix('failed to start shim: ')
        if detail.startswith(('create new shim socket: ', 'try create new shim socket 2x: ')):
            return 47
        if detail.startswith('failed to adjust OOM score for shim: '):
            return 48
        return 41
    if not text.startswith('failed to create shim task: '):
        return 40
    text = text.removeprefix('failed to create shim task: ')
    if text.startswith('failed to mount rootfs component: '):
        return 12
    if not text.startswith('OCI runtime create failed: '):
        return 42
    # runc v1.5.2 create.go, libcontainer/{container,process,rootfs,standard_init,init}_linux.go.
    prefix = 'OCI runtime create failed: runc create failed: unable to start container process: '
    if not text.startswith(prefix):
        return 43
    text = text[len(prefix):]
    if text.startswith(('unable to apply cgroup configuration: ', 'error setting cgroup config for procHooks process: ')):
        return 44
    if text.startswith('error setting rlimits for ready process: '):
        return 46
    if not text.startswith('error during container init: '):
        return 43
    text = text.removeprefix('error during container init: ')
    if (text.startswith('error preparing rootfs: ') or re.match(r'error mounting "[^"]*" to rootfs at "[^"]+": ', text)
            or re.match(r'can\'t make "[^"]+" read-only: ', text)):
        return 12
    if text.startswith('unable to apply apparmor profile: '):
        return 35
    if text.startswith(('unable to init seccomp: ', 'unable to join session keyring: ', 'unable to setup user: ')):
        return 33
    return 45


def _start_diagnostic(r, peer):
    # Only the existing, time-bound, authenticated POST response. Accept
    # a strict subset of the JSON framing below: no chunks or trailers.
    lengths = r.headers.get_all('Content-Length', [])
    if not (type(r) is _StartResponse and r.single11 and not r.headers.defects
            and r.headers.get_all('Content-Type') == ['application/json']
            and not r.headers.get_all('Transfer-Encoding') and not r.chunked
            and len(lengths) == 1 and re.fullmatch('[1-9][0-9]{0,3}', lengths[0])
            and r.length == int(lengths[0]) <= 2048 and peer() is True):
        return (0, 0)
    data = r.read(2049)
    if not (len(data) == int(lengths[0]) and r.length == 0 and r.isclosed() and peer() is True):
        return (0, 0)
    obj = _decode(data)
    if type(obj) is not dict or set(obj) != {'message'} or type(obj['message']) is not str:
        return (0, 0)
    text = obj['message']
    if not text.strip() or '\0' in text or not text.encode('utf-8'):
        return (0, 0)
    stage = _stage(text)
    if stage == 1:
        return (1, 0)
    # Exact Linux errno descriptions, not arbitrary integer extraction.
    tail = text.removesuffix(': unknown').removesuffix(': exit status 1').rsplit(': ', 1)[-1]
    return (stage, {'operation not permitted': 1, 'no such file or directory': 2, 'input/output error': 5,
                    'cannot allocate memory': 12, 'permission denied': 13, 'no such device': 19,
                    'invalid argument': 22, 'no space left on device': 28, 'read-only file system': 30,
                    'file name too long': 36, 'operation not supported': 95, 'address already in use': 98,
                    'cannot assign requested address': 99, 'connection timed out': 110, 'connection refused': 111}.get(tail, 0))


def _remember_http(route, expected, r, peer):
    global _http_failure, _start_cause
    try:
        if _http_failure or type(route) is not int or not 1 <= route <= 10:
            return
        if type(expected) is not int or expected != {7: 201, 8: 204}.get(route, 200):
            return
        status = r.status if type(r.status) is int and 100 <= r.status <= 599 else 0
        version = r.version if type(r.version) is int and r.version in (10, 11) else 0
        flags = sum(1 << i for i, key in enumerate(('Content-Encoding', 'Trailer', 'Upgrade'))
                    if r.headers.get_all(key))
        if (status, version, flags) != (expected, 11, 0):
            _http_failure = (route, expected, status, version, flags)
            if peer is not None and _http_failure == (8, 204, 500, 11, 0):
                _start_cause = _start_diagnostic(r, peer)
    except Exception:
        pass  # The original failure and cleanup behavior always take precedence.


def _read(conn, expected, kind, *, route=0, start_peer=None):
    r = _StartResponse(conn) if start_peer is not None else http.client.HTTPResponse(conn)
    r.begin()
    lengths, enc = r.headers.get_all('Content-Length', []), r.headers.get_all('Transfer-Encoding', [])
    try:
        _must(r.status == expected and r.version == 11 and not r.headers.get_all('Content-Encoding')
              and not r.headers.get_all('Trailer') and not r.headers.get_all('Upgrade'), 'ENGINE_HTTP')
    except ValueError:
        _remember_http(route, expected, r, start_peer)
        # Release only the response buffer, also on an ineligible or
        # incomplete body. Never drain it or mask the original refusal.
        try:
            r.close()
        except Exception:
            pass
        raise
    if expected == 204:
        _must(not enc and lengths in ([], ['0']) and r.read(1) == b'', 'ENGINE_NO_CONTENT')
        return None
    if kind == 'stream':
        # The non-upgraded Engine exec-start response hijacks a new private
        # HTTP/1.1 connection, writes stdcopy frames and closes. No JSON,
        # Upgrade, CL or chunked fallback. _Clocked binds both reads to the
        # same monotonic deadline; a short read is NOT evidence of EOF.
        _must(r.headers.get_all('Content-Type') == ['application/vnd.docker.raw-stream']
              and not lengths and not enc and not r.chunked and r.length is None
              and r.will_close and not r.headers.get_all('Connection'), 'EXEC_FRAMING')
        data = r.read(8193)
        _must(0 < len(data) <= 8192 and r.read(1) == b'' and r.isclosed(), 'EXEC_INCOMPLETE')
        return data
    cap = 2 << 20
    content = 'application/json'
    _must(r.headers.get_all('Content-Type') == [content] and
          ((not lengths and enc == ['chunked'] and r.chunked) or
           (not enc and not r.chunked and len(lengths) == 1 and re.fullmatch('[1-9][0-9]{0,6}', lengths[0])
            and r.length == int(lengths[0]) <= cap)), 'ENGINE_FRAMING')
    data = r.read(cap + 1)
    _must(0 < len(data) <= cap and r.length in (0, None) and r.isclosed()
          and (not lengths or len(data) == int(lengths[0])), 'ENGINE_INCOMPLETE')
    if kind == 'events':
        lines = data.splitlines()
        _must(1 <= len(lines) <= 2 and all(lines), 'ENGINE_EVENTS')
        return [_decode(x) for x in lines]
    return _decode(data)


def _request(method, endpoint, data=None):
    _must(method in ('GET', 'POST', 'DELETE') and endpoint.startswith('/v1.48/')
          and not re.search(r'[\x00-\x20\x7f-\xff#]', endpoint), 'NOT_AN_ENGINE_VERB')
    # Keep observer create exactly aligned with the JS/Python intent
    # digest (canonical insertion order). All other request bodies are sorted.
    command = method == 'POST' and re.fullmatch(r'/v1\.48/containers/[a-f0-9]{64}/exec', endpoint)
    body = b'' if data is None else json.dumps(
        data, ensure_ascii=True, separators=(',', ':'), sort_keys=not command, allow_nan=False).encode('ascii')
    _must(len(body) <= 65536, 'ENGINE_BODY')
    media = 'Content-Type: application/json\r\n' if body else ''
    return (method + ' ' + endpoint + ' HTTP/1.1\r\nHost: api.moby.localhost\r\n' + media +
            'Connection: close\r\nContent-Length: ' + str(len(body)) + '\r\n\r\n').encode('ascii') + body


def _payload(net, project, role, nonce, service, network, volume, image):
    """Project only the strictly verified normalized Compose fixture. Never
    forward arbitrary HostConfig, bind, argv, labels, capabilities or devices."""
    key = net.canonical(project, 'network')
    tag = net.labels(project, role, nonce)
    _must(role in ('db', 'migrate', 'api_a', 'api_b') and service['restart'] == 'no'
          and network['project'] == volume['project'] == project
          and network['type'] == 'network' and net.full_id(network['id'])
          and volume['type'] == 'volume' and volume['name'] == net.canonical(project, 'volume'))
    env = service['environment']
    _must(type(env) is dict and env and all(re.fullmatch('[A-Za-z0-9_]{1,160}', k)
          and type(v) is str and 0 < len(v) <= 512 and all(' ' <= ch <= '~' for ch in v)
          for k, v in env.items()) and len({k.lower() for k in env}) == len(env), 'SERVICE_ENV')
    aliases = [net.canonical(project, role), role]
    host = dict(RestartPolicy=dict(Name='no', MaximumRetryCount=0),
                NetworkMode=key, Privileged=False, PublishAllPorts=False)
    cfg = dict(Image=image.iid, Env=[k + '=' + v for k, v in sorted(env.items())],
               Labels=tag, HostConfig=host, NetworkingConfig=dict(EndpointsConfig={key: dict(Aliases=aliases)}))
    if role == 'db':
        cmd = ['postgres', '-c', 'max_connections=100', '-c',
               'superuser_reserved_connections=3', '-c', 'reserved_connections=0']
        _must(service['image'] == 'postgres:17-alpine' == image.ref and service['command'] == cmd
              and set(env) == {'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'}
              and env['POSTGRES_DB'] == env['POSTGRES_USER'] == 'platform_tests'
              and re.fullmatch('[a-f0-9]{48}', env['POSTGRES_PASSWORD']), 'PG_FIXTURE')
        cfg.update(Image=image.ref, Cmd=cmd,
                   Healthcheck=dict(Test=['CMD-SHELL', 'pg_isready -U platform_tests -d platform_tests'],
                                    Interval=3_000_000_000, Timeout=3_000_000_000, StartPeriod=5_000_000_000, Retries=20))
        host['Mounts'] = [dict(Type='volume', Source=volume['name'], Target='/var/lib/postgresql/data',
                               ReadOnly=False, VolumeOptions=dict(NoCopy=False))]
        aliases.append('test-db')
    else:
        _must(re.fullmatch('sha256:[a-f0-9]{64}', image.iid) and 'entrypoint' not in service
              and re.fullmatch('Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;'
                               'Password=[a-f0-9]{48};Maximum Pool Size=12;Minimum Pool Size=0',
                               env['Database__ConnectionString'])
              and env['ASPNETCORE_ENVIRONMENT'] == 'IntegrationTests'
              and env['BoardSignalR__Scale1000Fixture'] == 'false', 'API_FIXTURE')
        if role == 'migrate':
            _must(service['command'] == ['--migrate'] and 'ports' not in service, 'MIGRATE')
            cfg['Cmd'] = ['--migrate']
        else:
            _must('command' not in service
                  and env['BoardSignalR__StaticRoomRouting__LocalOwner'] == role[-1], 'API_OWNER')
    if role != 'migrate':
        bind, target = {'api_a': (18081, 8080), 'api_b': (18082, 8080), 'db': (15439, 5432)}[role]
        _must(service['ports'] == [dict(host_ip='127.0.0.1', published=str(bind), target=target,
                                        protocol='tcp')], 'PORTS')
        port = str(target) + '/tcp'
        cfg['ExposedPorts'] = {port: {}}
        host['PortBindings'] = {port: [dict(HostIp='127.0.0.1', HostPort=str(bind))]}
    return cfg


def _before_start(net, c, r, image, cfg, volume):
    role, project = r['service'], r['project']
    host, state, actual = c['HostConfig'], c['State'], c['Config']
    _must(c['Id'] == r['id'] and c['Name'] == '/' + net.canonical(project, role)
          and c['Image'] == image.iid and actual['Image'] == cfg['Image']
          and actual['Labels'] == {**dict(image.labels), **cfg['Labels']}
          and c['RestartCount'] == 0 and state['Running'] is False
          and state['Status'] == 'created' and state['Pid'] == 0 and not state.get('Error')
          and not state.get('Dead') and not state.get('Paused') and not state.get('Restarting'),
          'PRESTART_IDENTITY')
    _must(actual['Entrypoint'] == (['docker-entrypoint.sh'] if role == 'db' else ['/app/runtime-entrypoint.sh'])
          and (actual.get('Cmd') or []) == cfg.get('Cmd', [])
          and actual.get('User', '') == ('' if role == 'db' else '1654')
          and actual.get('Healthcheck') == cfg.get('Healthcheck')
          and not actual.get('Tty') and not actual.get('OpenStdin'), 'PRESTART_PROCESS')
    # Container ENV may shadow a base key but can never inject extra variables.
    merged = dict(s.split('=', 1) for s in (*image.env, *cfg['Env']))
    _must(sorted(actual['Env']) == sorted(k + '=' + v for k, v in merged.items()), 'PRESTART_ENV')
    _must(host['NetworkMode'] == cfg['HostConfig']['NetworkMode'] and not host['Privileged']
          and host['RestartPolicy'] == cfg['HostConfig']['RestartPolicy']
          and (host.get('PortBindings') or {}) == cfg['HostConfig'].get('PortBindings', {})
          and not host.get('PublishAllPorts') and not host.get('AutoRemove')
          and not any(host.get(k) for k in ('Binds', 'VolumesFrom', 'Tmpfs', 'ExtraHosts', 'CapAdd',
                                           'Devices', 'DeviceRequests', 'PidMode', 'Links',
                                           'SecurityOpt', 'DeviceCgroupRules', 'GroupAdd', 'UTSMode',
                                           'Init', 'Sysctls', 'RuntimeArgs', 'ContainerIDFile'))
          and host.get('IpcMode') in ('private', '') and host.get('UsernsMode') in ('', None),
          'PRESTART_POLICY')
    mounts = c['Mounts']
    if role == 'db':
        m, = mounts
        spec, = host['Mounts']
        _must(volume['project'] == project and volume['type'] == 'volume'
              and m['Type'] == spec['Type'] == 'volume' and m['RW'] is True and not spec.get('ReadOnly')
              and m['Name'] == spec['Source'] == net.canonical(project, 'volume') == volume['name']
              and m['Source'] == volume['mountpoint']
              and m['Destination'] == spec['Target'] == '/var/lib/postgresql/data'
              and m['Driver'] == 'local' and set(spec) <= {'Type','Source','Target','ReadOnly','VolumeOptions'}
              and (spec.get('VolumeOptions') or {}) in ({}, {'NoCopy': False}), 'PRESTART_VOLUME')
    else:
        _must(mounts == [] and not host.get('Mounts'), 'PRESTART_MOUNTS')


def _stable_health(doc, receipt, first, since):
    # During initdb a temporary postgres may briefly accept pg_isready.
    # An old health hit is never sufficient. Wait for the first native
    # scheduled check begun since the final pinned postmaster took over.
    st = doc['State']
    _must(doc['Id'] == receipt['id'] and doc['RestartCount'] == 0
          and st['Status'] == 'running' and st['Running'] is True
          and type(st['Pid']) is int and st['Pid'] > 0 and st['Pid'] == first['Pid']
          and st['StartedAt'] == first['StartedAt'] and not st['Restarting']
          and not st['Paused'] and not st['Dead'] and not st['Error'] and not st['OOMKilled'],
          'PG_CHANGED_DURING_START')
    health = st['Health']
    _must(health['Status'] in ('starting','healthy'), 'PG_HEALTH_FAILED')
    if health['Status'] == 'starting':
        return False
    last = health['Log'][-1]
    _must(health['FailingStreak'] == 0 and type(last['ExitCode']) is int and last['ExitCode'] == 0,
          'PG_HEALTH_FAILED')
    def stamp(raw):
        _must(type(raw) is str and re.fullmatch(
            r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}(?:\.[0-9]{1,9})?(?:Z|[+-][0-9]{2}:[0-9]{2})', raw),
            'PG_HEALTH_STAMP')
        return datetime.fromisoformat(raw.replace('Z','+00:00')).timestamp()
    start, end = stamp(last['Start']), stamp(last['End'])
    _must(stamp(st['StartedAt']) <= start <= end <= time.time()+.01, 'PG_HEALTH_STAMP')
    return start >= since


def teacher_environment(project, services, seed):
    """The isolated admin's environment overlay, never CLI arguments or logs."""
    _must(re.fullmatch('tas-scale07-[a-f0-9]{24}', project) and seed['project'] == project
          and seed['workspace']['slug'] == project, 'ADMIN_PROJECT')
    teacher = seed['teacherBootstrap']
    pg = services['db']['environment']['POSTGRES_PASSWORD']
    secret = teacher['password']
    _must(teacher == dict(workspace=project, email=project+'@example.invalid', password=secret)
          and all(re.fullmatch('[a-f0-9]{48}', s) for s in (pg, secret)) and pg != secret, 'ADMIN_IDENTITY')
    base = services['migrate']['environment']
    core = ('Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='
            + pg + ';Maximum Pool Size=12;Minimum Pool Size=0')
    _must(base['Database__ConnectionString'] == core and base['ASPNETCORE_ENVIRONMENT'] == 'IntegrationTests'
          and base['DOTNET_EnableDiagnostics'] == '0' and base['BoardSignalR__Scale1000Fixture'] == 'false'
          and base['BoardSignalR__AdmissionTest'] == 'true' and base['BoardPrototype__Enabled'] == 'true'
          and not any(k.lower().startswith(('teacherbootstrap', 'boardsignalr__staticroomrouting'))
                      for k in base), 'ADMIN_ENV')
    common = set('''Database__ConnectionString Jwt__Issuer Jwt__Audience Jwt__LifetimeMinutes
        ASPNETCORE_ENVIRONMENT ASPNETCORE_URLS DOTNET_EnableDiagnostics BoardPrototype__Enabled
        BoardPrototype__PermitLifetimeSeconds BoardSignalR__Enabled BoardSignalR__AdmissionTest
        BoardSignalR__PreviewDiagnostics BoardSignalR__Scale1000Fixture StudentSessions__RateLimitPermitLimit
        StudentSessions__RateLimitWindowSeconds Cors__AllowedOrigins__0 Cors__AllowedOrigins__1
        Jwt__SigningKey StudentCodes__Pepper BoardPrototype__SigningKey BoardPrototype__SceneRootKey'''.split())
    _must(set(base) == common, 'EXTRA_ADMIN_VARIABLE')
    return {**base, 'Database__ConnectionString': core.replace('test-db;Port=5432', '127.0.0.1;Port=15439'),
            'TeacherBootstrap__Workspace': project, 'TeacherBootstrap__Email': teacher['email'],
            'TeacherBootstrap__Password': secret}


def compose_input(project, raw, source, unix_socket):
    """Fixed config-only argv for the supervisor; the source and socket are
    retained private paths. Do not execute via shell or forward raw CLI errors.
    Validate executable /usr/libexec/... docker-compose 2.38.2 SHA-256 per
    private-network.py, forbid inherited env and bind only this socket."""
    _must(raw['name'] == project and re.fullmatch('tas-scale07-[a-f0-9]{24}', project)
          and set(raw) == {'name', 'services', 'networks', 'volumes'}
          and set(raw['services']) == {'db', 'migrate', 'api_a', 'api_b'}
          and raw['networks'] == {'default': {}} and raw['volumes'] == {'postgres-data': {}})
    for name, service in raw['services'].items():
        fields = {'profiles', 'restart', 'environment'} | ({
            'db': {'image', 'ports', 'volumes', 'networks', 'healthcheck', 'command'},
            'migrate': {'build', 'command'}, 'api_a': {'build', 'ports'}, 'api_b': {'build', 'ports'}}[name])
        _must(set(service) == fields and service['profiles'] == ['scale07-offline']
              and service['restart'] == 'no' and type(service['environment']) is dict)
        if name != 'db':
            _must(service['build'] == {'context': './platform', 'target': 'runtime'})
        else:
            _must(service['image'] == 'postgres:17-alpine'
                  and service['volumes'] == ['postgres-data:/var/lib/postgresql/data']
                  and service['networks'] == {'default': {'aliases': ['test-db']}})
    data = json.dumps(raw, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode('ascii')
    _must(len(data) <= 65536 and b'$' not in data and source.is_absolute() and unix_socket.is_absolute()
          and unix_socket.name == 'engine.sock' and re.fullmatch('scale07-[a-z0-9_]{8}', unix_socket.parent.name),
          'COMPOSE_SCOPE')
    return dict(binary='/usr/libexec/docker/cli-plugins/docker-compose',
                sha256='486b3ffc0f806ca2efbc430cef89955386011662f0c76bad17c103d059cfa9cf',
                args=('--project-name', project, '--project-directory', str(source), '--env-file', '/dev/null',
                      '--file', '-', '--profile', 'scale07-offline', 'config', '--format', 'json'),
                environment=dict(DOCKER_HOST='unix://' + str(unix_socket), LANG='C', PATH='/usr/bin:/bin'),
                stdin=data, maximum_bytes=1 << 20, timeout_seconds=15)


def _release_order(names, issued, owned, released, attempted, seen):
    """Only a confirmed prefix. A missing response cannot be adopted even if
    fresh inventories happen to show the expected participant by name."""
    _must(names == ('db', 'migrate', 'api_a', 'api_b') and seen == owned, 'CLEANUP_SCOPE')
    expected = tuple(k for k in issued if k in names)
    _must(expected == names[:len(expected)] and list(issued) == ['volume', 'network', *expected]
          and released == ({'migrate'} if 'migrate' in expected else set())
          and owned == {k: v for k, v in issued.items() if k not in released},
          'UNKNOWN_ROLE')
    actions = {'create': set(issued), 'start': set(expected), 'stop': set(), 'release': released}
    for action, roles in actions.items():
        _must({slot for verb, slot in attempted if verb == action} == roles, 'UNRECONCILED_INTENT')
    return tuple(k for k in reversed(expected) if k != 'migrate')


def bind(stage, supervisor, monitor, engine, app, pg, fixture, observers):
    """Single consumer of the closed app loader's scope, not a second issuer."""
    stage._require_vfs_supervisor(supervisor)
    net = stage.net
    _must(type(engine) is net.LiveEngine and engine._closed and engine._attempted
          and engine._event_path and not engine._busy and not engine._active
          and engine._scope == fixture['name'] and engine._daemon and len(engine._builtin) == 2,
          'PAIR_HANDOFF')
    names = ('db', 'migrate', 'api_a', 'api_b')
    _must(set(fixture['services']) == set(names) and not monitor.journal._ledger, 'PAIR_SCOPE')
    services = deepcopy(fixture['services'])
    owned, attempted, released, issued = {}, set(), set(), {}
    project, root, daemon, builtin = engine._scope, engine._root, engine._daemon, frozenset(engine._builtin)
    images = dict(db=pg.iid, runtime=app.iid)
    journal = monitor.journal
    failed = busy = seeded = False
    pending = None
    recovery = None
    retired = settled = False

    def custody():
        # A local, read-only authority check. Never a permit for Engine I/O.
        stage._require_vfs_supervisor(supervisor)
        _must(monitor.assert_bound() is True and time.monotonic() < monitor.live_until
              and net.identity(root) == engine._identity and monitor.socket_path == root/'engine.sock'
              and net.identity(monitor.socket_path) == engine._socket_id, 'PRIVATE_SCOPE_CHANGED')
        journal.check()

    def guard(rescue=False):
        # A broken transport remains poisoned for this lease, even after
        # the observer has retired. Only the original stream rescue is valid.
        _must(not failed or rescue, 'ENGINE_FAILED')
        custody()

    def wire(packet, status=200, kind='json', *, sealed=None, limit=5, absolute=float('inf'), rescue=False, route=0, db_start=False):
        nonlocal failed, busy
        _must(not busy and (not failed or rescue) and type(packet) is bytes and len(packet) < 70_000, 'PAIR_BUSY')
        busy = True
        try:
            guard(rescue)
            until = min(time.monotonic() + limit, monitor.live_until, absolute)
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                def remaining():
                    left = until - time.monotonic()
                    _must(left > 0, 'ENGINE_DEADLINE')
                    conn.settimeout(left)
                remaining()
                conn.connect(str(monitor.socket_path))
                peer = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
                _must(monitor.verify_peer(*peer) is True, 'ENGINE_PEER')
                guard(rescue)
                start = time.time_ns()
                remaining()
                conn.sendall(packet)
                if sealed is not None:
                    fd, stamp = sealed
                    for chunk in stage._chunks(fd, stamp, pg.archive):
                        remaining()
                        conn.sendall(chunk)
                remaining()
                def start_peer():
                    # Same SO_PEERCRED binding and absolute deadline; no new query.
                    remaining()
                    verified = monitor.verify_peer(*peer)
                    remaining()
                    return verified
                result = _read(_Clocked(conn, remaining), status, kind, route=route,
                               start_peer=start_peer if db_start is True and route == 8 else None)
                end = time.time_ns()
                _must(monitor.verify_peer(*peer) is True, 'ENGINE_PEER')
                guard(rescue)
                remaining()
            return result, start, end
        except BaseException:
            failed = True
            raise
        finally:
            busy = False

    def get(path, route=0):
        return wire(_request('GET', path), route=route)[0]

    def intent(action, slot, token, packet):
        _must((action, slot) not in attempted, 'OPERATION_REPLAY')
        attempted.add((action, slot))
        guard()
        journal.record('INTENT', operation=action, slot=slot, project=project, daemon=daemon,
                       token=token, packetSHA256=hashlib.sha256(packet).hexdigest())
        journal.check()

    def events(start):
        return wire(_request('GET', net.event_endpoint(start, time.time_ns())), kind='events')[0]

    def claim(slot, key, response):
        _must(slot not in issued and slot not in owned and key not in {r['token'] for r in issued.values()})
        issued[slot] = deepcopy(response)
        owned[slot] = deepcopy(response)

    def pg_once(image, fd, stamp):
        _must(image is pg and not attempted and not owned and stage._fd_pin(fd) == stamp, 'PG_ORDER')
        for _ in stage._chunks(fd, stamp, pg.archive):
            pass
        key = os.urandom(32).hex()
        packet = stage._header(stamp[2])
        intent('load', 'postgres', key, packet)
        journal.record('PG_INPUT', token=key, size=stamp[2], **pg.receipt())
        reply, start, end = wire(packet, sealed=(fd, stamp), limit=60)
        _must(reply == {'stream': 'Loaded image: postgres:17-alpine\n'}, 'PG_LOAD_REJECTED')
        journal.record('PG_RESPONSE', token=key, start=start, end=end, **pg.receipt())
        rows = events(start)
        # Disallow additional unrelated events. Moby may also register the
        # exact intended local tag before reporting the load.
        if len(rows) == 2:
            tag = rows[0]
            _must(tag['Type'] == 'image' and tag['Action'] == tag['status'] == 'tag'
                  and tag['id'] == tag['Actor']['ID'] == pg.iid and tag['scope'] == 'local'
                  and tag['Actor']['Attributes'] == {'name': pg.ref}
                  and start <= tag['timeNano'] <= end and tag['time'] == tag['timeNano'] // 10**9, 'PG_EVENT')
        stage._event(rows[-1], pg, start, end)
        journal.record('PG_CONFIRMED', token=key)
        journal.check()
        return SimpleNamespace(response=reply, receipt=pg.receipt(), load_event=rows[-1], start=start, end=end)

    def create_once(slot, key, packet):
        _must(('load', 'postgres') in attempted and slot in ('volume', 'network'))
        _must(list(owned) == ([] if slot == 'volume' else ['volume']))
        expected = net.empty_volume_create if slot == 'volume' else net.network_packet
        _must(packet == expected(project, net.full_id(key)), 'RESOURCE_PACKET')
        intent('create', slot, key, packet)
        response, start, end = wire(packet, 201)
        if slot == 'volume':
            r = net.created_receipt(root, project, key, response, start, end)
            journal.record('CREATION_RESPONSE', slot=slot, receipt=r)
        else:
            r = net.network_receipt(project, key, response, builtin)
            journal.record('CREATION_RESPONSE', slot=slot, receipt=r, start=start, end=end)
        journal.check()
        event, = events(start)
        if slot == 'volume':
            net.verify_event(event, r['name'], start, end)
        else:
            net.network_event(event, r, start, end)
        claim(slot, key, r)
        record = dict(event='CREATION_RESPONSE', slot=slot, receipt=deepcopy(r))
        if slot == 'network':
            record.update(start=start, end=end)
        records[slot] = record
        return SimpleNamespace(response=response, issued=r, event=event, start=start, end=end)

    def list_owned(kind, mode):
        _must(kind in net.TYPES and mode in (*net.MODES, 'unfiltered'))
        return get(net.LIST[kind] if mode == 'unfiltered' else net.query(project, kind, mode),
                   {'container': 1, 'volume': 2, 'network': 5}[kind])

    def network():
        return get('/v1.48/networks/' + owned['network']['id'], 4)

    def volume():
        return get('/v1.48/volumes/' + owned['volume']['name'], 3)

    def inspect(role):
        _must(role in names and role in owned)
        receipt = owned[role]
        c = get('/v1.48/containers/' + receipt['id'] + '/json', 6)
        _must(c['Id'] == receipt['id'] and c['Name'] == '/' + net.canonical(project, role)
              and c['Image'] == (pg if role == 'db' else app).iid
              and all(c['Config']['Labels'][k] == v for k, v in net.labels(project, role, receipt['token']).items()),
              'CONTAINER_REPLACED')
        return c

    def census():
        for kind in ('container', 'volume'):
            for mode in (*net.MODES, 'unfiltered'):
                net.exact_set(project, kind, net.rows(kind, list_owned(kind, mode)), owned)
        net.exact_set(project, 'volume', [volume()], owned)
        n = network()
        label = net.labels(project, 'network', owned['network']['token'])
        _must(n['Id'] == owned['network']['id'] and n['Labels'] == label)
        for mode in (*net.MODES, 'unfiltered'):
            docs = net.rows('network', list_owned('network', mode))
            if mode == 'unfiltered':
                ids = [(d['Name'], d['Driver'], d['Id']) for d in docs if d['Name'] in ('host', 'none')]
                _must(len(ids) == 2 and set(ids) == builtin)
                docs = [d for d in docs if d['Name'] not in ('host', 'none')]
            row, = docs
            _must(row['Id'] == n['Id'] and row['Name'] == n['Name'] == project + '_default'
                  and row['Labels'] == label and row['Driver'] == 'bridge')
        return n, {r: inspect(r) for r in names if r in owned}

    records = {}

    def observer_request(method, path, body=None, status=200, raw=False, *, until):
        # Only the hash-pinned observer codec receives this private closure;
        # never forward a worker path or body without its own reconstruction.
        _must(method in ('GET', 'POST') and status in (200, 201) and 'db' in owned
              and 'migrate' not in owned and 0 < until - time.monotonic() <= 15.0)
        if method == 'POST':
            _must((path == '/v1.48/containers/' + owned['db']['id'] + '/exec'
                   and status == 201 and not raw)
                  or (re.fullmatch('/v1.48/exec/[a-f0-9]{64}/start', path) and raw
                      and body == {'Detach': False, 'Tty': False}), 'OBSERVER_POST')
        nonlocal recovery
        # A failed exec stream permits one bounded read-only observation of
        # that already-issued exec ID. No restart, later operational commands,
        # or conversion of that reconciliation into a successful scope.
        rescue = failed and recovery is not None and method == 'GET' and path == recovery and body is None
        recovery = None
        try:
            return wire(_request(method, path, body), status, 'stream' if raw else 'json',
                        absolute=until, rescue=rescue)[0]
        except BaseException:
            if raw and method == 'POST':
                recovery = path.removesuffix('/start') + '/json'
            raise

    observer = observers.Observers(project, owned, images, observer_request, journal)

    def close_observer():
        nonlocal retired, settled
        _must(not retired, 'OBSERVER_REPLAY')
        retired = True
        _must(not busy and pending is None and recovery is None, 'OBSERVER_NOT_IDLE')
        # Failed Engine I/O does not itself imply an in-flight psql process.
        # Retire once by validating the complete local ledger, never by
        # sending a second request or granting any new transport authority.
        custody()
        _must(observer.close() is True, 'OBSERVER_UNSETTLED')
        custody()
        settled = True
        return True

    def start(role, iid):
        _must(not retired, 'OBSERVER_RETIRED')
        expected = {'db': [], 'migrate': ['db'], 'api_a': ['db'], 'api_b': ['db', 'api_a']}
        _must(role in names and tuple(k for k in issued if k in names) == names[:names.index(role)]
              and list(owned) == ['volume', 'network', *expected[role]]
              and (role not in ('api_a', 'api_b') or ('migrate' in released and seeded)), 'START_ORDER')
        image = pg if role == 'db' else app
        _must(iid == image.iid and monitor.before_create(role, deepcopy(owned)) is True, 'ROLE_NOT_AUTHORIZED')
        census()
        key = os.urandom(32).hex()
        data = _payload(net, project, role, key, services[role], owned['network'], owned['volume'], image)
        packet = _request('POST', '/v1.48/containers/create?name=' + net.canonical(project, role), data)
        intent('create', role, key, packet)
        res, _, _ = wire(packet, 201, limit=30, route=7)
        _must(type(res) is dict and set(res) == {'Id', 'Warnings'} and res['Warnings'] in (None, []),
              'NOT_A_CREATION_RECEIPT')
        cid = net.full_id(res['Id'])
        _must(cid not in {r.get('id') for r in issued.values()}, 'DUPLICATE_ID')
        r = dict(project=project, type='container', service=role, id=cid, token=key)
        journal.record('CREATION_RESPONSE', slot=role, receipt=r)
        journal.check()
        claim(role, key, r)
        _, views = census()
        _before_start(net, views[role], r, image, data, owned['volume'])
        begin = _request('POST', '/v1.48/containers/' + cid + '/start')
        intent('start', role, key, begin)
        _before_start(net, inspect(role), r, image, data, owned['volume'])
        _must(monitor.before_start(role, deepcopy(r)) is True, 'START_NOT_AUTHORIZED')
        wire(begin, 204, limit=30, route=8, db_start=role == 'db')
        journal.record('START_RESPONSE', slot=role, id=cid)
        journal.check()
        # The monitor holds a bounded phase across EVERY nested migration,
        # ordinary web process, health check, and failure, not just snapshots.
        _must(monitor.wait_role(role, deepcopy(r)) is True, 'LIVE_PROCESS_UNPROVEN')
        since = time.time()
        _, views = census()
        state = views[role]['State']
        if role == 'db':
            stop = min(time.monotonic()+12.,monitor.live_until)
            sample = views[role]
            while not _stable_health(sample, r, state, since):
                _must(time.monotonic()+.2 < stop, 'PG_HEALTH_DEADLINE')
                time.sleep(.2)
                sample = inspect('db')
            _must(time.monotonic() < stop, 'PG_HEALTH_DEADLINE')
        if role != 'migrate':
            _must(state['Status'] == 'running' and state['Running'] is True
                  and type(state['Pid']) is int and state['Pid'] > 0
                  and not state['Dead'] and not state['Restarting'] and not state['Paused']
                  and not state['OOMKilled'] and not state['Error'] and views[role]['RestartCount'] == 0,
                  'ROLE_NOT_READY')
            started = dict(slot=role, id=cid, pid=state['Pid'], startedAt=state['StartedAt'])
            journal.record('STARTED', **started)
            journal.check()
            if role == 'db':
                records.update(db=dict(event='CREATION_RESPONSE', slot=role, receipt=r),
                               started=dict(event='STARTED', **started))
                observer.retain(deepcopy(records))
        return deepcopy(r)

    def begin_release(seen):
        nonlocal pending
        if failed:
            # Even a failed GET leaves the final inventories unverified.
            # Do not adopt a create, rerun a start, or issue any cleanup I/O.
            # These distinct sites mark only the last *proven* boundary.
            custody()
            _must(retired and settled and pending is None and not busy and not recovery,
                  'OBSERVER_UNSETTLED')
            if ('create', 'db') not in attempted:
                raise ValueError('ENGINE_FAILED_BEFORE_DB_CREATE')
            if 'db' not in issued:
                raise ValueError('ENGINE_FAILED_WITHOUT_DB_RECEIPT')
            if ('start', 'db') not in attempted:
                raise ValueError('ENGINE_FAILED_BEFORE_DB_START')
            if 'started' not in records:
                raise ValueError('ENGINE_FAILED_WITHOUT_DB_PROCESS_PROOF')
            raise ValueError('ENGINE_FAILED_AFTER_DB_PROCESS_PROOF')
        guard()
        _must(retired and settled and pending is None and not busy and not recovery and
              ((('admin', 'teacher') in attempted) is seeded), 'CLEANUP_REPLAY')
        pending = _release_order(names, issued, owned, released, attempted, seen)
        census()
        guard()
        return pending, len(issued) - 2

    def release(receipt):
        nonlocal pending
        role = receipt['service']
        _must(receipt == issued[role] == owned[role] and role not in released and
              ((role == 'migrate' and pending is None and not released and
                list(owned) == ['volume', 'network', 'db', 'migrate']) or
               (pending and pending[0] == role)), 'RELEASE_ORDER')
        _, views = census()
        cid = receipt['id']
        path = '/v1.48/containers/' + cid
        if role != 'migrate':
            _must(views[role]['State']['Running'] is True, 'UNEXPECTED_STOP')
            packet = _request('POST', path + '/stop?t=15')
            intent('stop', role, receipt['token'], packet)
            _must(monitor.before_stop(role, deepcopy(receipt)) is True, 'STOP_UNPROVEN')
            wire(packet, 204, limit=20)
            journal.record('STOP_RESPONSE', slot=role, id=cid)
        c = inspect(role)
        st = c['State']
        _must(st['Status'] == 'exited' and st['Running'] is False and st['Pid'] == 0
              and not st['Dead'] and not st['Restarting'] and not st['Paused']
              and not st['OOMKilled'] and not st['Error'] and st['ExitCode'] == 0
              and c['RestartCount'] == 0 and monitor.stopped(role, deepcopy(receipt)) is True,
              'STOP_EXIT_UNPROVEN')
        # Never a by-name DELETE, forced removal, anonymous volume removal or prune.
        packet = _request('DELETE', path + '?force=0&v=0&link=0')
        intent('release', role, receipt['token'], packet)
        _must(inspect(role)['State'] == st and monitor.before_release(role, deepcopy(receipt)) is True,
              'EXIT_CHANGED')
        wire(packet, 204, limit=10)
        journal.record('RELEASE_RESPONSE', slot=role, id=cid)
        journal.check()
        del owned[role]
        released.add(role)
        census()
        _must(monitor.released(role, deepcopy(receipt)) is True, 'RELEASE_UNPROVEN')
        if role != 'migrate':
            pending = pending[1:]
        return True

    def migrate(iid):
        r = start('migrate', iid)
        state = inspect('migrate')['State']
        _must(type(state['ExitCode']) is int and state['ExitCode'] == 0 and state['Running'] is False
              and state['Status'] == 'exited' and state['OOMKilled'] is False, 'MIGRATION_EXIT')
        release(r)
        return SimpleNamespace(receipt=r, image=iid, database_id=owned['db']['id'],
                               terminated=True, removed=True, oom=state['OOMKilled'], exit_code=state['ExitCode'])

    def assert_bound(phase, seen):
        guard()
        _must(seen == owned and monitor.hold_phase(phase, deepcopy(owned)) is True, 'PHASE_DRIFT')
        return True

    def dispose(held):
        _must(pending == () and list(owned) == ['volume', 'network']
              and released == set(issued).intersection(names), 'REMAINS')
        guard()
        return monitor.dispose_owned_state(held, deepcopy(owned))

    def dispatch(op, method, args):
        nonlocal seeded
        _must(not retired, "OBSERVER_RETIRED")
        guard()
        if op == 'bootstrap' and method == 'bootstrapTeacher':
            _must(list(owned) == ['volume', 'network', 'db'] and released == {'migrate'}
                  and ('admin', 'teacher') not in attempted, 'ADMIN_ORDER')
            attempted.add(('admin', 'teacher'))
            seed, = args
            env = teacher_environment(project, services, seed)
            journal.record('ADMIN_INTENT', slot='teacher', project=project, image=app.iid)
            journal.check()
            outcome = monitor.bootstrap_teacher(env)
            _must(outcome == dict(exitCode=0, stopped=True, bootstrapOnly=True)
                  and type(outcome['exitCode']) is int and outcome['stopped'] is True
                  and outcome['bootstrapOnly'] is True, 'ADMIN_NOT_CLOSED')
            guard()
            journal.record('ADMIN_EXIT', slot='teacher', project=project, image=app.iid)
            journal.check()
            seeded = True
            return dict(outcome)
        try:
            return observer.dispatch(op, method, args)
        except Exception:
            # The RPC aborts on an exception. Use the already scheduled
            # independent exit check here, never a second start, before the
            # worker loses its channel. The failed phase remains unusable.
            if failed and recovery and op == 'dbOnly' and method == 'guardedExchange':
                observer.dispatch(op, method, [dict(method='GET', path=recovery, body=None, timeoutMs=500)])
                journal.record('STREAM_LOST_EXIT_INSPECTED', slot='observer')
                journal.check()
            raise

    # No generic endpoint, packet builder or mutation function exported.
    return SimpleNamespace(
        project=project, daemon=daemon, builtin=builtin, root=root, import_pg_once=pg_once,
        images=lambda: get('/v1.48/images/json?all=1', 9),
        inspect_pg=lambda: get('/v1.48/images/' + pg.iid + '/json', 10),
        inspect_app=lambda: get('/v1.48/images/' + app.iid + '/json', 10),
        list_owned=list_owned, create_volume_once=lambda k, p: create_once('volume', k, p),
        create_network_once=lambda k, p: create_once('network', k, p), inspect_network=network, inspect_volume=volume,
        current_inventory=census, observe_inside=monitor.observe_inside, editor_listener_bound=monitor.editor_listener_bound,
        start_role_once=start, migrate_once=migrate, require_sole_web=lambda role: monitor.web_only(role, deepcopy(owned[role])),
        assert_bound=assert_bound, begin_release=begin_release, stop_and_release_exact=release, stop_disposable_scope=dispose,
        dispatch_worker=dispatch, close_observer=close_observer)
