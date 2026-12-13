"""Produce editor dist in disposable working copy using only cached SRI data."""
import os, sys, json, shutil, subprocess as sub, hashlib
from pathlib import Path
from fetch_npm_target import pins, digest
def must(ok,msg):
    if not ok: raise ValueError(msg)
def target(data):
    return {k:m for k,m in data.items() if k and all(a not in m or v in m[a] for a,v in [('os','linux'),('cpu','x64'),('libc','glibc')])}
def build(src,node):
    here=Path.cwd()
    must(os.getuid()!=0,'ordinary user only')
    os.umask(0o077)
    x=pins(src)
    lock=(src/'board-prototype/package-lock.json').read_bytes()
    chosen=target(json.loads(lock)['packages'])
    needs={x[m['resolved']] for m in chosen.values()}
    must(len(needs)==298,'unexpected target dependency count')
    cache=here/'ncache'
    for h in sorted(needs):
        p=here/'assets'/(h+'.tgz')
        must(p.is_file() and not p.is_symlink() and digest(p.read_bytes())==h,'missing or changed tgz: '+h[:14])
    cache.mkdir()
    for h in sorted(needs):
        p=here/'assets'/(h+'.tgz')
        f=cache/'_cacache/content-v2/sha512'/h[:2]/h[2:4]/h[4:]
        f.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(p,f)
    work=here/'cabinet'
    work.mkdir()
    shutil.copyfile(src/'lesson-board-ui.mjs',work/'lesson-board-ui.mjs')
    dst=work/'board-prototype'
    shutil.copytree(src/'board-prototype',dst)
    env={'PATH':str(node.parent)+':/usr/bin:/bin','HOME':str(here/'home'),
         'npm_config_cache':str(cache),'npm_config_userconfig':'/dev/null','npm_config_globalconfig':str(here/'npm-empty.cfg'),
         'npm_config_offline':'true','npm_config_ignore_scripts':'true','npm_config_update_notifier':'false',
         'npm_config_fund':'false','npm_config_audit':'false','CI':'true'}
    def run(*cmd): return sub.run(cmd,cwd=dst,env=env,check=True)
    must(sub.check_output([node,'--version'],env=env,text=True).strip()=='v24.24.0','unexpected Node version')
    npm=node.parent/'npm'
    must(sub.check_output([npm,'--version'],env=env,text=True).strip()=='11.21.3','unexpected npm version')
    run(npm,'ci','--offline','--ignore-scripts','--include=optional','--no-audit','--no-fund')
    installed=json.loads((dst/'node_modules/.package-lock.json').read_text())['packages']
    must(set(installed)==set(chosen),'installed tree differs: '+str(sorted(set(installed)^set(chosen))[:6]))
    for k,m in chosen.items():
        must(all(installed[k][a]==m[a] for a in ('integrity','resolved','version')),k)
    must(os.access(dst/'node_modules/@esbuild/linux-x64/bin/esbuild',os.X_OK),'esbuild missing')
    must((dst/'node_modules/@rollup/rollup-linux-x64-gnu/rollup.linux-x64-gnu.node').is_file(),'rollup missing')
    must((dst/'package-lock.json').read_bytes()==lock,'npm changed lockfile')
    print('OFFLINE_INSTALLED',len(installed),'UNIQUE',len(needs),flush=True)
    run(npm,'--ignore-scripts','--offline','run','editor:build','--','--mode','hosted')
    out=dst/'editor/dist'
    must((out/'index.html').stat().st_size>0 and (out/'THIRD_PARTY_NOTICES.txt').stat().st_size>0,'missing editor outputs')
    print('EDITOR_FILES',len([p for p in out.rglob('*') if p.is_file()]))
if __name__=='__main__': build(Path(sys.argv[1]).absolute(),Path(sys.argv[2]).absolute())

