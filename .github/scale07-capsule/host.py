"""Build-only preparation library; intentionally no dispatch or customer resources.
Run on a separate approved stock VM inside one launcher. Never pass wire-supplied
checksums/admission claims. No downloads run unless launcher has verified VM.
"""
import base64, concurrent.futures, hashlib, json, os, re, shutil, subprocess as sub, sys, tempfile
import urllib.request as q
from pathlib import Path
from buildah_pack import verify_vm, trusted, guard
from fetch_npm_target import NoRedirect,pins
from produce_editor import must,target
from pack import sha, pack, pinned, DEBS, NUGET, COMMIT
TOOL=Path(__file__).absolute().parent
SDK=('https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-x64.tar.gz','04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5')
NODE=('https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz','e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17')
HELPERS={'scale07-prepare-images.mjs':'bd094bb1389f66dbc53a7b37d86e55d4ba8d84a72461bfcd8bf817215676bbf1',
 'scale07-source-attestation.mjs':'3c51cacbd8871b3cf80e06ec17dfd3e0495245e1d78c7bcd346ddd4005328056',
 'scale07-publisher-metadata.1e313d50.json':'01c11acc23572f68c50b15f4db1e2ce478d7aae9e59e6c75d6c22757028b809a',
 'prepare-producer.py':'2be686ee42988bb089bd4170fca969f219560447fb94eafb3cff72131bd1dbf0'}
def plan(checkout):
    for k,h in HELPERS.items(): must(sha(TOOL/k)==h,'build helper changed')
    # Immutable repository objects are checked before any dependency fetch.
    git_env={'PATH':'/usr/bin:/bin','GIT_CONFIG_GLOBAL':'/dev/null','GIT_CONFIG_NOSYSTEM':'1',
             'GIT_NO_REPLACE_OBJECTS':'1','GIT_NO_LAZY_FETCH':'1','LC_ALL':'C'}
    revisions=sub.check_output(['/usr/bin/git','rev-parse','HEAD','HEAD^{tree}','HEAD:platform'],
        env=git_env,cwd=checkout,stdin=sub.DEVNULL,text=True,timeout=10).splitlines()
    must(revisions==[COMMIT,'ba554a31f57696a0ea47ea6e9274080e95cedbe1','b17ba41b16af19793c388e9ded715426fd999c53'],'wrong source')
    packurls=pins(checkout/'platform')
    lock=json.loads((checkout/'platform/board-prototype/package-lock.json').read_bytes())['packages']
    selected={m['resolved'] for m in target(lock).values()}
    packages=pinned(TOOL/'nuget-candidate.json',NUGET)
    noble=pinned(TOOL/'verified.json',DEBS)
    wanted={'dotnet.tar.gz':SDK,'node.tar.xz':NODE}
    for url in sorted(selected):
        h=packurls[url]
        wanted['assets/'+h+'.tgz']=(url,h)
    for name,p in packages.items():
        must(re.fullmatch(r'[a-z0-9._-]+\.nupkg',name) and p['url'].startswith('https://api.nuget.org/v3-flatcontainer/'),'bad NuGet pin')
        wanted['feed/'+name]=(p['url'],p['sha512'])
    for suite in noble['releases']:
        for k,r in suite['matched'].items():
            must(k.startswith('pool/main/k/') and r['Architecture']=='amd64','bad Noble pin')
            key='noble/debs/'+Path(k).name
            val=('https://archive.ubuntu.com/ubuntu/'+k,r['SHA256'])
            must(wanted.setdefault(key,val)==val,'Noble conflict')
    must(len(wanted)==414 and len({v for v in wanted.values()})==414,'missing input')
    return wanted
def fetch(item):
    rel,(url,h)=item
    must(re.fullmatch(r'[0-9a-f]{64}(?:[0-9a-f]{64})?',h),'wrong digest')
    # No per-host credentials, proxies, mirrors or redirect fallback.
    opener=q.build_opener(q.ProxyHandler({}),NoRedirect())
    limit=260*1024*1024 if rel=='dotnet.tar.gz' else 64*1024*1024
    written=0
    with opener.open(url,timeout=60) as r:
        must(r.status==200 and r.geturl()==url,'wrong resource')
        with Path(rel).open('xb') as f:
            for chunk in iter(lambda:r.read(2**18),b''):
                written+=len(chunk)
                must(written<=limit,'oversized input')
                f.write(chunk)
    must(sha(Path(rel),'sha512' if len(h)==128 else 'sha256')==h,'changed release input')
def staged_inputs(jobs,workspace):
    from urllib.error import HTTPError,URLError
    from urllib.parse import urlsplit
    origins={'registry.npmjs.org':'npm','nodejs.org':'node','api.nuget.org':'nuget',
             'builds.dotnet.microsoft.com':'dotnet','archive.ubuntu.com':'ubuntu'}
    def checked(item):
        origin=origins[urlsplit(item[1][0]).netloc]
        try: fetch(item)
        except HTTPError as e: return origin+'-http-'+str(e.code)
        except TimeoutError: return origin+'-deadline'
        except URLError: return origin+'-transport'
        except ValueError: return origin+'-integrity'
        except Exception: return origin+'-input'
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        futures=[pool.submit(checked,item) for item in jobs.items()]
        for future in concurrent.futures.as_completed(futures):
            error=future.result()
            if error:
                for other in futures: other.cancel()
                (workspace/'producer-error').write_text(error)
                raise ValueError('input not verified')
UNSHARE='/usr/bin/unshare'
FLAGS=('--user','--map-current-user','--net')
SAFE={'PATH':'/usr/bin:/bin','LC_ALL':'C'}
def utility(workspace):
    ip=Path('/bin/ip')
    must(ip.is_file() and not ip.is_symlink() and ip.stat().st_uid==0
         and not ip.stat().st_mode & 0o6022,'wrong iproute utility')
    tool=Path(UNSHARE)
    must(tool.is_file() and not tool.is_symlink() and tool.stat().st_uid==0
         and not tool.stat().st_mode & 0o6022,'wrong utility')
    def info(*args):
        return sub.check_output(args,env=SAFE,stdin=sub.DEVNULL,timeout=10,text=True)
    package=info('/usr/bin/dpkg-query','-W','-f=${Version}','util-linux')
    version=info(UNSHARE,'--version').strip()
    must(re.fullmatch(r'2\.37\.2-4ubuntu[0-9]{1,2}(?:\.[0-9]{1,2})?',package)
         and version=='unshare from util-linux 2.37.2','unexpected utility version')
    (workspace/'utility-version').write_text(package)
    # Help exits during argument parsing, before unshare(2).
    output=info(UNSHARE,*FLAGS,'--help')
    must(all(opt in output.split() or opt+'[=<file>]' in output.split() for opt in FLAGS),'wrong options')
    (workspace/'utility-flags').write_text(' '.join(FLAGS))
CHILD=r"""import json,os,re,socket,subprocess,sys
def proc(name):
    with open('/proc/self/net/'+name,'rb') as f: return f.read()
def ip(*args):
    p=subprocess.run(['/bin/ip','-j',*args],stdin=subprocess.DEVNULL,
                     stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5)
    if p.returncode or p.stderr: sys.exit(78)
    rows=json.loads(p.stdout)
    if type(rows)!=list: sys.exit(78)
    return rows
uid,gid,usr,net=map(int,sys.argv[1:5])
os.write(2,b'S7-check:')
if not os.getuid()==os.geteuid()==uid>0: sys.exit(71)
if not os.getgid()==os.getegid()==gid>0: sys.exit(72)
if os.stat('/proc/self/ns/user').st_ino==usr: sys.exit(73)
identity=(os.stat('/proc/self/ns/user').st_ino,os.stat('/proc/self/ns/net').st_ino)
if identity[1]==net: sys.exit(74)
# Linux fib_trie.c:fib_route_seq_start returns NULL before printing
# a header when RT_TABLE_MAIN does not yet exist. Reject every data row.
header=b'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT'.ljust(127)+b'\n'
raw=proc('route')
shape='none' if raw==b'' else 'header' if raw==header else 'other'
six=proc('ipv6_route').splitlines()
dev=proc('dev').splitlines()[2:]
def counter(n): return str(n) if n<10 else 'many'
# Only categorical observations. No route, interface or address is logged.
print('S7-NET='+','.join([shape,counter(len(raw.splitlines())),counter(len(six)),counter(len(dev))]),flush=True)
if shape=='other': sys.exit(75)
if len(dev)!=1: sys.exit(76)
if dev[0].partition(b':')[0].strip()!=b'lo' or b':' not in dev[0]: sys.exit(77)
if socket.if_nameindex()!=[(1,'lo')]: sys.exit(77)
z=b'0'*32
for line in six:
    v=line.split()
    # fib6_null_entry: reject/nonexthop sentinel, not a usable route.
    if not (len(v)==10 and v[:6]==[z,b'00',z,b'00',z,b'ffffffff']
            and re.fullmatch(rb'[0-9a-f]{8}',v[6]) and v[7:]==[b'00000000',b'00200200',b'lo']):
        sys.exit(79)
links=ip('link','show')
if len(links)!=1 or links[0].get('ifindex')!=1 or links[0].get('ifname')!='lo': sys.exit(77)
flags=links[0].get('flags')
if type(flags)!=list or 'LOOPBACK' not in flags or 'UP' in flags or 'LOWER_UP' in flags: sys.exit(80)
# Independent netlink dumps include every table, not just /proc/net/route's IPv4 main.
if ip('-4','route','show','table','all')!=[]: sys.exit(81)
if ip('-6','route','show','table','all')!=[]: sys.exit(82)
if (os.stat('/proc/self/ns/user').st_ino,os.stat('/proc/self/ns/net').st_ino)!=identity: sys.exit(74)
if socket.if_nameindex()!=[(1,'lo')]: sys.exit(77)
os.write(2,b'ready:')
os.execv(sys.argv[5],sys.argv[5:])
"""
def offline_argv(root,*cmd):
    return [UNSHARE,*FLAGS,'--','/usr/bin/python3','-ISB','-c',CHILD,
            str(os.getuid()),str(os.getgid()),str(os.stat('/proc/self/ns/user').st_ino),
            str(os.stat('/proc/self/ns/net').st_ino),*map(str,cmd)]
def classify(rc,data):
    if data.startswith(b'S7-check:ready:'): return 'offline-exit-'+str(rc)
    if data.startswith(b'S7-check:'):
        return {71:'uid-mismatch',72:'gid-mismatch',73:'same-user-namespace',74:'same-net-namespace',
                75:'invalid-ipv4-table',76:'device-count',77:'not-loopback',
                78:'link-or-dump-error',79:'unexpected-ipv6-row',80:'link-active',
                81:'ipv4-route',82:'ipv6-route'}.get(rc,'namespace-inspection')
    if b'unrecognized option' in data: return 'unsupported-option'
    if b'unshare failed: Operation not permitted' in data: return 'unshare-denied'
    if b'/proc/self/uid_map' in data: return 'uid-map'
    if b'/proc/self/gid_map' in data: return 'gid-map'
    if b'/proc/self/setgroups' in data: return 'setgroups-map'
    if b'Permission denied' in data: return 'launch-permission'
    return 'unshare-exit-'+str(rc)
def quiet(root,*cmd):
    env={**SAFE,'HOME':str(root/'home'),'TMPDIR':str(root/'home')}
    failure=root.parent/'producer-error'
    try:
        p=sub.run(offline_argv(root,*cmd),cwd=root,env=env,stdin=sub.DEVNULL,
                  stdout=sub.PIPE,stderr=sub.PIPE,timeout=340)
    except sub.TimeoutExpired:
        failure.write_text('offline-deadline')
        raise
    except OSError:
        failure.write_text('launch-failed')
        raise
    first,sep,rest=p.stdout.partition(b'\n')
    proof=re.fullmatch(rb'S7-NET=((?:none|header|other)(?:,(?:[0-9]|many)){3})',first)
    if proof and sep and p.stderr.startswith(b'S7-check:'):
        (root.parent/'network-shape').write_bytes(proof.group(1))
    if not (proof and sep) or p.returncode or not p.stderr.startswith(b'S7-check:ready:'):
        failure.write_text(classify(p.returncode,p.stderr))
        raise ValueError('offline command not verified')
    return rest.decode()
def host(checkout,workspace):
    verify_vm()
    must(0<os.getuid()==os.geteuid(),'ordinary user')
    checkout=checkout.resolve()
    os.umask(0o077)
    root=trusted(Path(tempfile.mkdtemp(prefix='p-',dir=trusted(workspace))))
    marker=workspace/'phase'
    os.chdir(root)
    for sd in ('home','assets','feed','noble','noble/debs','sdk','node'): (root/sd).mkdir()
    marker.write_text('util-linux')
    utility(workspace)
    marker.write_text('private-namespace')
    quiet(root,'/usr/bin/true') # no compiler if separated namespace unavailable
    marker.write_text('input-plan')
    jobs=plan(checkout)
    marker.write_text('input-digests')
    staged_inputs(jobs,workspace)
    shutil.copyfile(TOOL/'verified.json',root/'noble/verified.json')
    shutil.copyfile(TOOL/'nuget-candidate.json',root/'nuget-candidate.json')
    for name,dest,levels in [('dotnet.tar.gz','sdk','0'),('node.tar.xz','node','1')]:
        marker.write_text('unpack-'+dest)
        quiet(root,'/usr/bin/tar','--no-same-owner','--no-same-permissions','--strip-components='+levels,'-xf',name,'-C',dest)
    marker.write_text('source-prep')
    node=root/'node/bin/node'
    prep=TOOL/'scale07-prepare-images.mjs'
    meta=json.loads(quiet(root,node,prep,'prepare',checkout,root))
    stage=trusted(Path(meta['output']))
    must(stage.parent==root and meta['contextFiles']==698 and meta['status']=='PREPARED_INPUTS_ONLY','wrong context')
    source=stage/'inputs/platform'
    marker.write_text('dotnet-release')
    quiet(root,'/bin/bash',TOOL/'host-core.sh',source,TOOL)
    marker.write_text('hosted-editor')
    quiet(root,'/usr/bin/python3','-B',TOOL/'produce_editor.py',source,node)
    marker.write_text('payload')
    must(json.loads(quiet(root,node,prep,'verify',checkout,stage))==meta,'source changed')
    result,catalog=pack(stage/'inputs',root/'noble',TOOL/'prepare-producer.py')
    must(result['commit']==COMMIT and result['files']==768,'unexpected product')
    guard(root,result['payloadSHA256'])
    return root,result,catalog
if __name__=='__main__': raise SystemExit('Library only: no dispatch or invocation')
