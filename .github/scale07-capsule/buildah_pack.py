"""SCALE07 producer (pre-review prototype). No dispatch. No default invocation can run Buildah.
Requires ordinary user on the exact separate disposable producer VM; no services,
test daemon or user credentials. Terminal product is a LOCAL archive only. Never
publish; require independent byte verifier before any admission or user report.
"""
import json, os, platform, re, secrets, stat, subprocess, tempfile
from pathlib import Path
from pack import enc, measure, must, sha, pinned, COMMIT, SOURCE, TREE, DEBS
import hashlib
BASE='sha256:fe9cddca9c54322de8ec07f1538368bca464a07566edd8d02d37d5778b14b112'
MANIFEST='sha256:f0dc895284a838b8b097657afb60a5daa7432b988f9e9aa173d01b4a672e18b5'
FROM='docker://mcr.microsoft.com/dotnet/aspnet@'+MANIFEST
ID=re.compile(r'sha256:[a-f0-9]{64}')
BUILDAH='/usr/bin/buildah'
def trusted(root):
    root=root.absolute()
    must(not root.is_symlink() and root.resolve()==root and root.stat().st_uid==os.getuid() and stat.S_IMODE(root.stat().st_mode)==0o700,'use private root')
    return root
def guard(root,expected):
    p=trusted(root/'capsule')
    rows=measure(p)
    # Exact host-side prepared /app directories, outside the image. No recursive chmod.
    dirs=sorted(d.relative_to(p).as_posix() for d in p.rglob('*') if d.is_dir() and d.is_relative_to(p/'app'))
    must(len(dirs)==133 and hashlib.sha256(('\n'.join(dirs)+'\n').encode()).hexdigest()==
         '12dd32c90a061809d3a4f40a57b057b386680616a71e641bc9765e8ce366a7be','app folders changed')
    for name in dirs:
        st=(p/name).lstat()
        must(stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode)==0o755 and st.st_uid==os.getuid(),
             'unexpected app folder attributes')
    must(hashlib.sha256(enc(rows)).hexdigest()==expected,'changed host output')
    d=json.loads((p/'tas-release.json').read_bytes())
    must(d==dict(schema=1,commit=COMMIT,sourceId=SOURCE),'release mismatch')
    must(len([k for k in rows if k.startswith('debs/')])==5,'deb mismatch')
    must(rows['tas-release.json'][1]==0o444 and rows['app/runtime-entrypoint.sh'][1]==0o755,'wrong mode')
    must(all(re.fullmatch(r'debs/[a-z0-9.+_-]+_amd64\.deb',k) or k.startswith('app/') or k=='tas-release.json' for k in rows),'scope')
    return sorted(k for k in rows if k.startswith('debs/'))
def private(job):
    return {'PATH':'/usr/bin:/bin','LANG':'C','HOME':str(job/'home'),'TMPDIR':str(job/'temp'),
            'XDG_RUNTIME_DIR':str(job/'runtime'),'XDG_CONFIG_HOME':str(job/'cfg'),
            'REGISTRY_AUTH_FILE':str(job/'auth.json')}
# --network=none may have only the container's own loopback up. The
# offline package step has no app inputs or iproute2/Python dependencies.
# Header SHA is Linux's 127-byte padded IPv4 header plus LF, never a row.
PACKAGE_NET=r"""fail_net() { echo "S7-PKG=$1"; exit 91; }
route4=$(sha256sum </proc/self/net/route)
case "${route4%% *}" in
 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855) shape=none;;
 9bfb5e4beb5b2844bc6a69d6d480a47995940f888d810efdb2afbf2e8cc5292e) shape=header;;
 *) fail_net invalid-ipv4-table;;
esac
test "$(wc -l </proc/self/net/dev)" = 3 || fail_net device-count
grep -Eq '^[[:space:]]*lo:[[:space:]]+[0-9]+' /proc/self/net/dev || fail_net not-loopback
z=00000000000000000000000000000000
one=00000000000000000000000000000001
six=$(cat /proc/self/net/ipv6_route)
if [ -n "$six" ]; then
 while read -r dst dl src sl hop metric refs uses flags dev extra; do
   [ "${#refs}" = 8 ] || fail_net unexpected-ipv6-row
   case "$refs" in *[!0-9a-f]*) fail_net unexpected-ipv6-row;; esac
   [ "$src/$sl/$hop/$uses/$dev/$extra" = "$z/00/$z/00000000/lo/" ] || fail_net unexpected-ipv6-row
   case "$dst/$dl/$metric/$flags" in
     "$z/00/ffffffff/00200200"|"$one/80/00000000/80200001") :;;
     *) fail_net unexpected-ipv6-row;;
   esac
 done <<S7V6
$six
S7V6
fi
echo "S7-PKG=$shape"
"""
def operations(root,job,ctr,packages):
    p=root/'capsule'
    yield ['images','--all','-q','--no-trunc']
    yield ['containers','--all','-q','--notruncate']
    yield ['pull','--authfile',str(job/'auth.json'),'--platform','linux/amd64',FROM]
    yield ['images','--all','-q','--no-trunc']
    yield ['from','--pull-never','--network=none','--isolation=rootless','--name',ctr,BASE[7:]]
    items=[]
    for k in packages:
        name='/tmp/'+Path(k).name
        items.append(name)
        yield ['copy','--chown','0:0','--chmod','444',ctr,str(p/k),name]
    # Explicit, per-command network namespace (not bud; no network policy inherited).
    # Run only trusted packages, before any application code is copied.
    install=('set -eu; test "$(id -u)" = 0; test "$(dpkg --print-architecture)" = amd64; '
             +PACKAGE_NET+
             'sha256sum -c - <<EOF\n'+''.join(sha(p/k)+'  '+s+'\n' for k,s in zip(packages,items))+
             'EOF\nexport DEBIAN_FRONTEND=noninteractive; dpkg -i "$@"; '
             'test -z "$(dpkg --audit)"; dpkg-query -W libgssapi-krb5-2 libstdc++6; '
             '/bin/rm -f -- "$@"')
    yield ['run','--network=none','--isolation=rootless',ctr,'--','/bin/sh','-ec',install,'noble-offline',*items]
    yield ['copy','--chown','1654:1654',ctr,str(p/'app/')+'/.','/app/']
    yield ['copy','--chown','0:0','--chmod','444',ctr,str(p/'tas-release.json'),'/app/tas-release.json']
    yield ['config','--workingdir','/app','--port','8080/tcp','--user','1654','--cmd','','--entrypoint','["/app/runtime-entrypoint.sh"]',ctr]
    yield ['commit','--format','docker','--iidfile',str(job/'runtime.iid'),'--rm',ctr,'localhost/'+ctr+':candidate']
    yield ['containers','--all','-q','--notruncate']
def export(job,iid):
    must(ID.fullmatch(iid) and iid!=BASE,'invalid output image')
    return ['push','--format','v2s2','--digestfile',str(job/'runtime.manifest'),iid[7:],'docker-archive:'+str(job/'runtime.tar')]
def verify_vm():
    env=os.environ
    must(all(env.get(k)==v for k,v in {'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':'Arthur200014/testing-hosting',
          'GITHUB_REPOSITORY_ID':'1307680370','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux',
          'RUNNER_ARCH':'X64','GITHUB_RUN_ATTEMPT':'1','GITHUB_EVENT_NAME':'push','ImageVersion':'20261207.385.1'}.items()),'not reviewed hosted runner')
    must(os.getuid()==os.geteuid()!=0 and platform.machine()=='x86_64','ordinary amd64 user required')
    event_sha=env.get('GITHUB_SHA','')
    must(re.fullmatch(r'[0-9a-f]{40}',event_sha) and env.get('GITHUB_WORKFLOW_SHA')==event_sha and
          re.fullmatch(r'refs/heads/ci/scale07-capsule-once-1e313d50-[0-9]{8}(?:-v[1-9][0-9]*)?',env.get('GITHUB_REF','')),
          'not a one-shot review branch')
    release=dict(line.split('=',1) for line in Path('/etc/os-release').read_text().splitlines() if '=' in line)
    must(release.get('ID','').strip('"')=='ubuntu' and release.get('VERSION','').strip('"').split()[:1]==['22.04.5']
         and release.get('VERSION_CODENAME','').strip('"')=='jammy','wrong release')
    binary=Path(BUILDAH)
    must(binary.is_file() and not binary.is_symlink() and binary.stat().st_uid==0 and not binary.stat().st_mode & 0o6022,'untrusted tool')
    version=subprocess.check_output(['/usr/bin/dpkg-query','-W','-f=${Version}','buildah'],env={'PATH':'/usr/bin:/bin'},text=True,timeout=10)
    must(re.fullmatch(r'(?:\d+:)?1\.23\.1(?:\+ds\w*)?-[a-zA-Z0-9.+~]+',version),'unexpected Buildah')
def produce(root,expected):
    """Call only from approved in-process launcher on a disposable standard VM;
    expected is the SHA emitted by this process's just-completed host build,
    never a caller/wire/file-supplied receipt. VM teardown disposes its VFS.
    """
    verify_vm()
    root=trusted(root)
    packages=guard(root,expected)
    job=Path(tempfile.mkdtemp(prefix='producer-',dir=root))
    ctr='tas-scale07-'+secrets.token_hex(12)
    os.umask(0o077)
    for d in ('home','temp','runtime','cfg','graph','run'): (job/d).mkdir(mode=0o700)
    (job/'auth.json').write_text('{"auths":{}}\n')
    env=private(job)
    base=[BUILDAH,'--root',str(job/'graph'),'--runroot',str(job/'run'),'--storage-driver','vfs']
    def cmd(parts):
        r=subprocess.run(base+parts,env=env,cwd=job,stdin=subprocess.DEVNULL,
                         text=True,stdout=subprocess.PIPE,timeout=240)
        if parts[0]=='run':
            shapes=re.findall(r'^S7-PKG=(none|header|invalid-ipv4-table|device-count|not-loopback|unexpected-ipv6-row)$',
                              r.stdout,re.M)
            if len(shapes)==1: (root.parent/'package-shape').write_text(shapes[0])
            must(shapes in (['none'],['header']),'package namespace not verified')
        r.check_returncode()
        return r.stdout.strip()
    def working(): return cmd(['containers','--all','-q','--notruncate'])
    def images(): return set(cmd(['images','--all','-q','--no-trunc']).splitlines())
    marker=root.parent/'phase'
    created=None
    acquired=set()
    emitted=False
    try:
        for i,op in enumerate(operations(root,job,ctr,packages)):
            if op[0] in ('pull','from','run','commit'): marker.write_text('buildah-'+op[0])
            if op[0]=='commit': guard(root,expected)
            output=cmd(op)
            if i==0 or op[0]=='containers': must(not output,'nonempty inventory')
            if i==3:
                must(output==BASE,'wrong resolved base image')
                acquired.add(BASE)
            if op[0]=='from':
                observed=working()
                must(output==ctr and re.fullmatch('[a-f0-9]{64}',observed),'wrong owned builder')
                created=observed
            if op[0]=='commit':
                must(not working(),'builder not released')
                created=None
        iid=(job/'runtime.iid').read_text()
        must(ID.fullmatch(iid) and iid!=BASE and images()=={iid,BASE},'wrong committed images')
        acquired.add(iid)
        marker.write_text('buildah-local-archive')
        cmd(export(job,iid))
        digest=(job/'runtime.manifest').read_text().strip()
        archive='sha256:'+sha(job/'runtime.tar')
        must(ID.fullmatch(digest) and len({archive,digest,iid,MANIFEST,BASE})==5,'wrong descriptors')
        guard(root,expected)
        emitted=True
        return job,{'imageIID':iid,'manifestDigest':digest,'archiveDigest':archive,
                    'status':'LOCAL_OUTPUT_REQUIRES_INDEPENDENT_VERIFICATION','runtimeAdmission':'BLOCKED'}
    finally:
        if emitted: marker.write_text('builder-disposal')
        if created and working()==created:
            cmd(['rm',created])
        must(not working(),'working container remains')
        for ident in sorted(acquired,key=lambda v:v==BASE):
            observed=images()
            must(observed<=acquired,'unexpected image')
            if ident in observed:
                cmd(['rmi',ident[7:]])
        must(not images() and not working(),'builder not empty')
if __name__=='__main__': raise SystemExit('Library only: no dispatch or invocation')
