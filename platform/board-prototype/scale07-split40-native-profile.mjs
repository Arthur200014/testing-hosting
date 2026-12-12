// Single disposable native profile, no action on import. Site preparation happens
// BEFORE the DB child starts; journal creation/ordinary identities occur only
// after their respective same-generation gates. No Docker or external service.
import {mkdir,cp,readFile,writeFile,realpath} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {splitShape} from './scale07-split40-contract.mjs';
import {runSplit40AB} from './scale07-split40-native-ab.mjs';
import {instrumentSplit40Editor} from './scale07-split40-editor-probe.mjs';
import {runNativeSplit40Load} from './scale07-split40-native-load.mjs';
const exec=promisify(execFile),here=dirname(fileURLToPath(import.meta.url)),origin='http://127.0.0.1:8768';
const need=(v,c)=>{if(!v)throw Error(c);};
const compact=s=>s?.replaceAll('-','');
async function freeSite(){
 const s=createServer();await new Promise((ok,bad)=>{s.once('error',()=>bad(Error('LOAD_SITE_OCCUPIED')));s.listen(8768,'127.0.0.1',()=>s.close(e=>e?bad(Error('LOAD_SITE_CHECK')):ok()));});
}
export async function preparePrivateSplit40Driver({root,signal,size=40,renewalCheck=false}){
 splitShape(size);
 await freeSite();const parent=join(root,'board-client'),work=join(parent,'board-prototype'),home=join(root,'home'),browsers=join(root,'browsers');
 await mkdir(work,{recursive:true,mode:0o700});
 for(const f of ['package.json','package-lock.json','postgres.mjs','files.mjs','editor','vite.config.mjs','THIRD_PARTY_NOTICES.txt','FONT_NOTICES.txt'])
   await cp(join(here,f),join(work,f),{recursive:f==='editor'});
 const preview=join(work,'editor/transient-preview.mjs');
 await writeFile(preview,instrumentSplit40Editor(await readFile(preview,'utf8')));
 await cp(join(here,'../lesson-board-ui.mjs'),join(parent,'lesson-board-ui.mjs'));
 const lock=JSON.parse(await readFile(join(work,'package-lock.json'),'utf8'));
 need(lock.lockfileVersion===3&&Object.entries(lock.packages).every(([k,v])=>!k||(
   v.resolved?.startsWith('https://registry.npmjs.org/')&&/^sha512-[A-Za-z0-9+/]+=*$/.test(v.integrity??''))),'LOAD_LOCK');
 const npm=await realpath((await exec('/usr/bin/which',['npm'],{env:{PATH:process.env.PATH}})).stdout.trim());
 const env={PATH:dirname(process.execPath)+':/usr/bin:/bin',HOME:home,LANG:'C.UTF-8',TZ:'UTC',CI:'1',
   npm_config_cache:join(root,'npm-cache'),PLAYWRIGHT_BROWSERS_PATH:browsers};
 async function command(exe,args,code){try{await exec(exe,args,{cwd:work,env,signal,timeout:360000,maxBuffer:8*1024*1024});}
   catch(e){const detail=String(e.stderr??'').match(/\b(?:ERESOLVE|EBADENGINE|ENOTFOUND|EINTEGRITY)\b/)?.[0];throw Error(code+(detail?'_'+detail:''));}}
 await command(process.execPath,[npm,'ci','--no-audit','--no-fund','--ignore-scripts','--legacy-peer-deps','--registry=https://registry.npmjs.org'],'LOAD_NPM');
 const requires=createRequire(pathToFileURL(join(work,'package.json')));
 const viteCli=join(work,'node_modules/vite/bin/vite.js'),pwCli=join(work,'node_modules/playwright/cli.js');
 await command(process.execPath,[viteCli,'build','--logLevel','error'],'LOAD_EDITOR_BUILD');
 await command(process.execPath,[pwCli,'install','--only-shell','chromium'],'LOAD_BROWSER_INSTALL');
 // Point Playwright's own lookup at the reviewed downloaded headless-shell tree
 // before importing Playwright. These variables are scoped to this disposable process.
 process.env.PLAYWRIGHT_BROWSERS_PATH=browsers;
 const {chromium}=requires('playwright'), journal=await import(pathToFileURL(join(work,'postgres.mjs')));
 const vite=await import(pathToFileURL(join(work,'node_modules/vite/dist/node/index.js')));
 const prepared=new WeakSet();let used=false;
 async function prepareJournal({launchBase,signal}){
   signal.throwIfAborted();need(!used&&launchBase.privateRoot===root,'LOAD_JOURNAL_BINDING');
   const pass=launchBase.fixture?.compose?.services?.db?.environment?.POSTGRES_PASSWORD;
   need(/^[a-f0-9]{48}$/.test(pass),'LOAD_JOURNAL_BINDING');
   const uri='postgres://platform_tests:'+pass+'@127.0.0.1:15439/platform_tests';
   const old=process.env.TAS_SIGNALR_RT02_TEST_ONLY;
   try{process.env.TAS_SIGNALR_RT02_TEST_ONLY='1';const handle=await journal.openSignalRCompatibilityFixture(uri);
     await handle.close();await journal.switchSignalRFixtureWriter(uri,'socketio','signalr');prepared.add(launchBase.fixture);}
   finally{if(old===undefined)delete process.env.TAS_SIGNALR_RT02_TEST_ONLY;else process.env.TAS_SIGNALR_RT02_TEST_ONLY=old;}
 }
 async function afterSeed(args){
   need(!used&&args.size===size&&args.launchBase.privateRoot===root&&prepared.has(args.launchBase.fixture),'LOAD_SEED_BINDING');used=true;
   return runSplit40AB({...args,load:async({checkLive,revision,signal,origins})=>{
     const sessions=await authenticateActors({...args,checkLive,signal,origins});signal.throwIfAborted();
     await freeSite();let site,browser;
     try{
       const cwd=process.cwd();process.chdir(work);
       try{site=await vite.preview({configFile:join(work,'vite.config.mjs'),logLevel:'error',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}
       finally{process.chdir(cwd);}
       const addr=site.httpServer.address();need(addr?.port===8768&&addr.address==='127.0.0.1','LOAD_SITE_BINDING');
       browser=await chromium.launch({headless:true,env,timeout:45000});
       const result=await runNativeSplit40Load({size,roster:args.roster,lessons:args.lessons,revision,sessionFor:sessions,checkLive,
         siteOrigin:origin,chromium:browser,signal,renewalCheck});
       need(result.status===(renewalCheck?'RENEWAL_DIAGNOSTIC_COMPLETE_AWAITING_HOST_DRAIN':'SPLIT'+size+'_CLIENT_PROFILE_COMPLETE_AWAITING_HOST_DRAIN')&&result.participants===size,'LOAD_CLIENT_RECEIPT');return result;
     }finally{
       try{if(browser){await browser.close();need(!browser.isConnected(),'LOAD_BROWSER_REMAINS');}}
       finally{if(site?.httpServer){await new Promise((ok,bad)=>{site.httpServer.close(e=>e?bad(Error('LOAD_SITE_CLOSE')):ok());site.httpServer.closeAllConnections();});await freeSite();}}
     }
   }});
 }
 return {prepareJournal,afterSeed};
}

// Split40: default five slots/minute. Split100: existing isolated RT03 fixture admission,
// 100 per minute; 800ms spacing is below that ceiling. One priming sequence per owner.
// No new identity, permission, persistent session, changed TTL, or retry on 401/429.
async function authenticateActors({roster,teachers,privateStudentLogin,checkLive,signal,origins,size=40}){
 const shape=splitShape(size);
 const tokens=new Map(),claimed=new Set();
 const sides=['north','south'];
 async function prime(side,sideNo){
   const url=origins[sideNo?'b':'a'],actor=teachers[side];need(actor.slug==='tas-calendar-'+side,'LOAD_ACCOUNT_SCOPE');
   const rows=roster.filter(r=>shape.roster[r.index]?.side===side).sort((a,b)=>a.index-b.index);
   const participants=rows.flatMap(r=>r.members.map(m=>({...m,workspace:r.workspace}))).sort((a,b)=>a.slot-b.slot);
   let count=0;
   for(const p of participants){
     signal.throwIfAborted();
     const teacher=p.role==='teacher';let body;
     if(teacher)body={workspace:actor.slug,email:actor.email,password:actor.password};
     else{if(size===100&&count)await delay(800,undefined,{signal});else if(size===40&&count&&count%5===0)await delay(60100,undefined,{signal});count++;
       const login=privateStudentLogin(p.slot);need(login?.workspace===actor.slug&&/^[A-F0-9]{32}$/.test(login.code),'LOAD_ACCOUNT_SCOPE');body=login;}
     const res=await fetch(url+'/api/v1/'+p.role+'-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
       redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
     if(res.status!==200){await res.body?.cancel();throw Error('LOAD_SESSION_HTTP_'+res.status);}
     const j=await res.json();need(j?.tokenType==='Bearer'&&typeof j.accessToken==='string'&&j.accessToken.length<=8192,'LOAD_TOKEN');
     const c=JSON.parse(Buffer.from(j.accessToken.split('.')[1],'base64url'));
     need(compact(c.sub)===p.subject&&compact(c.membership_id)===p.membership&&compact(c.workspace_id)===p.workspace&&c.role===p.role&&
       Number.isSafeInteger(c.exp)&&!tokens.has(p.slot)&&!claimed.has(p.subject),'LOAD_TOKEN_BINDING');
     claimed.add(p.subject);tokens.set(p.slot,{token:j.accessToken,expires:c.exp*1000});
   }
   need(rows.length===(sideNo?shape.profile.rooms-shape.north:shape.north)&&count===rows.length*4-1,'LOAD_PUPIL_COUNT');
 }
 await checkLive();
 const primeCtl=new AbortController();const parentSignal=signal;signal=AbortSignal.any([parentSignal,primeCtl.signal]);
 const settled=await Promise.allSettled(sides.map((s,i)=>prime(s,i).catch(e=>{primeCtl.abort(e);throw e;})));
 const fail=settled.find(s=>s.status==='rejected');if(fail)throw fail.reason;
 await checkLive();need(tokens.size===size&&[...tokens.values()].every(t=>t.expires-Date.now()>=360000),'LOAD_TTL_RUNWAY');
 return async(slot,min=30000,localSignal)=>{signal.throwIfAborted();localSignal?.throwIfAborted();const t=tokens.get(slot);
   need(t&&Number.isFinite(min)&&t.expires-Date.now()>min,'LOAD_TTL_HEADROOM');return t.token;};
}
