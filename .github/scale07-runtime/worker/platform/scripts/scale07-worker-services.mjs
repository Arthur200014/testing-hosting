// Private, synthetic SCALE-07 worker. Library only. A JSON/config argument
// never grants a right to open a service: the independent job issuer is mandatory.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,lstat,readdir,realpath} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,isAbsolute} from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {verifyFixture} from './scale07-two-instance-offline.mjs';
import {browserPolicy,editorProbe,endpoints,tcpParameters,dbObservation,bindingSql} from './scale07-endpoint-policy.mjs';
import {socketRoleProbe} from '../board-prototype/scale07-socket-roles.mjs';

const board=fileURLToPath(new URL('../board-prototype',import.meta.url));
const root=join(board,'editor'), SITE='http://127.0.0.1:8768';
const sourceRequire=createRequire(pathToFileURL(join(board,'package.json')));
const need=x=>{if(!x)throw Error('WORKER_INPUT_UNPROVEN');};
const frozen=o=>Object.freeze(o);
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const exact=(s)=>typeof s==='string'&&guid.test(s)&&s!=='00000000-0000-0000-0000-000000000000';
const used=new WeakSet();
function spec(fixture,seed){
  const check=verifyFixture(fixture),env=fixture.compose.services.db.environment;
  need(check.runtimeAdmission==='BLOCKED'&&seed.project===fixture.compose.name&&seed.mapRevision===check.topology.mapRevision
    &&same(seed.rooms.map(({workspace,board,owner})=>({workspace,board,owner})),[...fixture.rooms].sort((a,b)=>a.owner.localeCompare(b.owner))));
  for(const owner of ['a','b'])endpoints(seed,owner,'teacher');
  const w=seed.workspace,p=seed.program,t=seed.teacherBootstrap;
  need(exact(w.id)&&exact(p.id)&&w.id!==p.id&&same(w,{id:w.id,slug:seed.project,isActive:true})&&
    same(p,{id:p.id,workspaceId:w.id,code:'TEST-MATH',displayName:'Synthetic SCALE-07',isActive:true})&&
    same(t,{workspace:w.slug,email:w.slug+'@example.invalid',password:t.password})&&/^[a-f0-9]{48}$/.test(t.password)
    &&t.password!==env.POSTGRES_PASSWORD&&Object.isFrozen(seed)&&Object.isFrozen(t)&&Object.isFrozen(w)&&Object.isFrozen(p));
  return 'postgresql://platform_tests:'+env.POSTGRES_PASSWORD+'@127.0.0.1:15439/platform_tests';
}
const ident='SELECT current_user AS role,current_database() AS db,inet_server_port() AS port,'+
 ' (SELECT count(*)::int FROM platform."Workspaces") AS w,(SELECT count(*)::int FROM platform."Programs") AS p,'+
 ' (SELECT count(*)::int FROM platform."TeacherUsers") AS u,(SELECT count(*)::int FROM platform."WorkspaceMemberships") AS m';
const binding='SELECT w."Id" AS workspace,w."Slug" AS slug,p."Id" AS program,u."Email" AS email '+
 'FROM platform."Workspaces" w JOIN platform."Programs" p ON p."WorkspaceId"=w."Id" AND p."IsActive" '+
 'JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id" AND m."IsActive" AND m."Role"=\'owner\' '+
 'JOIN platform."TeacherUsers" u ON u."Id"=m."TeacherUserId" AND u."IsActive" AND u."PasswordHash" IS NOT NULL '+
 'WHERE w."IsActive" AND p."Code"=$1 AND p."DisplayName"=$2';
async function seedOrVerify(uri,seed,verify,check){
  const {Client}=sourceRequire('pg');
  const db=new Client({connectionString:uri,ssl:false,application_name:'tas-scale07-ephemeral-seed',
    connectionTimeoutMillis:4000,statement_timeout:5000,query_timeout:6000,lock_timeout:2000});
  let transaction=false,failed=false;
  db.on('error',()=>{failed=true;});
  try{
    await check();await db.connect();await check();
    await db.query(verify?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN ISOLATION LEVEL SERIALIZABLE');
    transaction=true;
    const n=verify?1:0,w=seed.workspace,p=seed.program;
    need(same((await db.query(ident)).rows,[{role:'platform_tests',db:'platform_tests',port:5432,w:n,p:n,u:n,m:n}]));
    await check();
    if(verify){
      const res=await db.query(binding,[p.code,p.displayName]);
      need(same(res.rows,[{workspace:w.id,slug:w.slug,program:p.id,email:seed.teacherBootstrap.email}]));
    }else{
      need((await db.query('INSERT INTO platform."Workspaces" ("Id","Slug","IsActive","CreatedAt") VALUES ($1,$2,true,NOW())',[w.id,w.slug])).rowCount===1);
      need((await db.query('INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") VALUES ($1,$2,$3,$4,true,NOW())',[p.id,w.id,p.code,p.displayName])).rowCount===1);
    }
    await check();need(!failed);await db.query('COMMIT');transaction=false;
  }finally{
    try{if(transaction)await db.query('ROLLBACK');}finally{await db.end();}
  }
  need(!failed);await check();
}
// Build the ordinary disposable editor, not the hosted artifact. No deploy,
// Vite config load, user plugin, dev server, new install or frontend disk output.
export async function buildEditorInventory(){
  const environment={...process.env};
  need(!Object.hasOwn(environment,'NODE_ENV'));
  need(await realpath(board)===board&&await realpath(root)===root);
  const bytes=async p=>{const s=await lstat(p);need(s.isFile()&&s.size>0&&s.size<=12*1024*1024&&await realpath(p)===p);return readFile(p);};
  const signal=await bytes(join(root,'signalr-transport.mjs')),route=await bytes(join(root,'room-route.mjs'));
  const probe=editorProbe(root,signal.toString(),route.toString(),socketRoleProbe);
  const nn=join(board,'node_modules'),font=join(nn,'@fontsource/arimo/files/arimo-latin-400-normal.woff2');
  const vite=await import(pathToFileURL(join(nn,'vite/dist/node/index.js')));
  const esbuild=sourceRequire('esbuild');
  const assets=new Map();let total=0;
  function put(path,data){
    need(/^\/[a-zA-Z0-9_./-]*$/.test(path)&&!path.includes('..')&&!path.includes('//')&&
      (path==='/'||/^\/(?:assets|excalidraw-assets)\/.+\.(?:js|css|woff2)$/.test(path)||/^\/(?:THIRD_PARTY|FONT)_NOTICES\.txt$/.test(path))&&!assets.has(path));
    const b=Buffer.from(data);total+=b.length;
    need(b.length>0&&b.length<12*1024*1024&&assets.size<512&&total<32*1024*1024);
    assets.set(path,b);
  }
  let output;
  try{
    const b=await vite.build({root,base:'./',mode:'production',configFile:false,envFile:false,publicDir:false,logLevel:'silent',
      plugins:[probe.plugin,{name:'reviewed-local-font',enforce:'pre',resolveId(id){if(/LiberationSans-Regular\.woff2(?:\?url)?$/.test(id))return font;}}],
      build:{write:false,emptyOutDir:false,copyPublicDir:false,sourcemap:false}});
    probe.finish();output=b.output;
  }finally{
    try{await esbuild.stop();}
    finally{
      // Vite's production build sets NODE_ENV. No other change is allowed.
      need(process.env.NODE_ENV==='production');
      delete process.env.NODE_ENV;
      need(same({...process.env},environment));
    }
  }
  for(const x of output)put(x.fileName==='index.html'?'/':'/'+x.fileName,x.type==='chunk'?x.code:x.source);
  const graph=output.flatMap(o=>o.type==='chunk'?Object.keys(o.modules):[]);
  need(graph.filter(n=>n===root+'/signalr-transport.mjs').length===1&&graph.includes(root+'/room-route.mjs')
    &&assets.get('/')?.includes('src="./assets/')&&output.some(o=>o.type==='chunk'&&o.code.includes('__S07_SOCKET_ROLES')));
  const dir=join(nn,'@excalidraw/excalidraw/dist/prod/fonts');
  need(await realpath(dir)===dir);
  for(const family of await readdir(dir,{withFileTypes:true})){
    need(family.isDirectory()&&/^[a-zA-Z0-9_-]+$/.test(family.name));
    for(const f of await readdir(join(dir,family.name),{withFileTypes:true})){
      need(f.isFile()&&/^[-a-zA-Z0-9._]+\.woff2$/.test(f.name));
      const rel=family.name+'/'+f.name;
      put('/excalidraw-assets/fonts/'+rel,await bytes(rel==='Liberation/LiberationSans-Regular.woff2'?font:join(dir,rel)));
    }
  }
  for(const name of ['THIRD_PARTY_NOTICES.txt','FONT_NOTICES.txt'])put('/'+name,await bytes(join(board,name)));
  need(assets.has('/excalidraw-assets/fonts/Liberation/LiberationSans-Regular.woff2'));
  return frozen({assets,digest:inventoryHash(assets)});
}

function inventoryHash(assets){
  need(assets instanceof Map&&assets.size===363);
  const hash=createHash('sha256');let n=0,woff=0;
  for(const name of [...assets.keys()].sort()){
    need(typeof name==='string'&&!name.includes('..')&&!name.includes('//')&&
      (name==='/'||/^\/(?:assets|excalidraw-assets)\/[-a-zA-Z0-9._/]+\.(?:js|css|woff2)$/.test(name)||/^\/(?:THIRD_PARTY|FONT)_NOTICES\.txt$/.test(name)));
    const b=assets.get(name);
    need(Buffer.isBuffer(b)&&b.length>0&&b.length<12*1024*1024&&(n+=b.length)<32*1024*1024);
    if(name.startsWith('/excalidraw-assets/fonts/')&&name.endsWith('.woff2'))woff++;
    hash.update(name+'\0'+b.length+'\0').update(b);
  }
  need(woff===234&&assets.has('/')&&assets.has('/excalidraw-assets/fonts/Liberation/LiberationSans-Regular.woff2')
    &&[...assets].some(([name,b])=>name.endsWith('.js')&&b.includes('__S07_SOCKET_ROLES')));
  return hash.digest('hex');
}
function browserEnv(){
  const env={PATH:'/usr/bin:/bin',LANG:'C.UTF-8',TZ:'UTC',CI:'1'};
  for(const k of ['HOME','TMPDIR','PLAYWRIGHT_BROWSERS_PATH']){
    const p=process.env[k];
    need(typeof p==='string'&&isAbsolute(p)&&!p.includes('..')&&p!=='/'&&p!=='/tmp');
    env[k]=p;
  }
  return env;
}
// Only the authenticated worker may call openServices. Nothing on the wire
// authorizes opening a connection, even if a look-alike fixture is well-formed.
export function openServices({fixture,seed,assertOwnedScope,privateRuntime}){
  const uri=spec(fixture,seed),snapshot=structuredClone(fixture);
  need(typeof assertOwnedScope==='function'&&privateRuntime&&typeof privateRuntime==='object'&&!used.has(seed));
  used.add(seed);
  let busy=false,closed=false,failed=false,phase='fresh',journal,site,browser,assets;
  const pages=new Map(),contexts=new Set(),perPage=new Map(),pending=new Set();
  const fail=()=>{failed=true;};
  async function check(){
    need(!closed&&!failed&&busy&&same(snapshot,fixture)&&process.getuid()>0&&process.geteuid()===process.getuid());
    need(!Object.keys(process.env).some(k=>/^(?:PG|DOCKER|GITHUB_|ACTIONS_|CI_JOB_|NODE_PATH|NODE_OPTIONS|DEBUG|PWDEBUG|LD_PRELOAD|HTTPS?_PROXY|ALL_PROXY|DB_CONNECTION|DATABASE_URL|VITE_)/i.test(k)));
    const {assertPrivateWorker}=await import('./scale07-private-admission.mjs');
    need(await assertPrivateWorker(fixture,seed,privateRuntime)===true&&await assertOwnedScope()!==false&&!closed&&!failed&&same(snapshot,fixture));
  }
  async function run(expected,next,op){
    if(closed||failed||busy||phase!==expected){fail();throw Error('WORKER_SEQUENCE');}
    busy=true;
    try{
      await check();const result=await op();await check();phase=next;return result;
    }catch{fail();throw Error('WORKER_SERVICE_UNPROVEN');}
    finally{busy=false;}
  }
  // Precondition: approved migration finished on the same empty, disposable
  // DB. No observer overlaps the seeding client. One authorized CLI at a
  // time; never create a second web app/teacher or implement password hashes.
  async function bootstrap(){
    return run('fresh','seeded',async()=>{
      await seedOrVerify(uri,seed,false,check);
      const admin=await privateRuntime.bootstrapTeacher(seed);
      need(same(admin,{exitCode:0,stopped:true,bootstrapOnly:true}));
      await check();await seedOrVerify(uri,seed,true,check);
    });
  }
  async function openJournal(){
    return run('seeded','journal',async()=>{
      const pg=await import('../board-prototype/postgres.mjs');
      // Restore the exact seven-key ambient environment before each
      // independent scope/parent check. Never expose the temporary switch
      // to Chrome, the supervisor channel, or the CLI role.
      async function fixtureCall(fn){
        need(!Object.hasOwn(process.env,'TAS_SIGNALR_RT02_TEST_ONLY'));
        process.env.TAS_SIGNALR_RT02_TEST_ONLY='1';
        try{return await fn();}finally{delete process.env.TAS_SIGNALR_RT02_TEST_ONLY;}
      }
      const init=await fixtureCall(()=>pg.openSignalRCompatibilityFixture(uri));
      await init.close();await check();
      await fixtureCall(()=>pg.switchSignalRFixtureWriter(uri,'socketio','signalr'));
      await check();journal=await fixtureCall(()=>pg.openSignalRCompatibilityFixture(uri));
    });
  }
  // Post-psql, one already-budgeted observer. A single fixed read-only
  // statement, no pool and no caller-provided SQL, port, user or database.
  // IPs are evidence ONLY, never destinations. Close even on ambiguous replies.
  async function tcpBinding(observed){
    return run('journal','bound',async()=>{
      const ips=frozen(structuredClone(observed)),params=tcpParameters(ips);
      const {Client}=sourceRequire('pg');
      const db=new Client({connectionString:uri,ssl:false,application_name:'tas-scale07-owner-scope',
        options:'-c default_transaction_read_only=on -c search_path=pg_catalog',
        connectionTimeoutMillis:3000,statement_timeout:2000,query_timeout:2500,lock_timeout:1000});
      need(db.host==='127.0.0.1'&&db.port===15439&&db.user==='platform_tests'&&
        db.database==='platform_tests'&&db.ssl===false&&journal);
      db.on('error',fail);
      const socket=db.connection.stream;
      function peer(){
        need(db.connection.stream===socket&&!socket.destroyed&&socket.remoteAddress==='127.0.0.1'
          &&socket.localAddress==='127.0.0.1'&&socket.remotePort===15439&&!failed);
      }
      try{
        await check();await db.connect();await check();peer();
        const result=await db.query(bindingSql,params);
        peer();await check();
        need(result.command==='SELECT'&&result.rowCount===1&&result.rows?.length===1);
        dbObservation(ips,result.rows[0]);
      }finally{await db.end();}
      need(socket.destroyed&&!failed&&same(ips,observed));
      return true;
    });
  }
  async function read(scope,after,limit){
    return run('site','site',async()=>{
      need(seed.rooms.some(r=>same(scope,{workspace:r.workspace,board:r.board}))&&
        Number.isSafeInteger(after)&&after>=0&&after<=10000&&limit===8);
      return journal.read(scope,after,limit);
    });
  }
  function respond(req,res){
    try{
      need(!closed&&!failed&&req.method==='GET'&&req.headers.host==='127.0.0.1:8768'&&req.socket.remoteAddress==='127.0.0.1'
        &&req.socket.localAddress==='127.0.0.1'&&req.socket.localPort===8768&&!req.headers['transfer-encoding']
        &&!req.headers['content-length']&&assets.has(req.url));
      const key=req.headers['x-s07-scope'],doc=req.url==='/';
      if(doc){
        const p=perPage.get(key);need(p&&!p.delivered&&p.navigating);
        p.delivered=true;perPage.delete(key);res.setHeader('content-security-policy',p.policy.csp);
      }else need(!key);
      const type=doc?'text/html; charset=utf-8':req.url.endsWith('.js')?'text/javascript; charset=utf-8':
        req.url.endsWith('.css')?'text/css; charset=utf-8':req.url.endsWith('.woff2')?'font/woff2':'text/plain; charset=utf-8';
      const b=assets.get(req.url);
      res.writeHead(200,{'content-type':type,'content-length':b.length,'cache-control':'no-store',
        'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(b);
    }catch{fail();res.destroy();}
  }
  async function witnessed(){
    need(site?.listening&&browser?.isConnected()&&browser.contexts().length===contexts.size&&
      await privateRuntime.assertBrowser(frozen({site,browser}))===true);
  }
  async function openSite(){
    return run('bound','site',async()=>{
      // The pinned owner builds once BEFORE daemon admission, transfers only
      // its own immutable local bytes and binds the digest to this exact lease.
      const bundle=await privateRuntime.takeEditor();
      need(inventoryHash(bundle.assets)===bundle.digest);
      assets=new Map([...bundle.assets].map(([n,b])=>[n,Buffer.from(b)]));
      need(inventoryHash(assets)===bundle.digest);
      await check();
      site=createServer({maxHeaderSize:16384,headersTimeout:5000,requestTimeout:10000},respond);
      site.on('clientError',(_,s)=>{if(!closed)fail();s.destroy();});
      site.on('upgrade',(_,s)=>{fail();s.destroy();});
      await new Promise((ok,bad)=>{site.once('error',bad);site.listen({host:'127.0.0.1',port:8768,exclusive:true},ok);});
      site.on('error',fail);
      need(same(site.address(),{address:'127.0.0.1',family:'IPv4',port:8768}));
      const {chromium}=sourceRequire('playwright');
      const env=browserEnv();
      browser=await chromium.launch({headless:true,chromiumSandbox:true,env,timeout:30000,
        handleSIGINT:false,handleSIGTERM:false,handleSIGHUP:false});
      browser.on('disconnected',()=>{if(!closed)fail();});await witnessed();
    });
  }
  function routePolicy(p,route){
    const req=route.request(),url=req.url(),kind=req.resourceType();
    need(!failed&&!closed&&!req.redirectedFrom()&&p.policy.http(req.method(),url)&&req.frame()===p.page.mainFrame());
    if(url===SITE+'/'){
      need(p.navigating&&!p.dispatched&&kind==='document'&&req.isNavigationRequest());
      p.dispatched=true;
      return route.continue({headers:{...req.headers(),'x-s07-scope':p.key}});
    }
    need(p.delivered&&kind!=='document'&&!req.isNavigationRequest()&&!req.headers()['x-s07-scope']);
    return route.continue();
  }
  async function newPage(options){
    return run('site','site',async()=>{
      await witnessed();
      const n=pages.size,r=seed.rooms[Math.floor(n/2)],role=['teacher','student'][n%2];
      need(n<4&&same(options,{owner:r.owner,role,boardId:r.boardId,origin:r.origin}));
      const policy=browserPolicy(seed,r.owner,role,[...assets.keys()].map(x=>SITE+x));
      const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:840},
        ignoreHTTPSErrors:false,bypassCSP:false});
      contexts.add(ctx);let created=0;
      ctx.on('page',()=>{if(++created!==1)fail();});
      const p={policy,key:randomBytes(20).toString('hex')};
      await ctx.route('**/*',route=>{
        const task=Promise.resolve().then(()=>routePolicy(p,route)).catch(async()=>{
          if(!closed)fail();try{await route.abort('blockedbyclient');}catch{}
        });
        pending.add(task);void task.finally(()=>pending.delete(task));return task;
      });
      const page=await ctx.newPage();
      need(page.url()==='about:blank'&&ctx.pages().length===1&&created===1);
      p.page=page;pages.set(page,p);perPage.set(p.key,p);
      page.on('websocket',ws=>{if(!policy.socket(ws.url()))fail();});
      page.on('response',resp=>{const code=resp.status();if(code>=300&&code<400)fail();});
      page.on('framenavigated',frame=>{if(frame!==page.mainFrame()||frame.url()!==SITE+'/')fail();});
      page.on('popup',fail);page.on('download',fail);page.on('crash',fail);
      page.on('close',()=>{if(!closed)fail();});
      await witnessed();return page;
    });
  }
  async function navigate(page){
    return run('site','site',async()=>{
      await witnessed();
      const p=pages.get(page);
      need(p&&!p.navigating&&!p.done&&page.url()==='about:blank'&&pages.size===4);
      p.navigating=true;
      const response=await page.goto(SITE+'/',{waitUntil:'domcontentloaded',timeout:20000});
      need(p.dispatched&&p.delivered&&response?.status()===200&&!response.request().redirectedFrom()&&
        response.headers()['content-security-policy']===p.policy.csp&&page.url()===SITE+'/'&&page.frames().length===1);
      p.navigating=false;p.done=true;
      await witnessed();
    });
  }
  async function close(){
    need(!closed&&!busy);closed=true;
    let clean=true;
    const teardown=async f=>{try{await f();}catch{clean=false;}};
    for(const c of contexts)await teardown(async()=>{await c.close();need(!c.pages().length);});
    await teardown(async()=>{await Promise.all([...pending]);need(!pending.size);});
    if(browser)await teardown(async()=>{await browser.close();need(!browser.isConnected());});
    if(site?.listening)await teardown(async()=>{
      await new Promise((ok,bad)=>{site.close(e=>e?bad(e):ok());site.closeAllConnections();});need(!site.listening);
    });
    if(journal)await teardown(()=>journal.close());
    contexts.clear();pages.clear();perPage.clear();assets?.clear();
    need(clean&&!failed);return true;
  }
  return frozen({bootstrap,openJournal,tcpBinding,read,openSite,newPage,navigate,close});
}
