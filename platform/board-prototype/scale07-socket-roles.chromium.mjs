// Test-only, explicit local smoke: node scale07-socket-roles.chromium.mjs
// One synthetic teacher document. No editor build, live API, CI, or databases.
// A fully mocked routeWebSocket hides frame events from page.on('websocket').
// Use a private, exclusive loopback Hub double for the actual wire check.
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {socketRoleProbe,socketRoles} from './scale07-socket-roles.mjs';
import {attachRoomBrowser} from './scale07-two-room-driver.mjs';

const require=createRequire(import.meta.url);
const check=value=>{if(!value)throw Error('S07_SMOKE_UNPROVEN');};
export async function checkSyntheticSocketRoles(browser){
  const root=fileURLToPath(new URL('./editor',import.meta.url));
  const build=socketRoleProbe({mode:'scale07-disposable',root,write:false,configFile:false});
  const modules=build(await readFile(root+'/signalr-transport.mjs','utf8'),await readFile(root+'/room-route.mjs','utf8'));
  const site='http://127.0.0.1:8768',api='http://127.0.0.1:18081';
  const boardId='22222222-2222-4222-8222-222222222222',board='board-'+boardId.replaceAll('-','');
  const route={owner:'a',origin:api,revision:'a'.repeat(64)},scope={workspace:'1'.repeat(32),board,role:'editor'};
  const permitURL=api+'/api/v1/teacher/board-prototype/boards/'+boardId+'/permit';
  const {WebSocketServer}=require('ws');
  let page,localSite,hub,fault=false,reads=0,joins=0,closed=0;
  try{
    page=await browser.newPage({serviceWorkers:'block'});const wire=[];
    page.on('websocket',s=>{wire.push(s);s.on('close',()=>closed++);});
    const member=await attachRoomBrowser(page,{apiBase:api,role:'teacher',boardId});
    // Serve only the ephemeral document and these two modules from a real
    // loopback origin. No filesystem route or browser policy exception.
    localSite=createServer((req,res)=>{
      if(req.method!=='GET'||req.url!=='/'&&!Object.hasOwn(modules,req.url)){res.writeHead(404);res.end();return;}
      res.writeHead(200,{'Content-Type':req.url==='/'?'text/html':'text/javascript','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src "+api+" ws://127.0.0.1:18081"});
      res.end(req.url==='/'?'<!doctype html><meta charset="utf-8">':modules[req.url]);
    });
    localSite.listen({host:'127.0.0.1',port:8768,exclusive:true});await once(localSite,'listening');
    await page.route('**/*',r=>{
      const url=r.request().url();
      if(url===site+'/'||Object.keys(modules).some(path=>url===site+path))return r.continue();
      if(url===permitURL&&r.request().method()==='POST')return r.fulfill({
        headers:{'Access-Control-Allow-Origin':site},json:{...scope,token:'synthetic',route}});
      if(url!==site+'/favicon.ico')fault=true;
      return r.abort();
    });
    hub=new WebSocketServer({host:'127.0.0.1',port:18081,path:'/hubs/board-rt01',maxPayload:4096});
    await once(hub,'listening');
    hub.on('connection',client=>{
      client.on('error',()=>{fault=true;});
      client.on('message',raw=>{
        try{
          const sep=String.fromCharCode(30),m=JSON.parse(raw.toString().slice(0,-1));
          if(m.protocol==='json'){client.send('{}'+sep);return;}
          if(m.target==='WaitPreview')reads++;else if(['Join','JoinPreview'].includes(m.target))joins++;else throw Error();
          const result=m.target==='WaitPreview'?{ok:true,revision:0}:
            {...scope,protocolVersion:1,routeOwner:'a',routeRevision:route.revision,previewVersion:1,previewWaitVersion:1};
          client.send(JSON.stringify({type:3,invocationId:m.invocationId,result})+sep);
        }catch{fault=true;client.close();}
      });
    });
    await page.goto(site);
    await page.evaluate(async({api,permitURL})=>{
      window.__BOARD_TEST_CONFIG={url:api,transport:'signalr',metrics:true};
      const {createSignalRTransport}=await import('/signalr-transport.mjs');
      const permit=await (await fetch(permitURL,{method:'POST'})).json();
      window.openTestLane=async options=>{
        const c=createSignalRTransport(api,options);await c.connect(permit);return c;
      };
      window.spare=await openTestLane({previewOnly:true});
      window.durable=await openTestLane();
      window.reader=await openTestLane({previewOnly:true});
      await reader.request('preview:wait',{after:-1});
    },{api,permitURL});
    check(wire.length===3&&await socketRoles(page,3)===null);
    await page.evaluate(async()=>{window.writer=await openTestLane({previewOnly:true,previewPublisher:true});});
    check(wire.length===4&&await socketRoles(page,4)===null);
    await page.evaluate(()=>spare.close());
    await page.waitForFunction(()=>__S07_SOCKET_ROLES().filter(r=>r.state==='closed').length===1,null,{timeout:3000});
    const evidence=await member.evidence(),active=await socketRoles(page,4);
    check(evidence.joins.map(r=>r.lane).sort().join(',')==='durable,preview-publish,preview-receive');
    check(active?.length===3&&!await socketRoles(page,4,active));
    await page.evaluate(()=>{reader.close();writer.close();durable.close();});
    await page.waitForFunction(()=>__S07_SOCKET_ROLES().every(r=>r.state==='closed'),null,{timeout:3000});
    check(await socketRoles(page,4,active));
    await page.close();
    check(wire.length===4&&closed===4&&reads===1&&joins===4&&!fault&&hub.clients.size===0);
  }finally{
    try{if(page&&!page.isClosed())await page.close();}finally{
      try{
        if(hub){
          for(const client of hub.clients)client.terminate();
          await new Promise((resolve,reject)=>hub.close(e=>e?reject(e):resolve()));
        }
      }finally{
        if(localSite?.listening)await new Promise((resolve,reject)=>localSite.close(e=>e?reject(e):resolve()));
      }
    }
  }
  check(!fault);
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const browser=await require('playwright').chromium.launch({headless:true});
    try{await checkSyntheticSocketRoles(browser);}finally{await browser.close();}
    console.log('S07_SYNTHETIC_BROWSER_ROLE_CHECK_ONLY');
  }
  catch{console.error('S07_SYNTHETIC_BROWSER_ROLE_CHECK_FAILED');process.exitCode=1;}
}
