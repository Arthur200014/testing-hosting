// Review-only input preparer. Not an image producer, runner or admission gate.
// Usage: node scale07-prepare-images.mjs prepare CHECKOUT OWNED_PARENT
//        node scale07-prepare-images.mjs verify  CHECKOUT OUTPUT_DIRECTORY
// Keep all helpers and the generated Dockerfile OUTSIDE the build context.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {chmodSync,constants as C,closeSync,fstatSync,lstatSync,mkdirSync,mkdtempSync,openSync,
  readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {attestScale07Source} from './scale07-source-attestation.mjs';

const lockSHA='01c11acc23572f68c50b15f4db1e2ce478d7aae9e59e6c75d6c22757028b809a';
const hash=data=>createHash('sha256').update(data).digest('hex');
const need=ok=>{if(!ok)throw Error('UNPROVEN');};
const digest=d=>typeof d==='string'&&/^sha256:[0-9a-f]{64}$/.test(d);
const safeEnv={PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',
  GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
function exec(cwd,cmd,...args){
  return execFileSync(cmd,args,{cwd,env:safeEnv,timeout:15000,encoding:'utf8',stdio:['ignore','pipe','ignore']});
}
function regular(path,mode){
  const fd=openSync(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  try{
    const st=fstatSync(fd);
    need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&(st.mode&0o7777)===mode);
    return readFileSync(fd);
  }finally{closeSync(fd);}
}
function owned(dir,privateOnly){
  const st=lstatSync(dir);
  need(st.isDirectory()&&realpathSync(dir)===dir&&st.uid===process.getuid()&&
    (privateOnly?(st.mode&0o7777)===0o700:!(st.mode&0o022)));
}
function exactFile(create,path,expected,mode=0o600){
  if(create){writeFileSync(path,expected,{flag:'wx',mode});chmodSync(path,mode);}
  need(regular(path,mode).equals(Buffer.from(expected)));
}
function context(create,root,out,source){
  // Read immutable Git objects rather than a mutable worktree. Only platform/.
  const ls=exec(root,'git','ls-tree','-rz','--full-tree',source.commit,'--','platform');
  const files=ls.split('\0').filter(Boolean).map(row=>{
    const [meta,path]=row.split('\t'),[mode,type,id]=meta.split(' ');
    need(type==='blob'&&['100644','100755'].includes(mode)&&path.startsWith('platform/')&&
      path.split('/').every(p=>p&&p!=='.'&&p!=='..'));
    return {path,id,mode:mode==='100755'?0o755:0o644};
  });
  need(files.length===698);
  const bytes=execFileSync('git',['cat-file','--batch'],{cwd:root,env:safeEnv,timeout:30000,
    input:files.map(f=>f.id+'\n').join(''),maxBuffer:32*1024*1024,stdio:['pipe','pipe','ignore']});
  let pos=0;const included=new Set();
  for(const f of files){
    const end=bytes.indexOf(10,pos);need(end>pos);
    const [id,kind,length]=bytes.toString('ascii',pos,end).split(' ');
    need(kind==='blob'&&id===f.id&&/^\d+$/.test(length));
    const data=bytes.subarray(end+1,end+1+Number(length));pos=end+2+data.length;
    need(data.length===Number(length)&&bytes[pos-1]===10&&
      createHash('sha1').update('blob '+length+'\0').update(data).digest('hex')===id);
    const file=join(out,f.path);
    if(create)mkdirSync(dirname(file),{recursive:true,mode:0o700});
    need(realpathSync(dirname(file))===dirname(file));
    exactFile(create,file,data,f.mode);included.add(file);
    for(let d=dirname(file);d!==out;d=dirname(d))included.add(d);
  }
  need(pos===bytes.length);
  function visit(dir){
    owned(dir,true);need(included.delete(dir));
    for(const ent of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,ent.name);
      if(ent.isDirectory())visit(path);else need(ent.isFile()&&included.delete(path));
    }
  }
  visit(join(out,'platform'));need(!included.size);
  need(exec(out,'bash','platform/scripts/release-source-id.sh').trimEnd()===source.sourceId);
}
function makeRecipe(input,lock){
  const froms={sdk:0,aspnet:0,node:0};
  const text=input.replace(/^FROM (\S+) AS (\S+)$/gm,(line,ref,alias)=>{
    const source=Object.keys(froms).find(k=>lock.sources[k].reference.replace('docker.io/library/','')===ref);
    if(!source)return line;
    froms[source]++;
    return 'FROM '+ref+'@'+lock.sources[source].manifestDigest+' AS '+alias;
  });
  need(froms.sdk===3&&froms.aspnet===3&&froms.node===1&&
    text.replace(/@sha256:[a-f0-9]{64}/g,'')===input);
  return text;
}
async function prepare(){
  const [action,checkout,parent]=process.argv.slice(2);
  need(process.argv.length===5&&['prepare','verify'].includes(action)&&process.getuid()!==0);
  const create=action==='prepare',root=realpathSync(checkout),target=resolve(parent);
  owned(target,!create);
  need(target!==root&&!target.startsWith(root+sep));
  const source=await attestScale07Source(root);
  const raw=readFileSync(new URL('./scale07-publisher-metadata.1e313d50.json',import.meta.url));
  need(hash(raw)===lockSHA);
  const lock=JSON.parse(raw);
  need(lock.reviewedCommit===source.commit&&lock.tree===source.tree&&lock.platformTree===source.platformTree&&
    lock.sourceId===source.sourceId&&Object.values(lock.sources).every(x=>x.platform==='linux/amd64'&&
    x.platformMatches===1&&digest(x.configIID)&&digest(x.manifestDigest)&&x.configIID!==x.manifestDigest));
  const stage=create?mkdtempSync(join(target,'scale07-inputs-')):target;
  owned(stage,true);
  const out=join(stage,'inputs'),state=join(stage,'private');
  if(create)for(const d of [out,state])mkdirSync(d,{mode:0o700});
  owned(out,true);owned(state,true);
  need(!readdirSync(state).length&&readdirSync(stage).sort().join(',')==='inputs,private');
  context(create,root,out,source);
  const original=regular(join(out,'platform/Dockerfile'),0o644).toString('utf8');
  const pinned=makeRecipe(original,lock);
  exactFile(create,join(out,'runtime.Dockerfile'),pinned);
  exactFile(create,join(out,'publisher-metadata.json'),raw);
  const pg=lock.sources.postgres;
  // Data only: there is deliberately no command to select a Docker endpoint.
  // Never run these tails on the offline runtime or a system/shared daemon.
  const recipe={
    schema:1,status:'PREPARED_INPUTS_ONLY',buildAdmission:'BLOCKED',runtimeAdmission:'BLOCKED',
    commit:source.commit,tree:source.tree,platformTree:source.platformTree,sourceId:source.sourceId,
    publisherMetadataSHA256:lockSHA,dockerfileSHA256:hash(original),pinnedDockerfileSHA256:hash(pinned),
    context:'platform',contextFiles:698,pinnedFroms:7,builds:0,pulls:0,
    requirements:['separate verified exclusive rootless builder with controlled dependency egress',
      'fresh private sibling output and Docker config outside inputs; no default socket or shared context',
      'no inherited credentials, build secrets, cache imports, registry push or service launch',
      'recheck isolated frozen input bytes and bind receipts to the same live session'],
    builder:{platform:'linux/amd64',engine:'28.0.4',buildx:'0.39.1',driver:'docker',
      cwd:'inputs',requiredEnvironment:{BUILDX_METADATA_PROVENANCE:'min'},
      requiredCliPrefix:'--config=../private/cli and --context bound to the proven private builder socket only',
      requireBuildxContext:'same private context, docker driver only; reject default or fallback',
      argvTail:['buildx','build','--platform=linux/amd64','--target=runtime',
        '--file=runtime.Dockerfile','--build-arg=TAS_BUILD_COMMIT='+source.commit,'--no-cache','--pull',
        '--load','--metadata-file=../private/runtime.metadata.json','--iidfile=../private/runtime.iid','platform'],
      savePrefix:['image','save','--output=../private/runtime.tar'],append:'verified full runtime config IID only'},
    postgres:{pullTail:['image','pull','--platform=linux/amd64','docker.io/library/postgres@'+pg.manifestDigest],
      saveTail:['image','save','--output=../private/postgres.tar',pg.configIID]},
    transfer:'Only verified single-image archives by immutable descriptor plus bound receipts. Never publish image bytes.'
  };
  const manifest=JSON.stringify(recipe,null,2)+'\n';
  exactFile(create,join(out,'preparation.json'),manifest);
  need(readdirSync(out).sort().join(',')==='platform,preparation.json,publisher-metadata.json,runtime.Dockerfile');
  return {status:recipe.status,output:stage,sourceId:source.sourceId,contextFiles:recipe.contextFiles,
    pinnedFroms:recipe.pinnedFroms,recipeSHA256:hash(manifest),pinnedDockerfileSHA256:hash(pinned),
    builds:0,pulls:0,runtimeAdmission:'BLOCKED'};
}
try{console.log(JSON.stringify(await prepare()));}
catch{console.error('SCALE07_INPUTS_UNPROVEN');process.exitCode=1;}
