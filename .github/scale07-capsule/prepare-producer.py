"""Render one review-only build recipe from the 698 verified inputs. No build, pulls or I/O to networks."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

PIN = {
    'preparation.json': '42bf8e779adaad32c2a5a97d8318676e1d751a221335c03a4f6678b59ed7499f',
    'publisher-metadata.json': '01c11acc23572f68c50b15f4db1e2ce478d7aae9e59e6c75d6c22757028b809a',
    'runtime.Dockerfile': '2edb1f599db60624684e3d491d7eb5563b357d16bc976327f7c4972bd556e765',
    'platform/board-prototype/package-lock.json': 'f69c4b5a8934c3dfabd796f0f1df312e299b18eda87ff6daf5dff494624484a4',
}
HOST = 'https://registry.npmjs.org/'
NUGET = 'https://api.nuget.org/v3/index.json'


def check(ok):
    if not ok:
        raise ValueError('INPUT_UNPROVEN')


def oid(kind, data):
    return hashlib.sha1(kind + b' ' + str(len(data)).encode() + b'\0' + data).digest()


def file(p):
    with open(os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        st = os.fstat(f.fileno())
        check(stat.S_ISREG(st.st_mode) and not st.st_mode & 0o7022 and st.st_uid == os.getuid()
              and st.st_nlink == 1 and st.st_size <= 32*1024*1024)
        return st, f.read()


def tree(path):
    check(not path.is_symlink() and path.resolve() == path)
    st = path.lstat()
    check(stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and st.st_mode & 0o7777 == 0o700)
    data = {}
    count = 0
    for p in path.iterdir():
        name = os.fsencode(p.name)
        check(not p.is_symlink())
        if stat.S_ISDIR(p.lstat().st_mode):
            n, digest = tree(p)
            count += n
            data[name+b'/'] = b'40000 ' + name + b'\0' + digest
        else:
            st, raw = file(p)
            mode = st.st_mode & 0o7777
            check(mode in (0o644, 0o755))
            data[name] = (b'100755 ' if mode == 0o755 else b'100644 ') + name + b'\0' + oid(b'blob', raw)
            count += 1
    return count, oid(b'tree', b''.join(data[k] for k in sorted(data)))


def pinned(source, path):
    raw = file(source/path)[1]
    check(hashlib.sha256(raw).hexdigest() == PIN[path])
    return raw


def registry(lock):
    pinned_npm = {}
    for location, meta in lock['packages'].items():
        if not location:
            continue
        url = meta['resolved']
        check(re.fullmatch(r'(?:@[A-Za-z0-9._-]+/)?[A-Za-z0-9._-]+/-/[A-Za-z0-9._-]+\.tgz',
                           url.removeprefix(HOST)) and url.startswith(HOST))
        sri = meta['integrity']
        check(sri.startswith('sha512-') and len(base64.b64decode(sri[7:], validate=True)) == 64)
        check(pinned_npm.setdefault(url, sri) == sri)
    check(lock['lockfileVersion'] == 3 and len(lock['packages']) == 367 and len(pinned_npm) == 348
          and len(set(pinned_npm.values())) == 348)
    return pinned_npm


def render(source):
    meta = json.loads(pinned(source, 'preparation.json'))
    pinned(source, 'publisher-metadata.json')
    recipe = pinned(source, 'runtime.Dockerfile').decode()
    count, digest = tree(source/'platform')
    check(count == 698 and digest.hex() == meta['platformTree'])
    packages = registry(json.loads(pinned(source, 'platform/board-prototype/package-lock.json')))
    # Remove optional proxy/CA mounts. Never change the tracked Dockerfile,
    # npm lockfile, app source, release source ID or image FROM digests.
    recipe, n = re.subn(r'RUN --mount=type=secret,id=build_ca,required=false .*?fi && \\\n    ', 'RUN ', recipe, flags=re.S)
    check(n == 3 and 'build_ca' not in recipe)
    # This is not a network boundary: a separate trusted build-only egress
    # policy is still required. Use only declared package sources and leave
    # .NET 10 transitive audit enabled. No changes to the runtime test daemon.
    recipe, n = re.subn(r'dotnet restore (\S+\.csproj)', r'dotnet restore \1 --source '+NUGET, recipe)
    check(n == 3)
    recipe = recipe.replace('npm ci --no-audit --no-fund',
        'npm ci --ignore-scripts --include=optional --no-audit --no-fund --registry='+HOST+' && \\\n'
        '    test -x node_modules/@esbuild/linux-x64/bin/esbuild && \\\n'
        '    test -f node_modules/@rollup/rollup-linux-x64-gnu/rollup.linux-x64-gnu.node')
    recipe = recipe.replace('npm run editor:build', 'npm --ignore-scripts run editor:build')
    # Only the two restores, npm ci and the final trusted OS package step may
    # need egress for --target=runtime. Never launch applications here.
    stage = None
    enabled = []
    out = []
    for line in recipe.splitlines(keepends=True):
        if line.startswith('FROM '):
            stage = line.strip().split()[-1]
        if line.startswith('RUN '):
            if line.startswith(('RUN dotnet restore ', 'RUN npm ci ')) or (
                    stage == 'runtime' and line.startswith('RUN apt-get update ')):
                enabled.append(stage)
            else:
                line = 'RUN --network=none ' + line[4:]
        out.append(line)
    check(enabled == ['api-restore', 'restore', 'board-editor-build', 'runtime'])
    new = ''.join(out)
    check(new.count('RUN --network=none ') == 9 and new.count('--ignore-scripts') == 2
          and new.count('@sha256:') == 7 and 'npm ci --ignore-scripts' in new)
    return new.encode(), packages


if __name__ == '__main__':
    check(len(sys.argv) == 2)
    rendered, _ = render(Path(sys.argv[1]).absolute())
    sys.stdout.buffer.write(rendered)
