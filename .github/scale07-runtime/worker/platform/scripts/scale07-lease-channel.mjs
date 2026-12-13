// Transport only, *not* an issuer. No registration in channels, no synthetic
// lease, no Engine/socket path, no flag/arg/receipt that can grant admission.
// The reviewed direct entry must first obtain/retain the independent OS lease.
import {fstatSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {Socket} from 'node:net';
import {once} from 'node:events';

const order=['preflight','dbOnly','bootstrap','beforeA','healthA','beforeB',
  'healthB','journal','ordinary','site','rooms'];
const max=1<<20;
const need=b=>{if(!b)throw Error('LEASE_CHANNEL_UNPROVEN');};
const keys=(o,...k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const decode=buf=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf));
let spent=false;
export async function openVerifiedJobChannel({root,verifyParent,takeEditor,assertBrowser}){
  need(!spent&&process.platform==='linux'&&process.getuid()>0&&process.getuid()===process.geteuid()
    &&isAbsolute(root)&&[verifyParent,takeEditor,assertBrowser].every(x=>typeof x==='function'));
  spent=true;
  const parent=process.ppid, inode=fstatSync(0,{bigint:true});
  async function check(){
    const pin=fstatSync(0,{bigint:true});
    need(inode.isSocket()&&pin.dev===inode.dev&&pin.ino===inode.ino&&parent>1&&parent===process.ppid);
    need(await verifyParent()===true&&parent===process.ppid);
  }
  await check();
  // stdio[0] is the one anonymous full-duplex AF_UNIX socket. Never opened by name.
  const link=new Socket({fd:0,readable:true,writable:true,allowHalfOpen:false});
  let failed=false,waiting=false,busy=false,bound=false,serving=false;
  link.on('error',()=>{failed=true;});
  let id=0, step='bind', project;
  async function exact(n){
    const out=Buffer.alloc(n);
    for(let i=0;i<n;){
      need(!failed&&!link.destroyed&&!link.readableEnded);
      const b=link.read(Math.min(n-i,link.readableLength||n));
      if(!b){await once(link,'readable');continue;}
      b.copy(out,i);i+=b.length;
    }
    return out;
  }
  async function receive(){
    need(!waiting);waiting=true;
    try{
      const n=(await exact(4)).readUInt32BE();need(n>0&&n<=max);
      const obj=decode(await exact(n));await check();return obj;
    }finally{waiting=false;}
  }
  async function send(obj){
    await check();
    const b=Buffer.from(JSON.stringify(obj)),h=Buffer.alloc(4);
    need(!failed&&b.length&&b.length<=max);h.writeUInt32BE(b.length);
    await new Promise((ok,bad)=>link.write(Buffer.concat([h,b]),err=>err?bad(err):ok()));
  }
  try{
    await send({ready:process.pid});
    const hello=await receive();
    need(keys(hello,'challenge')&&/^[a-f0-9]{64}$/.test(hello.challenge));
    await send({challenge:hello.challenge,pid:process.pid});
  }catch{link.destroy();throw Error('LEASE_CHANNEL_UNPROVEN');}
  async function rpc(method,...args){
    need(!busy&&!failed&&id<4096);busy=true;
    try{
      await send({id:++id,op:step,method,args});
      const r=await receive();
      need(keys(r,'id','ok','value')&&r.id===id&&r.ok===true);
      return r.value;
    }finally{busy=false;}
  }
  async function bindProject(p){
    need(!bound&&!serving&&step==='bind'&&typeof p==='string'&&/^tas-scale07-[a-f0-9]{24}$/.test(p));
    project=p;bound=true;need(await rpc('bindProject',p)===true);
    return true;
  }
  async function dbLease(){
    need(step==='dbOnly');
    const {PrivateDbLease}=await import('./scale07-db-engine.mjs');
    const records=await rpc('records');
    for(const k of ['start','end']){
      const s=records.network[k];
      need(typeof s==='string'&&/^[1-9][0-9]{0,18}$/.test(s));records.network[k]=BigInt(s);
    }
    class ScopedLease extends PrivateDbLease{
      async guardedExchange(q){
        need(step==='dbOnly');
        const res=await rpc('guardedExchange',q);
        need(keys(res,'status','mediaType','body'));
        if(res.mediaType==='application/vnd.docker.raw-stream'){
          const bytes=Buffer.from(res.body,'base64');
          need(bytes.length<=1280&&bytes.toString('base64')===res.body);
          res.body=bytes;
        }
        return res;
      }
      async persist(record,limit){need(step==='dbOnly');return rpc('persist',record,limit);}
    }
    return new ScopedLease(records);
  }
  const guard=Object.freeze({
    root,bindProject,dbLease,
    assertOwnedScope:async p=>{need(bound&&p===project&&await rpc('assertOwnedScope',p)===true);return true;},
    resolveCompose:c=>rpc('resolveCompose',c),
    dbReceipt:()=>rpc('dbReceipt'),
    requireBound:(p,n)=>rpc('requireBound',p,n),
    inspectDb:()=>rpc('inspectDb'),
    settings:()=>rpc('settings'),
    inventory:()=>rpc('inventory'),
    execute:(verb,q)=>rpc('execute',verb,q),
    closeObserver:()=>rpc('closeObserver'),
    privateRuntime:Object.freeze({
      takeEditor:async()=>{need(step==='site');await check();return takeEditor();},
      assertBrowser:async(...a)=>{
        need(step==='site'||step==='rooms');await check();
        need(await assertBrowser(...a)===true&&await rpc('assertBrowser')===true);
        return true;
      },
      bootstrapTeacher:seed=>rpc('bootstrapTeacher',seed)
    })
  });
  async function serve(worker){
    need(bound&&!serving);serving=true;
    let broken=false,next=0;
    try{
      while(!failed){
        const c=await receive();
        need(keys(c,'step','id')&&c.id===id+1&&c.id<=4096);
        id++;step=c.step;
        const stop=step==='close';
        need(stop||(!broken&&next<order.length&&step===order[next++]));
        try{
          const evidence=stop?await worker.close():await worker.step(step);
          need(evidence.op===(stop?'closed':step)&&evidence.runtimeAdmission==='BLOCKED'
            &&evidence.productAcceptance==='NOT_RUN');
          await send({id:++id,op:step,done:true,evidence});
        }catch{
          broken=true;await send({id:++id,op:step,done:false,evidence:null});
        }
        if(stop){
          const end=await receive();need(keys(end,'end')&&end.end===id);
          link.end();return;
        }
      }
      throw Error('LEASE_CHANNEL_UNPROVEN');
    }catch{link.destroy();throw Error('LEASE_CHANNEL_UNPROVEN');}
  }
  return Object.freeze({guard,serve});
}
