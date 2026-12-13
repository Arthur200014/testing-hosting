"""Assemble only verified local outputs, not a Docker archive or an admission."""
import hashlib, json, os, re, runpy, shutil, stat, subprocess, sys
from pathlib import Path
from fetch_npm_target import pins
from produce_editor import must,target
COMMIT="1e313d50b17209f2ffce99834417bd0b56c8458b"
TREE="b17ba41b16af19793c388e9ded715426fd999c53"
SOURCE="f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac"
NUGET="fc3707596ad3f6a8bceeae426140d6b1ed04b337993db2aa9af9b4de01f302ec"
DEBS="046e4a942301dcf66eea04e3c11dce371d5aee459f625c78791a3d4e679a8477"
def enc(x): return (json.dumps(x,sort_keys=True,ensure_ascii=True,separators=(',',':'))+'\n').encode()
def sha(p,kind='sha256'):
    must(p.is_file() and not p.is_symlink() and p.stat().st_nlink==1 and p.stat().st_uid==os.getuid(),'untrusted file '+p.name)
    h=hashlib.new(kind)
    with p.open('rb') as f:
        for chunk in iter(lambda: f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()
def pinned(p,h):
    must(sha(p)==h,'bad '+p.name)
    return json.loads(p.read_bytes())
def debs(root):
    data=pinned(root/'verified.json',DEBS)
    files={}
    for suite in data['releases']:
        for name,obj in suite['matched'].items():
            f=Path(name).name
            must(obj['Architecture']=='amd64' and files.setdefault(f,obj['SHA256'])==obj['SHA256'],'deb')
    folder=root/'debs'
    must(not folder.is_symlink() and len(files)==5 and {p.name:sha(p) for p in folder.iterdir()}==files,'deb integrity')
    return files
def locked():
    feed=pinned(Path('nuget-candidate.json'),NUGET)
    must(len(feed)==109 and {p.name:sha(p,'sha512') for p in Path('feed').iterdir()}=={k:v['sha512'] for k,v in feed.items()},'nuget feed')
    sig=Path('verify.log').read_text()
    must(sig.count('Signature type: Repository')==109 and sig.count('Verifying ')==109 and 'error ' not in sig.lower(),'verify')
    projects={}; nupkgs=set()
    for f in Path('core').glob('*/*/packages.lock.json'):
        projects[f.parent.name]=sha(f)
        deps=json.loads(f.read_bytes())['dependencies']['net10.0']
        for k,r in deps.items():
            if r['type']!='Project':
                z=k.lower()+'.'+r['resolved']+'.nupkg'
                must(z in feed,'not pinned '+z)
                nupkgs.add(z)
    must(len(projects)==6 and len(nupkgs)==100,'incomplete graph')
    return projects
def copy(d,s,mode=None):
    if s.is_dir():
        must(not s.is_symlink(),'link')
        d.mkdir(exist_ok=True,parents=True)
        for f in s.iterdir(): copy(d/f.name,f)
    else:
        expected=sha(s)
        must(not d.exists() and not d.is_symlink(),'collision')
        d.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(s,d)
        d.chmod(mode or (0o755 if s.stat().st_mode & 0o111 else 0o644))
        must(sha(d)==expected,'copy mismatch')
def measure(root):
    manifest={}
    must(not root.is_symlink(),'linked capsule')
    for f in sorted(root.rglob('*')):
        must(not f.is_symlink(),'linked content')
        k=f.relative_to(root).as_posix()
        if f.is_dir(): continue
        must(not any(n in f.parts for n in ('node_modules','.git','obj')) and not f.name.startswith('.env'),'unexpected material')
        manifest[k]=[sha(f),stat.S_IMODE(f.stat().st_mode),f.stat().st_size]
    return manifest
def pack(inputs,os_debs,source_checker):
    os.umask(0o077)
    must(os.getuid()!=0,'ordinary user')
    must(sha(source_checker)=='2be686ee42988bb089bd4170fca969f219560447fb94eafb3cff72131bd1dbf0','source check changed')
    tools=runpy.run_path(str(source_checker))
    tools['render'](inputs)
    platform=inputs/'platform'
    must(subprocess.check_output(['/bin/bash',platform/'scripts/release-source-id.sh'],text=True,env={'PATH':'/usr/bin:/bin'}).strip()==SOURCE,'source')
    projects=locked()
    debset=debs(os_debs)
    tgzs=pins(platform)
    chosen=target(json.loads((platform/'board-prototype/package-lock.json').read_bytes())['packages'])
    needs={tgzs[m['resolved']] for m in chosen.values()}
    must(len(needs)==298 and all(sha(Path('assets')/(h+'.tgz'),'sha512')==h for h in needs),'npm inputs')
    dist=Path('cabinet/board-prototype/editor/dist')
    must((dist/'index.html').stat().st_size>0 and (dist/'THIRD_PARTY_NOTICES.txt').stat().st_size>0,'missing dist')
    capsule=Path('capsule')
    capsule.mkdir()
    app=capsule/'app'
    for name,p in [('Api',''),('HomeworkImport','importers/homework'),('HistoryImport','importers/history'),('StudentImport','importers/students')]:
        root=Path('published')/name
        for ext in ('.dll','.deps.json','.runtimeconfig.json'):
            must((root/('Platform.'+name+ext)).stat().st_size>0,'missing '+name+ext)
        must(sha(root/'Platform.Api.dll')==sha(Path('published/Api/Platform.Api.dll')),'api drift')
        copy(app/p,root)
    for pattern in ('teacher.html','student.html','*.css','*.mjs'):
        for p in platform.glob(pattern): copy(app/'board-cabinet'/p.name,p)
    copy(app/'board-cabinet/board-prototype/editor/dist',dist)
    copy(app/'runtime-entrypoint.sh',platform/'scripts/runtime-entrypoint.sh',0o755)
    for folder in (app,*[f for f in app.rglob('*') if f.is_dir()]): folder.chmod(0o755)
    (capsule/'tas-release.json').write_text('{"schema":1,"commit":"'+COMMIT+'","sourceId":"'+SOURCE+'"}\n')
    (capsule/'tas-release.json').chmod(0o444)
    copy(capsule/'debs',os_debs/'debs')
    records=measure(capsule)
    must(len(records)>300,'truncated payload')
    meta={'scope':'HOST_PAYLOAD_ONLY','imageBuilt':False,'runtimeAdmission':'BLOCKED','sourceId':SOURCE,
        'commit':COMMIT,'platformTree':TREE,'nugetFeed':NUGET,'nugetResolved':100,'nugetLocks':projects,
        'npmLockedUnique':len(tgzs),'npmLinuxAmd64Glibc':len(needs),'debs':debset,
        'files':len(records),'totalBytes':sum(v[2] for v in records.values()),
        'payloadSHA256':hashlib.sha256(enc(records)).hexdigest()}
    Path('payload-files.json').write_bytes(enc(records))
    Path('payload.json').write_bytes(enc(meta))
    print(meta['scope'],meta['payloadSHA256'],meta['files'],meta['totalBytes'])
    return meta,enc(records)
if __name__=='__main__': pack(*(Path(a).resolve() for a in sys.argv[1:]))

