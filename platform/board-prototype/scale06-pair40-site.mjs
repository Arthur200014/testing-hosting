// Private Vite + Chromium from the pinned RT-02 editor and lock. No external
// destinations in the browser, no checkout writes, no persistent npm profile.
import {mkdir,cp,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';

const exec=promisify(execFile),here=dirname(fileURLToPath(import.meta.url));
const need=v=>{if(!v)throw Error('PAIR_SITE');};
async function free(){
  const s=createServer();
  await new Promise((ok,bad)=>{s.once('error',bad);s.listen(8768,'127.0.0.1',()=>s.close(e=>e?bad(e):ok()));});
}

export function createPairSite(){
  let root,site,browser,journal,env,prepared=false;
  async function prepare(signal){
    signal.throwIfAborted();need(!root);await free();
    root=await mkdtemp(join(process.env.RUNNER_TEMP,'pair-site-'));
    const work=join(root,'board-prototype');
    await mkdir(work,{mode:0o700});
    for(const f of ['package.json','package-lock.json','postgres.mjs','files.mjs','editor','vite.config.mjs','THIRD_PARTY_NOTICES.txt','FONT_NOTICES.txt'])
      await cp(join(here,f),join(work,f),{recursive:f==='editor'});
    await cp(join(here,'../lesson-board-ui.mjs'),join(root,'lesson-board-ui.mjs'));
    const lock=JSON.parse(await readFile(join(work,'package-lock.json'),'utf8'));
    need(lock.lockfileVersion===3&&Object.entries(lock.packages).every(([k,v])=>!k||(
      v.resolved?.startsWith('https://registry.npmjs.org/')&&/^sha512-[A-Za-z0-9+/]+=*$/.test(v.integrity??''))));
    const npm=await realpath((await exec('/usr/bin/which',['npm'],{env:{PATH:process.env.PATH},signal})).stdout.trim());
    env={PATH:dirname(process.execPath)+':/usr/bin:/bin',HOME:join(root,'home'),LANG:'C.UTF-8',TZ:'UTC',CI:'1',
      npm_config_cache:join(root,'npm-cache'),PLAYWRIGHT_BROWSERS_PATH:join(root,'browsers')};
    const run=(...args)=>exec(process.execPath,args,{cwd:work,env,signal,timeout:360000,maxBuffer:8*1024*1024});
    await run(npm,'ci','--no-audit','--no-fund','--ignore-scripts','--legacy-peer-deps','--registry=https://registry.npmjs.org');
    await run(join(work,'node_modules/vite/bin/vite.js'),'build','--logLevel','error');
    await run(join(work,'node_modules/playwright/cli.js'),'install','--only-shell','chromium');
    need(!process.env.PLAYWRIGHT_BROWSERS_PATH);
    process.env.PLAYWRIGHT_BROWSERS_PATH=env.PLAYWRIGHT_BROWSERS_PATH;
    const {chromium}=createRequire(pathToFileURL(join(work,'package.json')))('playwright');
    journal=await import(pathToFileURL(join(work,'postgres.mjs')));
    const vite=await import(pathToFileURL(join(work,'node_modules/vite/dist/node/index.js')));
    signal.throwIfAborted();
    // Absolute root + dist: never chdir while the owner runs Compose.
    site=await vite.preview({configFile:false,root:join(work,'editor'),logLevel:'error',
      preview:{host:'127.0.0.1',port:8768,strictPort:true}});
    const addr=site.httpServer.address();need(addr?.port===8768&&addr.address==='127.0.0.1');
    browser=await chromium.launch({headless:true,env,timeout:45000});
    signal.throwIfAborted();need(browser.isConnected()&&browser.contexts().length===0);
    return browser;
  }
  async function bind(uri){
    need(browser?.isConnected()&&!prepared&&!process.env.TAS_SIGNALR_RT02_TEST_ONLY);
    prepared=true;
    try{
      process.env.TAS_SIGNALR_RT02_TEST_ONLY='1';
      const handle=await journal.openSignalRCompatibilityFixture(uri);
      await handle.close();
      await journal.switchSignalRFixtureWriter(uri,'socketio','signalr');
    }finally{delete process.env.TAS_SIGNALR_RT02_TEST_ONLY;}
  }
  async function close(){
    try{
      if(browser){await browser.close();need(!browser.isConnected());browser=null;}
    }finally{
      try{
        if(site){await new Promise((ok,bad)=>{
          site.httpServer.close(e=>e?bad(e):ok());site.httpServer.closeAllConnections();
        });site=null;await free();}
      }finally{
        if(root){await rm(root,{recursive:true});root=null;}
        if(env&&process.env.PLAYWRIGHT_BROWSERS_PATH===env.PLAYWRIGHT_BROWSERS_PATH)delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      }
    }
  }
  return {prepare,bind,close};
}
