"""Only official anonymous, read-only Docker Hub pulls by pinned digest."""
import contextlib, gzip, hashlib, io, json, os, re, sys, tarfile, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from typing import NamedTuple

INDEX = 'sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67'
MANIFEST = 'sha256:a47ffc115cc828d446c940effea9911ff81d845434449b821e260fbeab6bbf11'
IID = 'sha256:7ca836c067afa3803fd1bdfe759372265d0b1918a1cae475a16f4490034b3408'
REF = 'postgres:17-alpine'  # local Compose reference only; never network authority
REG = 'https://registry-1.docker.io/v2/library/postgres/'
AUTH = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/postgres:pull'
CDN = 'production.cloudfront.docker.com'
OCI = 'application/vnd.oci.image.'
_ACCEPT = OCI + 'index.v1+json, ' + OCI + 'manifest.v1+json'


def _need(cond, code):
    if not cond:
        raise ValueError(code)


def _sha(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _pull():
    client = urllib.request.build_opener(_NoRedirect)

    def transfer(url, n, bearer=None):
        req = urllib.request.Request(url, headers={'Accept': _ACCEPT if url.startswith(REG + 'manifests/') else '*/*'})
        if bearer is not None:
            _need(url.startswith(REG), 'PG_ORIGIN')
            req.add_unredirected_header('Authorization', 'Bearer ' + bearer)
        try:
            response = client.open(req, timeout=90)
        except urllib.error.HTTPError as ex:
            with ex:
                redirect = ex.headers.get('Location', '')
                parsed = urllib.parse.urlsplit(redirect)
                _need(ex.code == 307 and url.startswith(REG + 'blobs/') and parsed.scheme == 'https'
                      and parsed.netloc == CDN and not parsed.fragment and len(redirect) < 8192,
                      'PG_REDIRECT')
            # Only one redirect for pinned blobs. Never forward a bearer to the CDN.
            return transfer(redirect, n)
        with response:
            _need(response.status == 200 and response.geturl() == url, 'PG_STATUS')
            data = response.read(n + 1)
            _need(0 < len(data) <= n, 'PG_SIZE')
            return data

    # Anonymous, ephemeral, repository-specific pull only. No account or saved auth material.
    tok = json.loads(transfer(AUTH, 32768))['token']
    _need(type(tok) is str and re.fullmatch(r'[A-Za-z0-9._-]{64,8192}', tok), 'PG_TOKEN')

    def get(group, digest, size):
        _need(group in ('manifests', 'blobs') and re.fullmatch('sha256:[a-f0-9]{64}', digest)
              and 0 < size <= 120 << 20, 'PG_INPUT')
        return transfer(REG + group + '/' + digest, size, tok)
    return get


def _inputs(get):
    def exact(group, key, size):
        raw = get(group, key, size)
        _need(len(raw) == size and _sha(raw) == key, 'PG_DIGEST')
        return raw
    index = json.loads(exact('manifests', INDEX, 10301))
    _need(index['schemaVersion'] == 2 and index['mediaType'] == OCI + 'index.v1+json', 'PG_INDEX')
    candidate, = (r for r in index['manifests'] if r['platform'] == {'os': 'linux', 'architecture': 'amd64'})
    _need(candidate['digest'] == MANIFEST and candidate['size'] == 2679
          and candidate['mediaType'] == OCI + 'manifest.v1+json', 'PG_INDEX_TARGET')
    man = json.loads(exact('manifests', MANIFEST, 2679))
    _need(man['schemaVersion'] == 2 and man['mediaType'] == OCI + 'manifest.v1+json'
          and man['config'] == {'size': 8520, 'mediaType': OCI + 'config.v1+json', 'digest': IID}
          and len(man['layers']) == 9, 'PG_MANIFEST')
    cfg = exact('blobs', IID, 8520)
    return cfg, man['layers']

# SHA256 of the entire independently reproduced canonical classic Docker archive.
ARCHIVE = 'sha256:a2726cf94f286573d78389b06c9e17a3ede3aa4d28db13cc861a1f207b975441'
# Digest of the equivalent uncompressed schema2 descriptor, NOT the publisher OCI manifest.
TRANSFER = 'sha256:8dd312a845571511efb2683ca1a06f5f4237e7363e854d71e314192e7e98ef95'
SIZE = 312627200
SIZES = (8745472, 12288, 1992192, 1536, 301764608, 66560, 3072, 20992, 3072)
_attempted = False


class _PgIdentity(NamedTuple):
    iid: str
    archive: str
    transfer: str
    manifest: str
    ref: str
    layers: tuple
    env: tuple
    labels: tuple
    index: str

    def receipt(self):
        return dict(imageIID=self.iid, archiveSHA256=self.archive, transferManifestDigest=self.transfer,
                    publisherManifestDigest=self.manifest, publisherIndexDigest=self.index,
                    ref=self.ref, diffIDs=list(self.layers))


def _identity(cfg):
    _need(_sha(cfg) == IID, 'PG_CONFIG')
    obj = json.loads(cfg)
    c = obj['config']
    ids = tuple(obj['rootfs']['diff_ids'])
    _need(obj['os'] == 'linux' and obj['architecture'] == 'amd64' and not obj.get('variant')
          and obj['rootfs']['type'] == 'layers' and len(ids) == len(set(ids)) == 9
          and all(re.fullmatch('sha256:[a-f0-9]{64}', d) for d in ids), 'PG_PLATFORM')
    _need(c['Entrypoint'] == ['docker-entrypoint.sh'] and c['Cmd'] == ['postgres']
          and c['ExposedPorts'] == {'5432/tcp': {}} and c['Volumes'] == {'/var/lib/postgresql/data': {}}
          and c['WorkingDir'] == '/' and c['StopSignal'] == 'SIGINT' and not c.get('Labels')
          and len(c['Env']) == 8 and 'PG_VERSION=17.12' in c['Env'] and 'PG_MAJOR=17' in c['Env']
          and 'PGDATA=/var/lib/postgresql/data' in c['Env'], 'PG_CONTRACT')
    return _PgIdentity(IID, ARCHIVE, TRANSFER, MANIFEST, REF, ids, tuple(c['Env']), (), INDEX)


def _members(cfg, image):
    # The single tag is only for local Config.Image compatibility. The caller must
    # require the exact tag set AND container.Image == IID on its empty private engine.
    names = [d[7:] + '.tar' for d in image.layers]
    config = IID[7:] + '.json'
    manifest = json.dumps([dict(Config=config, RepoTags=[REF], Layers=names)],
                          sort_keys=True, separators=(',', ':')).encode('ascii')
    return [('manifest.json', manifest), ('repositories', b'{}'), (config, cfg)], names


def _assemble(get, cfg, descriptors, image):
    meta, names = _members(cfg, image)
    _need(len(descriptors) == len(names) == len(SIZES) == 9, 'PG_COUNT')
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:', format=tarfile.USTAR_FORMAT) as t:
        def add(name, n, reader):
            m = tarfile.TarInfo(name)
            m.mode, m.size = 0o644, n
            t.addfile(m, reader)
        for name, b in meta:
            add(name, len(b), io.BytesIO(b))
        for desc, name, size in zip(descriptors, names, SIZES):
            _need(desc['mediaType'] == OCI + 'layer.v1.tar+gzip' and 0 < desc['size'] <= 120 << 20,
                  'PG_COMPRESSION')
            # Only these raw OCI descriptors under MANIFEST are authoritative.
            gz = get('blobs', desc['digest'], desc['size'])
            _need(len(gz) == desc['size'] and _sha(gz) == desc['digest'], 'PG_COMPRESSED_DIGEST')
            with gzip.GzipFile(fileobj=io.BytesIO(gz), mode='rb') as src:
                # Read exactly the reviewed count, with CRC, EOF and no trailing output.
                add(name, size, src)
                _need(src.read(1) == b'', 'PG_EXPANSION')
            del gz
    return buf.getvalue()


def _verify(data, cfg, image, verifier):
    _need(type(data) is bytes and len(data) == SIZE and _sha(data) == ARCHIVE, 'PG_ARCHIVE')
    meta, names = _members(cfg, image)
    _need(image == _identity(cfg), 'PG_IDENTITY')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as t:
        items = t.getmembers()
        _need([m.name for m in items] == [n for n, _ in meta] + names
              and all(m.type == tarfile.REGTYPE and m.uid == m.gid == m.mtime == 0
                      and m.mode == 0o644 and not m.pax_headers and not m.linkname for m in items),
              'PG_LAYOUT')
        for m, (_, b) in zip(items[:3], meta):
            with t.extractfile(m) as src:
                _need(m.size == len(b) and src.read() == b, 'PG_METADATA')
        for m, size, diff in zip(items[3:], SIZES, image.layers):
            h = hashlib.sha256()
            count = 0
            with t.extractfile(m) as src:
                while part := src.read(1 << 20):
                    h.update(part)
                    count += len(part)
            _need(m.size == count == size and 'sha256:' + h.hexdigest() == diff, 'PG_DIFFID')
    _need(verifier.transfer_digest(IID, len(cfg), image.layers, SIZES) == TRANSFER, 'PG_TRANSFER')


@contextlib.contextmanager
def fresh_pg(workspace, stage):
    """Only before runtime, in the same attested worker, never from wire input.
    Produces a sealed holder, not an engine load, permission to start a DB or a cleanup claim.
    """
    global _attempted
    _need(not _attempted and Path.cwd() == workspace and not urllib.request.getproxies(), 'PG_SCOPE')
    _attempted = True
    mark = (workspace/'phase').write_text
    mark('pg-registry')
    _, verifier = stage._pinned_modules(workspace/'repo', workspace, workspace)
    sys.modules['buildah_pack'].verify_vm()
    try:
        get = _pull()
        mark('pg-index')
        cfg, descriptors = _inputs(get)
        image = _identity(cfg)
        mark('pg-layers')
        data = _assemble(get, cfg, descriptors, image)
        del get
        mark('pg-archive')
        _verify(data, cfg, image, verifier)
    except Exception:
        # Never pass request URLs, headers, raw exception text or response bytes on failure.
        raise stage.Blocked('PG_BYTES_UNVERIFIED') from None
    mark('pg-seal')
    with stage._sealed(data, image.archive) as (fd, stamp):
        del data
        _need(stamp[2] == SIZE and stage._fd_pin(fd) == stamp, 'PG_FD')
        mark('pg-sealed')
        yield image, fd, stamp
