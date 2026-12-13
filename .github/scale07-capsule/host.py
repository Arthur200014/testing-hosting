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
def offline_argv(root,*cmd):
    return ['/usr/bin/unshare','--user','--map-current-user','--net','--','/bin/sh','-ec',
        'test "$(id -u)" != 0; test "$(wc -l </proc/net/route)" = 1; '
        'test "$(wc -l </proc/net/dev)" = 3; grep -q "lo:" /proc/net/dev; exec "$@"',
        'offline',*map(str,cmd)]
def quiet(root,*cmd):
    env={'PATH':'/usr/bin:/bin','HOME':str(root/'home'),'TMPDIR':str(root/'home'),'LC_ALL':'C'}
    return sub.check_output(offline_argv(root,*cmd),cwd=root,env=env,stdin=sub.DEVNULL,timeout=340,text=True)
def host(checkout,workspace):
    verify_vm()
    must(0<os.getuid()==os.geteuid(),'ordinary user')
    checkout=checkout.resolve()
    os.umask(0o077)
    root=trusted(Path(tempfile.mkdtemp(prefix='p-',dir=trusted(workspace))))
    marker=workspace/'phase'
    os.chdir(root)
    for sd in ('home','assets','feed','noble','noble/debs','sdk','node'): (root/sd).mkdir()
    marker.write_text('private-namespace')
    quiet(root,'/usr/bin/true') # no compiler if separated namespace unavailable
    jobs=plan(checkout)
    marker.write_text('input-digests')
    with concurrent.futures.ThreadPoolExecutor(5) as pool: list(pool.map(fetch,jobs.items()))
    shutil.copyfile(TOOL/'verified.json',root/'noble/verified.json')
    shutil.copyfile(TOOL/'nuget-candidate.json',root/'nuget-candidate.json')
    marker.write_text('source-prep')
    for name,dest,levels in [('dotnet.tar.gz','sdk','0'),('node.tar.xz','node','1')]:
        quiet(root,'/usr/bin/tar','--no-same-owner','--no-same-permissions','--strip-components='+levels,'-xf',name,'-C',dest)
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
