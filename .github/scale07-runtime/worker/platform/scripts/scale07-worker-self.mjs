// Necessary Linux worker-side invariants, not an issuer or a runtime grant.
// Only our own status, our *direct* parent's public process metadata, and our
// own staged paths. No parent fd/exe/ns lookup, env reads or host-wide scan.
// Peer credentials, mappings as seen outside, sole use and disposal must still
// be established independently by the original owner on the other endpoint.
import {fstatSync,lstatSync,readFileSync,readlinkSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';

const need=q=>{if(!q)throw Error('WORKER_PARENT_UNPROVEN');};
const base='/home/runner/work/testing-hosting/testing-hosting';
const service='/worker/platform/scripts/scale07-private-admission.mjs';
const binary='/node/bin/node';

// Checks a form, never a capability. Do not trust a pathname supplied by one
// process: the authenticated parent also pins the binaries and file identities.
export function checkParentForm(args){
  need(Array.isArray(args)&&args.length===19&&args[0]==='/usr/bin/python3'&&
    args[1]==='-I'&&args[2]==='-B'&&typeof args[3]==='string'&&
    /^\/tmp\/s7-[a-z0-9_]{8}\/repo\/\.github\/scale07-runtime\/scale07-inner\.py$/.test(args[3]));
  const prefix='--config-file='+base+'/';
  need(typeof args[5]==='string'&&args[5].startsWith(prefix));
  const tail=args[5].slice(prefix.length);
  need(/^scale07-[a-z0-9_]{8}\/config\/daemon\.json$/.test(tail));
  const root=base+'/'+tail.split('/')[0];
  need(same(args.slice(4),[
    '--rootless','--config-file='+root+'/config/daemon.json','--host=unix://'+root+'/engine.sock',
    '--data-root='+root+'/data','--exec-root='+root+'/exec','--pidfile='+root+'/daemon.pid',
    '--storage-driver=vfs','--bridge=none','--iptables=false','--ip6tables=false',
    '--ip-forward=false','--ip-masq=false','--live-restore=false','--userland-proxy=true',
    '--userland-proxy-path=/usr/bin/docker-proxy'
  ]));
}

function text(path,limit=16384){
  const b=readFileSync(path);
  need(b.length>0&&b.length<=limit);
  return new TextDecoder('utf-8',{fatal:true}).decode(b);
}

function ids(pid,parent,id){
  const src='/proc/'+pid+'/';
  const lines=text(src+'status').split('\n');
  const field=k=>{
    const row=lines.filter(x=>x.startsWith(k+':'));
    need(row.length===1);
    return row[0].slice(k.length+1).trim().replace(/\s+/g,' ');
  };
  need(field('Pid')===String(pid)&&field('Tgid')===String(pid)&&field('PPid')===String(parent)
    &&field('NSpid')===String(pid)&&field('Uid')===[id,id,id,id].join(' ')&&field('Gid')===field('Uid'));
  if(id===1650)need(field('NoNewPrivs')==='1'&&field('Groups')===''&&
    ['CapPrm','CapEff','CapAmb','CapInh'].every(k=>/^0{16}$/.test(field(k))));
  const stat=text(src+'stat'),fields=stat.slice(stat.lastIndexOf(')')+2).trim().split(' ');
  need(stat.startsWith(pid+' (')&&['S','R','D'].includes(fields[0])&&fields[1]===String(parent)
    &&/^[1-9]\d*$/.test(fields[19]));
  return fields[19];
}

function mapping(kind){
  const raw=text('/proc/self/'+kind+'_map',32768);
  const rows=raw.trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
  need(rows.length>=2&&rows.every(r=>r.length===3&&r.every(x=>Number.isSafeInteger(x)&&x>=0))
    &&rows[0][0]===0&&rows[0][1]>0&&rows[0][2]===1);
  let next=0;
  for(const [i,[start,other,n]] of rows.entries()){
    need(start===next&&other>0&&n>0&&start+n<=4294967295&&other+n<=4294967295);
    need(rows.slice(0,i).every(([,a,m])=>other+n<=a||a+m<=other));
    next+=n;
  }
  need(next>=65537);
  return raw;
}

function identity(path,mode,uid,file=false){
  const s=lstatSync(path,{bigint:true});
  need(realpathSync(path)===path&&s.uid===BigInt(uid)&&s.gid===s.uid&&
    (Number(s.mode)&0o7777)===mode&&(file?s.isFile()&&s.nlink===1n:s.isDirectory()));
  // Private scratch may legitimately acquire new files. The original owner
  // separately holds descriptors and checks contents of immutable resources.
  return [s.dev,s.ino,...(file?[s.size,s.ctimeNs,s.mtimeNs]:[])];
}

export function bindWorkerSelfView(){
  need(process.platform==='linux'&&process.arch==='x64'&&process.version==='v24.24.0'
    &&process.getuid()===1650&&process.getgid()===1650);
  const self=process.pid, parent=process.ppid;
  need(parent>1&&parent!==self);
  const file=fileURLToPath(import.meta.url),suffix='/worker/platform/scripts/scale07-worker-self.mjs';
  need(file.endsWith(suffix));
  const stage=file.slice(0,-suffix.length),root=stage+'/source';
  need(/^\/tmp\/scale07-[0-9a-f]{24}$/.test(stage));
  const expected={PATH:'/usr/bin:/bin',HOME:stage+'/worker-home',TMPDIR:stage+'/worker-tmp',
    PLAYWRIGHT_BROWSERS_PATH:stage+'/browsers',LANG:'C.UTF-8',TZ:'UTC',CI:'1'};
  function sample(){
    need(process.getuid()===1650&&process.geteuid()===1650&&process.getgid()===1650&&process.getegid()===1650
      &&process.getgroups().every(g=>g===1650)&&process.pid===self&&process.ppid===parent
      &&process.cwd()===root&&process.execPath===stage+binary&&process.execArgv.length===0
      &&same(process.argv,[stage+binary,stage+service])&&same({...process.env},expected));
    const own=ids(self,parent,1650),other=ids(parent,1,0);
    const raw=text('/proc/'+parent+'/cmdline');
    need(raw.endsWith('\0'));checkParentForm(raw.slice(0,-1).split('\0'));
    const stdin=fstatSync(0,{bigint:true});
    need(stdin.isSocket()&&readlinkSync('/proc/self/fd/0')==='socket:['+stdin.ino+']');
    const ns=['user','pid','mnt','net'].map(k=>{
      const s=readlinkSync('/proc/self/ns/'+k);need(new RegExp('^'+k+':\\[[1-9][0-9]*\\]$').test(s));return s;
    });
    const paths=[identity(stage,0o711,0),
      ...[root,expected.HOME,expected.TMPDIR].map(path=>identity(path,0o700,1650)),
      ...['/worker','/worker/platform','/worker/platform/scripts','/node','/node/bin','/browsers']
        .map(part=>identity(stage+part,0o755,0)),
      identity(stage+binary,0o755,0,true),identity(stage+service,0o644,0,true),identity(file,0o644,0,true)];
    need(process.ppid===parent&&ids(parent,1,0)===other);
    return [own,other,raw,stdin.dev,stdin.ino,...ns,mapping('uid'),mapping('gid'),paths];
  }
  const initial=sample();
  let lost=false;
  async function verifyParent(){
    need(!lost);
    try{need(same(initial,sample()));return true;}
    catch{lost=true;throw Error('WORKER_PARENT_UNPROVEN');}
  }
  return Object.freeze({root,verifyParent});
}
