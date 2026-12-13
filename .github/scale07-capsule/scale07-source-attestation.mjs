// Separate reviewer-side helper (outside the checkout). No Docker, launch or
// permission to replace verifySourcePins(). A point-in-time byte check is not a
// lease: the future builder must consume the very same isolated, frozen tree.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const source=Object.freeze({
  commit:'1e313d50b17209f2ffce99834417bd0b56c8458b',
  tree:'ba554a31f57696a0ea47ea6e9274080e95cedbe1',
  platformTree:'b17ba41b16af19793c388e9ded715426fd999c53',
  sourceId:'f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac'
});
const need=(ok,code)=>{if(!ok)throw Error(code);};
const env={PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_NO_REPLACE_OBJECTS:'1',
  GIT_NO_LAZY_FETCH:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
function verifyBytes(root){
  const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:root,env,timeout:15000,
    encoding:'utf8',stdio:['ignore','pipe','ignore']});
  const git=(...args)=>run('git',...args);
  need(git('rev-parse','--show-toplevel').trimEnd()===root,'WRONG_ROOT');
  const revision=()=>git('rev-parse','HEAD','HEAD^{tree}','HEAD:platform').trimEnd();
  const expected=[source.commit,source.tree,source.platformTree].join('\n');
  need(revision()===expected,'UNREVIEWED_REVISION');
  // Include all platform inputs, not just release-source-id.sh's 518 entries:
  // e.g. the runtime restore layer also copies two integration-test projects.
  const entries=new Map();
  for(const entry of git('ls-tree','-rtz',source.commit,'--','platform','compose.yaml').split('\0')){
    if(!entry)continue;
    const [meta,path]=entry.split('\t'),[mode,type,id]=meta.split(' ');
    need(type==='tree'||type==='blob'&&['100644','100755'].includes(mode),'UNEXPECTED_GIT_TYPE');
    entries.set(path,{mode,type,id});
  }
  let files=0;
  function verify(path){
    const target=join(root,path),entry=entries.get(path);
    need(entry&&entries.delete(path),'EXTRA_BUILD_INPUT');
    const st=lstatSync(target);
    if(entry.type==='tree'){
      need(st.isDirectory(),'BUILD_DIRECTORY_CHANGED');
      for(const child of readdirSync(target))verify(path+'/'+child);
      return;
    }
    need(st.isFile()&&((st.mode&0o111)!==0)===(entry.mode==='100755'),'BUILD_FILE_CHANGED');
    const data=readFileSync(target);
    const oid=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
    need(oid===entry.id,'BUILD_BYTES_CHANGED');files++;
  }
  verify('compose.yaml');verify('platform');
  need(!entries.size&&files===699,'MISSING_BUILD_INPUT');
  need(run('bash','platform/scripts/release-source-id.sh').trimEnd()===source.sourceId,'RELEASE_ID_MISMATCH');
  need(revision()===expected,'REVISION_CHANGED');
  return files;
}

// Only the reviewed two-room *static* contract. Four new Npgsql constructors
// are gated on split routing, planned ownership, or the handoff CLI. Do not
// import the one-room launcher, enable its profiles, or infer socket counts.
export async function attestScale07Source(checkout,fixture){
  const root=realpathSync(checkout),files=verifyBytes(root);
  const {createFixture,verifyFixture}=await import(pathToFileURL(join(root,'platform/scripts/scale07-two-instance-offline.mjs')));
  const f=fixture===undefined?createFixture():structuredClone(fixture);
  let topology;
  try{
    // Existing strict verifier enforces exact env allowlists, no command or
    // entrypoint overrides, --migrate alone and 12/0 per API pool.
    topology=verifyFixture(f).topology;
    need(new Set(f.rooms.map(r=>r.workspace)).size===1,'AMBIGUOUS_WORKSPACE');
    for(const key of ['migrate','api_a','api_b']){
      const e=f.compose.services[key].environment;
      need(e.ASPNETCORE_ENVIRONMENT==='IntegrationTests'&&e.BoardSignalR__Enabled==='true'&&
        e.BoardSignalR__Scale1000Fixture==='false'&&!Object.keys(e).some(k=>
          /^(BoardSignalR__(Split40RoomRouting|Split100RoomRouting|PlannedRoomHandoff)|SCALE07_NATIVE_HANDOFF_FIXTURE)/i.test(k)),'NOT_STATIC');
    }
  }catch{throw Error('STATIC_FIXTURE_REJECTED');}
  return Object.freeze({...source,files,scope:'STATIC_TWO_ROOM_SOURCE_ONLY',project:f.compose.name,
    mapRevision:topology.mapRevision,legacyPins:'STALE_7_OF_12',buildReceipt:'NOT_RUN',
    runtimeAdmission:'BLOCKED',servicesStarted:0,browserAcceptance:'NOT_RUN'});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    need(process.argv.length===3,'INPUT_REQUIRED');
    console.log(JSON.stringify(await attestScale07Source(process.argv[2])));
  }catch{console.error('SCALE07_SOURCE_UNPROVEN');process.exitCode=1;}
}
