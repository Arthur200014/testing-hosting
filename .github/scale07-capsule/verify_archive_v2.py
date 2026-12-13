#!/usr/bin/env python3
"""Read-only, no execution or extraction. Pinned to the SCALE07 host capsule only.
Usage: python3 -IB verify_archive.py payload-files.json DIRECTORY_WITH_runtime.tar
No Docker, subprocesses, sockets, registry, secrets or admission capabilities.
Runtime network, process isolation and DB are not tested by this verifier.
"""
import hashlib, io, json, os, re, stat, sys, tarfile
from pathlib import Path, PurePosixPath
HEX=r'[0-9a-f]{64}'
RELEASE={'schema':1,'commit':'1e313d50b17209f2ffce99834417bd0b56c8458b',
         'sourceId':'f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac'}
PAYLOAD='02565af8ce263fe214eba7a214b19854647a37047e8398145f0fb6c7f52f46d9'
BASE_CONFIG='sha256:fe9cddca9c54322de8ec07f1538368bca464a07566edd8d02d37d5778b14b112'
BASE_MANIFEST='sha256:f0dc895284a838b8b097657afb60a5daa7432b988f9e9aa173d01b4a672e18b5'
BASE=[
  "sha256:b12e2d4e7ee18919e8d34285a3f0d0862f2771bca3d9eb9a5a7cb5aa44544964",
  "sha256:4277bfae6f8d42ca8ca3653edaaa0ff388d12dc94cd8cad0e9f123e3b93dba17",
  "sha256:f957f2c84cc0bd7a4d43e3be0b621117ace03b55099d70c1c27c4dd4df3cd011",
  "sha256:6b1576eedde805f377e805d487fe4b5ca6c176f6f7895430bddc0211ba3ed5b0",
  "sha256:5e8240958b60ec106447bd92ee95f4b98757ee17b9a0b024c02f63672885e1d7",
  "sha256:69fea691f06bd0644fd56ed20b90d0280f2fe8e16beaf3d78041735efc67d2b5"
]
BASE_ENV=[
  "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  "APP_UID=1654",
  "ASPNETCORE_HTTP_PORTS=8080",
  "DOTNET_RUNNING_IN_CONTAINER=true",
  "DOTNET_VERSION=10.0.16",
  "ASPNET_VERSION=10.0.16"
]
# Six library byte hashes and five symlink destinations from five independently
# verified Noble amd64 debs. Noble, updates and security InRelease signatures:
# F6ECB3762474EDA9D21B7022871920D1991BC93C. Review 046e4a94...79a8477.
LIBS={
  "usr/lib/x86_64-linux-gnu/libgssapi_krb5.so.2.2": "163f5973df18e1cf4ddfa599ff608b5360b4e0d7306d200fdca4830ca5c48e11",
  "usr/lib/x86_64-linux-gnu/libgssapi_krb5.so.2": "libgssapi_krb5.so.2.2",
  "usr/lib/x86_64-linux-gnu/libk5crypto.so.3.1": "e37a0aebc1202bcee4eb43b4e70e67447b042e1024632f2a2a279c1bc9c7720a",
  "usr/lib/x86_64-linux-gnu/libk5crypto.so.3": "libk5crypto.so.3.1",
  "usr/lib/x86_64-linux-gnu/libkeyutils.so.1.10": "f48214417757f18793ed6e180cc14ee1d6f04252a518fc7270e8ca1d0b4260fe",
  "usr/lib/x86_64-linux-gnu/libkeyutils.so.1": "libkeyutils.so.1.10",
  "usr/lib/x86_64-linux-gnu/krb5/plugins/preauth/spake.so": "cb76bc4f3bc3dfcd82eadf1916f6a3558874919c389e73ffddf80bcd8aa9487f",
  "usr/lib/x86_64-linux-gnu/libkrb5.so.3.3": "b27d3949dd531b72b82b05d5979a85b3ca0442ff18cdde181d4c627b61052678",
  "usr/lib/x86_64-linux-gnu/libkrb5.so.3": "libkrb5.so.3.3",
  "usr/lib/x86_64-linux-gnu/libkrb5support.so.0.1": "04470eb23521c3ed946dcf3e614358ac0ab64b57686a72713158668118624519",
  "usr/lib/x86_64-linux-gnu/libkrb5support.so.0": "libkrb5support.so.0.1"
}
class Rejected(ValueError): pass
def need(test,why):
    if not test: raise Rejected(why)
def digest(b): return 'sha256:'+hashlib.sha256(b).hexdigest()
def load_json(b):
    def unique(pairs):
        d=dict(pairs)
        need(len(d)==len(pairs),'duplicate JSON key')
        return d
    return json.loads(b,object_pairs_hook=unique,parse_constant=lambda k:need(False,'nonfinite'))
def blob(p,maxbytes):
    with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        st=os.fstat(f.fileno())
        need(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_uid==os.getuid()
             and not st.st_mode & 0o022 and 0<st.st_size<=maxbytes,'non-private or invalid file')
        data=f.read(maxbytes+1)
        need(len(data)==st.st_size and os.fstat(f.fileno()).st_mtime_ns==st.st_mtime_ns,'changed file')
        return data
def read_digest(p):
    s=blob(p,72).decode('ascii')
    need(re.fullmatch('sha256:'+HEX+r'\n?',s),'digest format')
    return s.rstrip('\n')
def catalog(data):
    need(digest(data)=='sha256:'+PAYLOAD,'unexpected payload catalog')
    rows=load_json(data)
    expected={k:v for k,v in rows.items() if k.startswith('app/')}
    expected['app/tas-release.json']=rows['tas-release.json']
    need(len(rows)==768 and len(expected)==763,'payload size')
    return expected
def members(t,cap):
    entries={}
    for m in t:
        n=m.name.removeprefix('./')
        need(len(entries)<cap and n not in entries and n and not n.startswith('/')
             and not any(p in ('.','..','') for p in n.split('/')) and '\\' not in n
             and not m.issparse(),'tar member shape')
        entries[n]=m
    return entries
def read(t,m,cap):
    need(m.isreg() and m.size<=cap,'non-regular or oversized member')
    with t.extractfile(m) as f: b=f.read(cap+1)
    need(len(b)==m.size,'truncated')
    return b
def check_config(img):
    need(img['architecture']=='amd64' and img['os']=='linux' and not img.get('variant'),'platform')
    cfg=img['config']
    need(cfg.get('Entrypoint')==['/app/runtime-entrypoint.sh'],'wrong entrypoint')
    need(cfg.get('Cmd') in ([],None),'inherited command')
    need(cfg.get('User')=='1654','runtime user')
    need(cfg.get('WorkingDir')=='/app','working directory')
    need(cfg.get('ExposedPorts')=={'8080/tcp':{}},'exposed ports')
    need(not any(cfg.get(k) for k in ('OnBuild','Volumes','Healthcheck','Shell')),'extra runtime instructions')
    need(sorted(cfg['Env'])==sorted(BASE_ENV),'runtime environment')
    ids=img['rootfs']['diff_ids']
    need(img['rootfs']['type']=='layers' and len(ids)==7 and ids[:-1]==BASE
        and len(set(ids))==7 and re.fullmatch('sha256:'+HEX,ids[-1]),'base mismatch')
    return ids
# Jammy containers/storage 1.36 pkg/archive/archive.go FileInfoHeader and
# fillGo18FileTypeBits emit e.g. 040755, not merely 0755. Python TarInfo
# preserves these bits. Check the type first; never just mask an unknown mode.
def permission(m,kind,required):
    bit={tarfile.DIRTYPE:stat.S_IFDIR,tarfile.REGTYPE:stat.S_IFREG,tarfile.SYMTYPE:stat.S_IFLNK}
    need(kind in bit and m.type==kind,'member type mismatch')
    need(m.mode>=0 and not m.mode & ~0o177777,'invalid high mode bits')
    need(stat.S_IFMT(m.mode) in (0,bit[kind]),'mode type mismatch')
    need(not m.mode & 0o7000,'special permission')
    if m.mode not in (required,bit[kind]|required) or stat.S_IMODE(m.mode)!=required:
        if kind==tarfile.DIRTYPE: raise Rejected('app directory mode')
        if kind==tarfile.SYMTYPE: raise Rejected('package link mode')
        raise Rejected('file mode')
    return stat.S_IMODE(m.mode)
def app_folders(expected):
    dirs={str(d) for n in expected for d in PurePosixPath(n).parents if str(d)!='.'}
    need(len(dirs)==133 and digest(('\n'.join(sorted(dirs))+'\n').encode())==
         'sha256:12dd32c90a061809d3a4f40a57b057b386680616a71e641bc9765e8ce366a7be','folder catalog')
    return dirs
def verify_final(raw,expected,progress=lambda _:None):
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:') as t:
        items=members(t,8192)
        files={}
        directories=app_folders(expected)
        for n,m in items.items():
            need(not n.endswith('.deb'),'residual deb')
            need(not (m.mode & 0o6000),'special permission')
            need(not m.isdev(),'device in layer')
            if n=='app' or n.startswith('app/'):
                if n in directories:
                    permission(m,tarfile.DIRTYPE,0o755)
                    need(m.uid==m.gid==1654,'app directory owner')
                    directories.remove(n)
                    continue
                need(not m.isdir(),'extra app directory')
                need(n in expected,'extra app file')
                mode=permission(m,tarfile.REGTYPE,expected[n][1])
                need(m.uid==m.gid==(0 if n=='app/tas-release.json' else 1654),'app owner')
                b=read(t,m,64<<20)
                files[n]=[digest(b)[7:],mode,len(b)]
                need(files[n][1]==expected[n][1],'app mode')
                need(files[n][0]==expected[n][0] and files[n][2]==expected[n][2],'app bytes')
                if n=='app/tas-release.json': need(load_json(b)==RELEASE,'release identity')
            elif n in LIBS:
                h=LIBS[n]
                if re.fullmatch(HEX,h):
                    permission(m,tarfile.REGTYPE,0o644)
                    need(digest(read(t,m,2<<20))[7:]==h,'package bytes')
                else:
                    permission(m,tarfile.SYMTYPE,0o777)
                    need(m.linkname==h,'package link')
                need(m.uid==m.gid==0,'package ownership')
            else:
                need(not PurePosixPath(n).name.startswith('.wh.'),'unreviewed layer whiteout')
        need(not directories,'missing app directory')
        need(files==expected,'missing app file')
        need(all(n in items for n in LIBS),'missing runtime library')
        progress('archive-dpkg')
        status=read(t,items['var/lib/dpkg/status'],4<<20).decode()
        pkgs={}
        for para in status.strip().split('\n\n'):
            fields=dict(v.split(': ',1) for v in para.splitlines() if v and not v[0].isspace() and ': ' in v)
            if fields.get('Status')=='install ok installed' and fields.get('Architecture')=='amd64':
                pkgs[fields['Package']]=fields['Version']
        for k in ('libgssapi-krb5-2','libk5crypto3','libkrb5-3','libkrb5support0','libkeyutils1','libstdc++6'):
            v={'libkeyutils1':'1.6.3-3build1','libstdc++6':'14.2.0-4ubuntu2~24.04.1'}.get(k,'1.20.1-6ubuntu2.12')
            need(pkgs.get(k)==v,'dpkg package versions')
def transfer_digest(iid,size,ids,sizes):
    # v1.23.1 / containers-image v5 Schema2.Serialize: JSON with Go struct field order.
    return digest(json.dumps({'schemaVersion':2,'mediaType':'application/vnd.docker.distribution.manifest.v2+json',
       'config':{'mediaType':'application/vnd.docker.container.image.v1+json','size':size,'digest':iid},
       'layers':[{'mediaType':'application/vnd.docker.image.rootfs.diff.tar','size':n,'digest':i}
                 for i,n in zip(ids,sizes)]},separators=(',',':')).encode('ascii'))
def verify(data,iid,manifest,expected,*,payload_hash=PAYLOAD,progress=lambda _:None):
    arch=digest(data)
    need(len({iid,manifest,arch})==3 and iid!=BASE_CONFIG,'digest roles')
    progress('archive-index')
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:') as t:
        items=members(t,64)
        one,=load_json(read(t,items['manifest.json'],65536))
        need(set(one)=={'Config','RepoTags','Layers'} and one['Config']==iid[7:]+'.json'
             and one['RepoTags']==[] and load_json(read(t,items['repositories'],65536))=={},'archive references')
        progress('archive-config')
        config=read(t,items[one['Config']],1<<20)
        need(digest(config)==iid,'config IID mismatch')
        ids=check_config(load_json(config))
        progress('archive-layers')
        paths=[i[7:]+'.tar' for i in ids]
        need(one['Layers']==paths,'archive layer sequence')
        sizes=[]
        for i,n in zip(ids,paths):
            layer=read(t,items[n],256<<20)
            need(digest(layer)==i,'diffID mismatch')
            sizes.append(len(layer))
        progress('archive-payload')
        verify_final(layer,expected,progress)
        progress('archive-legacy')
        # Containers/image v5 also adds legacy <id>/layer.tar symlinks to
        # ../<physical-layer-hash>.tar. Never follow or extract them.
        links=[]
        for name,m in items.items():
            if name in ['manifest.json','repositories',one['Config'],*paths]: continue
            need(re.fullmatch(HEX+r'/(json|VERSION|layer\.tar)',name),'unexpected outer member')
            if name.endswith('/layer.tar'):
                need(m.issym() and m.linkname in ['../'+p for p in paths],'legacy symlink')
                links.append(m.linkname)
            else: need(m.isreg() and m.size<1<<20,'legacy metadata')
        need(sorted(links)==sorted('../'+p for p in paths),'legacy layers')
        progress('archive-digest')
        calculated=transfer_digest(iid,len(config),ids,sizes)
        need(calculated==manifest,'schema2 digest not reproduced')
    return dict(scope='PINNED_ARCHIVE_AND_APP_BYTES_ONLY',runtimeAdmission='BLOCKED',servicesStarted=0,
        imageIID=iid,archiveSHA256=arch,transferManifestDigest=manifest,baseIID=BASE_CONFIG,
        baseManifest=BASE_MANIFEST,diffIDs=ids,appFiles=len(expected),payloadSHA256=payload_hash,
        debsVerified=5,**RELEASE)
VOLATILE=re.compile(r'app/(?:importers/(?:history|homework|students)/)?Platform\.(?:Api|StudentImport|HomeworkImport|HistoryImport)\.(?:pdb|dll)')
def encode(rows):
    return (json.dumps(rows,sort_keys=True,ensure_ascii=True,separators=(',',':'))+'\n').encode('ascii')
def shape(rows):
    return {k:([None,v[1],None] if VOLATILE.fullmatch(k) else v) for k,v in rows.items()}
SHAPE='39eabd5d9d528fbcb7e775fe7fd85d7e452a17fb5c2d4120b4c1e1e71c960415'
def capture_build(records):
    """Call only immediately after pack() in one controlled producer process.
    records is pack's original in-memory measurement, not an external input.
    Recompiling the app at a different root changes PDB paths, and can affect
    linked .NET DLLs. Only these 18 entries may vary vs. the reviewed payload;
    they are pinned without exceptions *within* this build. No trust transfer
    across processes, and no authority to open Docker or admit a runtime.
    """
    need(type(records) is dict and len(records)==768,'record count')
    frozen=encode(records)
    rows=load_json(frozen)
    for k,v in rows.items():
        need(type(v) is list and len(v)==3 and type(v[0]) is str and re.fullmatch(HEX,v[0])
            and type(v[1]) is int and type(v[2]) is int and 0<=v[2]<=64<<20,'record shape')
    need(digest(encode(shape(rows)))=='sha256:'+SHAPE,'immutable build inputs changed')
    variants={}
    for k,v in rows.items():
        if VOLATILE.fullmatch(k):
            need(v[2]>0 and variants.setdefault(k.rsplit('/',1)[1],v)==v,'inconsistent .NET outputs')
    need(len(variants)==8,'incomplete .NET outputs')
    expected={k:v for k,v in rows.items() if k.startswith('app/')}
    expected['app/tas-release.json']=rows['tas-release.json']
    current=digest(frozen)[7:]
    used=False
    def check(job,receipt,*,progress=lambda _:None):
        nonlocal used
        need(not used,'receipt reused')
        used=True
        need(type(receipt) is dict and receipt.get('runtimeAdmission')=='BLOCKED' and
            receipt.get('status')=='LOCAL_OUTPUT_REQUIRES_INDEPENDENT_VERIFICATION','producer state')
        d=Path(job)
        need(d.is_dir() and d.resolve()==d and d.stat().st_uid==os.getuid()
             and stat.S_IMODE(d.stat().st_mode)==0o700,'private producer root')
        iid=read_digest(d/'runtime.iid')
        manifest=read_digest(d/'runtime.manifest')
        data=blob(d/'runtime.tar',768<<20)
        need((iid,manifest,digest(data))==(receipt.get('imageIID'),receipt.get('manifestDigest'),
              receipt.get('archiveDigest')),'producer receipt mismatch')
        out=verify(data,iid,manifest,expected,payload_hash=current,progress=progress)
        out['scope']='SAME_PROCESS_CAPSULE_AND_ARCHIVE_BYTES_ONLY'
        return out
    return current,check

def main(catalog_path,folder):
    expected=catalog(blob(Path(catalog_path),2<<20))
    d=Path(folder)
    need(not d.is_symlink() and d.is_dir(),'archive directory')
    return verify(blob(d/'runtime.tar',768<<20),read_digest(d/'runtime.iid'),read_digest(d/'runtime.manifest'),expected)
if __name__=='__main__':
    try: print(json.dumps(main(*sys.argv[1:]),sort_keys=True))
    except Exception as e:
        print('ARCHIVE_NOT_VERIFIED:', str(e) if isinstance(e,Rejected) else type(e).__name__,file=sys.stderr)
        sys.exit(1)
