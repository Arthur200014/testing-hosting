// Real, one-shot setup-only provisioner. No actions on import; no external runtime URLs.
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,readFile,writeFile,stat,lstat,readdir,realpath,rm} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {userInfo} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createFixture,verifyFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {terminateOwned,live} from './scale07-owned-lifecycle.mjs';
import {runOwnedOrdinarySetup,inspectOwnedSplit40Postmaster,privateSplit40EndpointsAbsent} from './scale07-split40-native-setup.mjs';
import {installVerifiedPrivateSdk,inspectVerifiedPrivateSdk} from './scale07-split40-native-setup-sdk.mjs';
import {verifyNativeSetupPackageBytes} from './scale07-split40-native-setup-packages.mjs';
const exec=promisify(execFile), repo=fileURLToPath(new URL('../..',import.meta.url)), pg='/usr/lib/postgresql/16/bin/', port=15439;
const req=(ok,code)=>{if(!ok)throw Error(code);}, digest=(bytes,algo='sha256',enc='hex')=>createHash(algo).update(bytes).digest(enc);
const read=p=>readFile(p,'utf8');
async function exists(p){try{await lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function regular(p){const s=await stat(p);req(s.isFile()&&s.uid===0&&!(s.mode&0o022)&&await realpath(p)===p,'NATIVE_TOOL');}
async function matchFiles(dir,name,out=[]){for(const x of await readdir(dir,{withFileTypes:true})){const p=join(dir,x.name);if(x.isDirectory())await matchFiles(p,name,out);else if(x.isFile()&&x.name===name)out.push(p);}return out;}
const config='<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources><auditSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></auditSources></configuration>';
async function buildReceipt(root,dotnet,command,size){
  const home=join(root,'home'),art=join(root,'build'),out=join(root,'app'),pkgs=join(root,'packages'),cfg=join(root,'nuget.config');
  await writeFile(cfg,config,{mode:0o600,flag:'wx'});
  const {env:sdkEnv}=await inspectVerifiedPrivateSdk({sdkRoot:dirname(dotnet),home,command});
  const env={...sdkEnv,NUGET_PACKAGES:pkgs,MSBUILDDISABLENODEREUSE:'1'};
  const project=join(repo,'platform/src/Platform.Api/Platform.Api.csproj'),shared=[project,'--artifacts-path',art,'--disable-build-servers','-p:UseAppHost=false','-m:1'];
  await command(dotnet,['restore',...shared,'--configfile',cfg,'--packages',pkgs],env,'RESTORE',300000);
  await command(dotnet,['publish',...shared,'--no-restore','-c','Release','-o',out],env,'PUBLISH',240000);
  const m=JSON.parse(await read(join(out,'Platform.Api.deps.json'))),assetsFiles=await matchFiles(join(art,'obj'),'project.assets.json');
  req(assetsFiles.length===1,'BUILD_ASSETS_SOURCE');const assets=JSON.parse(await read(assetsFiles[0]));
  req(assets.project?.restore?.projectPath===project&&Object.keys(assets.packageFolders??{}).some(p=>resolve(p)===resolve(pkgs)),'BUILD_RESTORE_BINDING');
  const buildFiles=await verifyNativeSetupPackageBytes({manifest:m,assets,pkgs,out}),binaries=await matchFiles(join(art,'bin'),'Platform.Api.dll');
  req(binaries.length===1,'BUILD_BINARY_SOURCE');buildFiles['Platform.Api.dll']=digest(await readFile(binaries[0]));
  if(size===100){
    // Separate output: adding the test graph must never invalidate the single API build receipt.
    const project=join(repo,'platform/tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj'),testArt=join(root,'route-build'),resultDir=join(root,'route-results');
    const args=[project,'--artifacts-path',testArt,'--disable-build-servers','-p:UseAppHost=false','-m:1'];
    await command(dotnet,['restore',...args,'--configfile',cfg,'--packages',pkgs],env,'ROUTE_TEST_RESTORE',300000);
    await command(dotnet,['test',...args,'--no-restore','--filter','FullyQualifiedName~Split40RoomRoutingTests','--results-directory',resultDir,'--logger','trx;LogFileName=split-routes.trx'],env,'ROUTE_TEST',240000);
    const trx=await read(join(resultDir,'split-routes.trx'));
    req(/<UnitTestResult\b[^>]*testName="[^"]*Split100IsExactLoopbackOnlyAndExclusive"[^>]*outcome="Passed"/.test(trx)&&/<Counters\b[^>]*failed="0"/.test(trx),'ROUTE_TEST_RECEIPT');
  }
  return {dll:join(out,'Platform.Api.dll'),buildFiles};
}
export const provisionOrdinarySetup=()=>provision(false);
export const provisionSplit40Profile=()=>provision(true);
export const provisionSplit100Profile=()=>provision(true,100);
export const provisionRenewalCheck=()=>provision(true,100,true);
async function provision(profile,size=40,renewalCheck=false){
  const prefix=profile?'ci/split'+size+'-native-load-':'ci/split40-native-setup-',
    workflow=profile?'split'+size+'-native-workload':'split40-native-ordinary-setup';
  const env=process.env,sha=env[size===100?'SPLIT100_INPUT_SHA':'SPLIT40_INPUT_SHA'],re=/^[0-9a-f]{40}$/;
  req(env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_REPOSITORY==='Arthur200014/testing-hosting'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_EVENT_NAME==='push'&&re.test(sha??'')&&env.GITHUB_REF==='refs/heads/'+prefix+sha&&
    process.platform==='linux'&&process.arch==='x64'&&process.getuid()!==0&&userInfo().username==='runner'&&(await read('/etc/os-release')).includes('VERSION_ID="24.04"'),'HOST');
  const base={PATH:'/usr/bin:/bin',LANG:'C',TZ:'UTC'},git=async args=>(await exec('/usr/bin/git',args,{cwd:repo,env:base,timeout:5000})).stdout.trim();
  req(await git(['rev-parse','HEAD'])===sha&&await git(['rev-parse',env.GITHUB_SHA+'^'])===sha&&await git(['status','--porcelain'])==='','SOURCE_PIN');
  req(await git(['diff','--name-status',sha,env.GITHUB_SHA])==='A\t.github/workflows/'+workflow+'.yml','TRIGGER_DELTA');
  if(size===100){req(profile&&env.GITHUB_WORKFLOW_REF===env.GITHUB_REPOSITORY+'/.github/workflows/'+workflow+'.yml@'+env.GITHUB_REF,'WORKFLOW_BINDING');
    req(await git(['rev-parse',sha+':platform/board-prototype/scale07-split100-native-workload.workflow.yml'])===await git(['rev-parse',env.GITHUB_SHA+':.github/workflows/'+workflow+'.yml']),'WORKFLOW_BYTES');}
  for(const p of ['initdb','postgres','psql'])await regular(pg+p);
  req(await privateSplit40EndpointsAbsent([15439,18081,18082]),'FOREIGN_LISTENER');
  const rt=await realpath(env.RUNNER_TEMP);process.umask(0o077);const root=await mkdtemp(join(rt,'s'+size+'-')),identity=await lstat(root);
  req(identity.uid===process.getuid()&&identity.isDirectory()&&(identity.mode&0o077)===0&&dirname(root)===rt,'ROOT');
  const socket=join(root,'s'),data=join(root,'db'),ctl=new AbortController(),owned=[];let profileDriver,postmaster,receipt,stage='BUILD',failure,clean=false,buildMs;
  const abort=()=>ctl.abort(Error('CANCELLED')),timer=setTimeout(abort,(profile?33:18)*60*1000);process.once('SIGINT',abort);process.once('SIGTERM',abort);
  const command=async(exe,args,environment,code,timeout)=>{try{return (await exec(exe,args,{cwd:repo,env:environment,signal:ctl.signal,timeout,maxBuffer:16*1024*1024})).stdout;}
    catch(e){const detail=(String(e.stdout??'')+' '+String(e.stderr??'')).match(/\b(?:NU|MSB|NETSDK|CS)\d{3,5}\b/)?.[0];throw Error(code+(detail?'_'+detail:''));}};
  async function admin(input){
    ctl.signal.throwIfAborted();const child=spawn(pg+'psql',['-X','--no-password','-At','--set=ON_ERROR_STOP=1','-h',socket,'-p',String(port),'-U','runner','-d','postgres'],
      {env:{...base,HOME:root,PGCONNECT_TIMEOUT:'3'},cwd:root,stdio:['pipe','pipe','ignore'],signal:ctl.signal,timeout:10000});
    owned.push(child);let output='';child.stdout.setEncoding('utf8');child.stdout.on('data',x=>{output=(output+x).slice(-8192);});
    const close=new Promise((ok,bad)=>{child.once('error',()=>bad(Error('PG_ADMIN')));child.once('close',(c,s)=>c===0&&!s?ok():bad(Error('PG_ADMIN')));});
    child.stdin.on('error',()=>{});child.stdin.end(input+'\n');await close;return output.trim();
  }
  try{
    const before=Date.now();stage='SDK_PROVISION';
    const dotnet=await installVerifiedPrivateSdk({root,command});stage='BUILD';
    const build=await buildReceipt(root,dotnet,command,size);buildMs=Date.now()-before;
    console.log('SPLIT'+size+'_SETUP_BUILD '+JSON.stringify({sourceSha:sha,buildMs,verifiedAssemblies:Object.keys(build.buildFiles).length}));
    if(profile){stage='BUILD_EDITOR';const {preparePrivateSplit40Driver}=await import('./scale07-split40-native-profile.mjs');
      profileDriver=await preparePrivateSplit40Driver({root,signal:ctl.signal,size,renewalCheck});}
    stage='POSTMASTER';await mkdir(socket,{mode:0o700});await command(pg+'initdb',['-D',data,'--username=runner','--auth-local=peer','--auth-host=scram-sha-256','--no-locale','--encoding=UTF8'],{...base,HOME:root},'PG_INIT',60000);
    ctl.signal.throwIfAborted();postmaster=spawn(pg+'postgres',['-D',data,'-p',String(port),'-c','listen_addresses=127.0.0.1','-c','unix_socket_directories='+socket,'-c','unix_socket_permissions=0700','-c','max_connections=100','-c','superuser_reserved_connections=3','-c','reserved_connections=0','-c','password_encryption=scram-sha-256'],{cwd:root,env:{...base,HOME:root},stdio:'ignore'});owned.push(postmaster);
    await new Promise((ok,bad)=>{postmaster.once('spawn',ok);postmaster.once('error',()=>{postmaster.failed=true;bad(Error('PG_SPAWN'));});});
    let ready=false;for(let i=0;i<100;i++){
      ctl.signal.throwIfAborted();req(live(postmaster),'PG_EXIT_EARLY');if(await exists(join(data,'postmaster.pid'))){
        const f=(await read(join(data,'postmaster.pid'))).split('\n');if(f[7]?.trim()==='ready'){await inspectOwnedSplit40Postmaster(postmaster,data,socket);ready=true;break;}
      }await delay(200,undefined,{signal:ctl.signal});
    }req(ready,'PG_NOT_READY');
    const p=JSON.parse(await admin("SELECT json_build_array(current_setting('data_directory'),current_setting('unix_socket_directories'),current_setting('port'),current_setting('listen_addresses'),current_setting('max_connections'),current_setting('superuser_reserved_connections'),current_setting('reserved_connections'),current_setting('server_version_num'),current_user,current_database(),(SELECT count(*) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type IN ('client backend','walsender')));"));
    req(JSON.stringify(p.slice(0,7))===JSON.stringify([data,socket,'15439','127.0.0.1','100','3','0'])&&Number(p[7])>=160000&&Number(p[7])<170000&&p[8]==='runner'&&p[9]==='postgres'&&p[10]===0,'PG_INITIAL_CENSUS');
    const fixture=createFixture();verifyFixture(fixture);const password=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
    req(/^[a-f0-9]{48}$/.test(password),'FIXTURE_CREDENTIAL');stage='SYNTHETIC_DB';
    await admin("CREATE ROLE platform_tests LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 66 PASSWORD '"+password+"';\nCREATE DATABASE platform_tests OWNER platform_tests CONNECTION LIMIT 67;");
    stage='ORDINARY_SETUP';
    // Explicit, synthetic setup-only cap. Never reuse this ceiling as workload sizing.
    const inputs={size,root,pgData:data,pgSocket:socket,pgChild:postmaster,dotnet,...build,sourceSha:sha,fixture,approvedP:4,signal:ctl.signal};
    if(profile){
      stage='INTEGRATED_PROFILE';
      const {runOwnedIntegratedSplit40Setup}=await import('./scale07-split40-native-setup.mjs');
      receipt=await runOwnedIntegratedSplit40Setup(inputs,profileDriver);
      req(receipt.workload?.status==='AB_LOAD_RETURNED_AND_DRAINED'&&receipt.workload.census?.remaining===0&&
        receipt.workload.load?.status===(renewalCheck?'RENEWAL_DIAGNOSTIC_COMPLETE_AWAITING_HOST_DRAIN':'SPLIT'+size+'_CLIENT_PROFILE_COMPLETE_AWAITING_HOST_DRAIN')&&
        receipt.workload.load.participants===size&&receipt.workload.load.browserParticipants===8&&receipt.workload.load.protocolParticipants===size-8&&receipt.workload.load.rooms===size/4&&receipt.workload.load.peakParticipants===size&&receipt.workload.load.counts.denied===size/2&&
        (renewalCheck?receipt.workload.load.counts.commits===50&&receipt.workload.load.renewalEvidence?.wave?.renew===92&&receipt.workload.load.renewalEvidence?.wave?.opened===276&&receipt.workload.load.counts.rejoins===0:receipt.workload.load.counts.rejoins===size/4),'LOAD_RECEIPT');
    }else receipt=await runOwnedOrdinarySetup(inputs);
  }catch(e){failure={stage,code:/^[A-Z][A-Z_0-9]{0,80}$/.test(e?.message)?e.message:'STAGE_FAILED'};}
  finally{
    try{
      for(const child of owned.toReversed())if(live(child)&&child!==postmaster)await terminateOwned(child,owned,'cleanup');
      if(postmaster){const end=await terminateOwned(postmaster,owned,'cleanup','SIGINT');req(end.clean&&!end.fallback&&end.gone,'POSTMASTER_CLEANUP');}
      req(owned.every(c=>!live(c))&&await privateSplit40EndpointsAbsent([15439,18081,18082])&&!(await exists(join(data,'postmaster.pid')))&&!(await exists(join(socket,'.s.PGSQL.15439'))),'CLUSTER_REMAINS');
      clean=true;
    }catch{failure={stage:'CLEANUP',code:'PROCESS_OR_LISTENER_REMAINS',prior:failure??null};}
    // Never remove storage under a live/unverified process; if ownership is uncertain, fail and let the disposable VM expire.
    if(clean){try{const f=await lstat(root);req(await realpath(root)===root&&f.dev===identity.dev&&f.ino===identity.ino&&f.uid===identity.uid&&f.isDirectory(),'ROOT_CHANGED');
      await rm(root,{recursive:true});req(!(await exists(root)),'ROOT_REMAINS');}catch{clean=false;failure={stage:'CLEANUP',code:'DIRECTORY_CLEANUP_FAILED',prior:failure??null};}}
    clearTimeout(timer);process.removeListener('SIGINT',abort);process.removeListener('SIGTERM',abort);
  }
  if(failure||!clean||!receipt){console.log((profile?'SPLIT'+size+'_PROFILE_RESULT ':'SPLIT40_SETUP_RESULT ')+JSON.stringify({status:'FAILED',failure,cleanup:clean,profile:profile?'NOT_ACCEPTED':'NOT_RUN'}));throw Error('NATIVE_SETUP_FAILED');}
  if(profile){console.log((renewalCheck?'RENEWAL_DIAGNOSTIC_RESULT ':'SPLIT'+size+'_PROFILE_RESULT ')+JSON.stringify({...receipt,status:renewalCheck?'PASS_ISOLATED_RENEWAL_DIAGNOSTIC':'PASS_INTEGRATED_NATIVE_SPLIT'+size,sourceSha:sha,buildMs,cleanup:true,production:'NOT_RUN'}));return;}
  console.log('SPLIT40_SETUP_RESULT '+JSON.stringify({...receipt,status:'PASS_NATIVE_ORDINARY_SETUP_ONLY',buildMs,approvedSetupPoolMax:4,conservativePlannedCeiling:10,cleanup:true}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const exact=process.argv.slice(2);
  if(exact.length>1||exact.length===1&&!['--integrated-load','--integrated-load-100','--renewal-check'].includes(exact[0]))throw Error('UNEXPECTED_ARGUMENT');
  (exact[0]==='--renewal-check'?provisionRenewalCheck():exact[0]==='--integrated-load-100'?provisionSplit100Profile():exact.length?provisionSplit40Profile():provisionOrdinarySetup()).catch(e=>{console.error(/^[A-Z][A-Z0-9_]{0,80}$/.test(e?.message)?e.message:'NATIVE_SETUP_FAILED');process.exitCode=1;});
}
