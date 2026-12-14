import hashlib,sys,pathlib
base=pathlib.Path(sys.argv[1])
def overlay(name,new,expected,out,patches):
    raw=(base/name).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=expected: raise SystemExit('TEST_SOURCE_MISMATCH')
    text=raw.decode()
    for before,after in patches:
        if text.count(before)!=1: raise SystemExit('TEST_ANCHOR_MISMATCH')
        text=text.replace(before,after)
    if hashlib.sha256(text.encode()).hexdigest()!=out: raise SystemExit('TEST_PRODUCT_MISMATCH')
    with (base/new).open('xb') as f: f.write(text.encode())
overlay('scale07-two-room-driver.mjs','native-driver.mjs','32048343f9bb27b3ab548ffc8aa718db89a1eb0100137b1f52551895b5843170','3901fdf79585fc64b186f97794bc7f0c45b066e55fd28b7c176a164f1348d652',[
    ("import {socketRoles}","import {closeRoomRoutes,closeBlockedRoomRoute} from './scale07-socket-interruption.mjs';\nimport {socketRoles}"),
    ("need(origins.includes(origin)&&u.pathname","need(origin===apiBase&&u.pathname"),
    ("  if(role==='student')await context.routeWebSocket('**/hubs/board-rt01',route=>{\n    if(offline){void route.close({code:1001,reason:'isolated connection interruption'});return;}\n","  if(role==='student')await context.routeWebSocket('**/*',route=>{\n    if(route.url()!==apiBase.replace('http:','ws:')+'/hubs/board-rt01'){error=true;void closeBlockedRoomRoute(route).catch(()=>{});return;}\n    if(offline){void closeBlockedRoomRoute(route).catch(()=>{error=true;});return;}\n"),
    ("      const closing=routes.splice(0);await Promise.allSettled(closing.flatMap(({route,server})=>[route.close({code:1001,reason:'isolated connection interruption'}),server.close({code:1001})]));","      const closing=routes.splice(0);await closeRoomRoutes(closing);"),
    ("import {socketRoles} from './scale07-socket-roles.mjs';", "import {matchRoles,inspectRows} from './native-roles.mjs';"),
    ('const permits=new Map(),sockets=[]', 'const blocked=new Set(),permits=new Map(),sockets=[]'),
    ('const s={origin,closedAt:null,join:null', 'const s={origin,isClosed:()=>ws.isClosed(),closedAt:null,join:null'),
    ("context.routeWebSocket('**/*',route=>{", "context.routeWebSocket('**/*',async route=>{"),
    ('    if(offline){void closeBlockedRoomRoute(route).catch(()=>{error=true;});return;}', (
       '    if(offline){\n'
       '      if(blocked.size>=32){error=true;await closeBlockedRoomRoute(route).catch(()=>{});return;}\n'
       '      const tag=randomUUID();blocked.add(tag);\n'
       "      await route.close({code:4001,reason:'s07-block-'+tag}).catch(()=>{error=true;});\n"
       '      return;\n'
       '    }'
   )),
    ('  async function current(){', (
       '  let prior=null,wireStart=0;\n'
       '  function snapshot(phase,{rows,events,matched,exact,lanes}){\n'
       '    const old=lanes.map(l=>prior.assignments.find(p=>p.role===l));\n'
       '    const metrics={\n'
       '      room:origins.indexOf(apiBase),phase,wireStart,wireNow:sockets.length,rows:rows.length,\n'
       "      live:rows.filter(r=>r.state!=='closed').length,issued:blocked.size,matched:matched.length,exact:Number(exact),\n"
       '      oldWire:lanes.map(l=>Number(prior.live.some(s=>s.lane===l&&s.closedAt!==null&&s.isClosed()))),\n'
       "      oldRole:old.map(p=>Number(rows.some(r=>r.id===p.id&&r.role===p.role&&r.state==='closed')&&events.some(e=>e.id===p.id&&e.tag===null))),\n"
       '      oldCode:old.map(p=>events.find(e=>e.id===p.id)?.code??0)\n'
       '    };\n'
       '    return metrics;\n'
       '  }\n'
       "  const record=m=>console.log('NATIVE_CLOSE '+JSON.stringify(m));\n"
       '  const timeout=async phase=>record(snapshot(phase,await inspectRows(page,blocked)));\n'
       '  const proven=m=>m.oldWire.every(Boolean)&&m.oldRole.every(Boolean)&&m.exact&&\n'
       '    m.rows===m.wireNow+m.matched&&m.issued===m.matched&&\n'
       '    (m.phase===2?m.live===3&&m.wireNow>=m.wireStart+3:m.live===0&&m.wireNow===m.wireStart);\n'
       '  // One snapshot per iteration: a later blocked retry cannot taint an earlier observation.\n'
       '  async function requireDisconnected(phase){\n'
       '    try{\n'
       '      const m=await until(page,async()=>{\n'
       '        const capture=await inspectRows(page,blocked);\n'
       '        if(error||!matchRoles(capture,sockets.length,prior.assignments))return null;\n'
       '        const proof=snapshot(phase,capture);\n'
       '        return proven(proof)?proof:null;\n'
       "      },'OLD_SOCKETS_NOT_CLOSED');\n"
       '      record(m);\n'
       '    }catch(e){await timeout(1).catch(()=>{});throw e;}\n'
       '  }\n'
       '  async function current(rejoining=false){'
   )),
    ('const assignments=await socketRoles(page,sockets.length);', (
       'const captured=await inspectRows(page,blocked),assignments=matchRoles(captured,sockets.length);\n'
       '    const proof=rejoining?snapshot(2,captured):null;\n'
       '    if(rejoining&&!proven(proof))return null;'
   )),
    ('return {role,context:contextKey,document,permit,joins,joinCount,joinedAt:', (
       'if(rejoining&&(error||pending.size||proof.wireNow!==sockets.length||proof.issued!==blocked.size||live.some(s=>s.closedAt!==null||s.isClosed())))return null;\n'
       '    const value={role,context:contextKey,document,permit,joins,joinCount,joinedAt:'
   )),
    ('live,assignments};', (
       'live,assignments};\n'
       '    return rejoining?{value,proof}:value;'
   )),
    ('      const p=permits.get(s.join.token);', (
       '      s.lane=lane;\n'
       '      const p=permits.get(s.join.token);'
   )),
    ((
       '      const closing=routes.splice(0);await closeRoomRoutes(closing);\n'
       "      await until(page,()=>before.live.every(s=>s.closedAt!==null)&&socketRoles(page,sockets.length,before.assignments),'OLD_SOCKETS_NOT_CLOSED');"
   ), (
       '      prior=before;wireStart=sockets.length;\n'
       '      const closing=routes.splice(0);await closeRoomRoutes(closing);\n'
       '      await requireDisconnected(0);'
   )),
    ((
       "      need(role==='student'&&offline,'RECONNECT_INVALID');offline=false;\n"
       "      const r=await until(page,async()=>{const v=await current();return v&&v.joinCount>previous.previousJoins&&v.live.every(s=>s.join.at>after)?v:null;},'RECONNECT_JOIN_MISSING');"
   ), (
       "      need(role==='student'&&offline,'RECONNECT_INVALID');\n"
       '      await requireDisconnected(4);\n'
       '      offline=false;\n'
       '      let r;\n'
       '      try{\n'
       '        const q=await until(page,async()=>{\n'
       '          const x=await current(true),v=x?.value;\n'
       '          return v&&v.joinCount>previous.previousJoins&&v.live.every(s=>s.join.at>after)?x:null;\n'
       "        },'RECONNECT_JOIN_MISSING');\n"
       '        r=q.value;record(q.proof);\n'
       '      }catch(e){await timeout(3).catch(()=>{});throw e;}'
   ))])
overlay('scale07-two-room-inputs.mjs','native-inputs.mjs','52d4685712be932b62d89194fadb5976edfbf6bb9b004d0fec3eb7869eb9dc71','e8c85e562b72e06a304f6ce1411b5aec56420bc800c4612a2c044365c7114935',[
    ("// There is deliberately no live transport, DB opener, browser launcher or\n// admission switch here. Only the local-input path is reachable today.","// Native functional input binding is separate from the unchanged offline gate.\n// This module opens no DB or sockets and cannot promote Compose admission."),
    ("from './scale07-two-room-driver.mjs'","from './native-driver.mjs'"),
    ("  p.used=true; // Never","  return prepareBoundTwoRoomInputs(seed,backend,p,false);\n}\n\n// Separate, explicitly native functional path. The offline entry and its\n// fail-closed checks remain unchanged. No promotion of Compose admission.\nexport async function prepareNativeTwoRoomInputs(seed,backend){\n  const p=plans.get(seed);\n  need(p&&!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_UNPROVEN');\n  need(backend?.kind==='native-functional-input'&&backend.seed===seed&&backend.journal?.kind==='native-journal-input'&&backend.journal.seed===seed&&typeof backend.assertOwnedScope==='function'&&typeof backend.request==='function'&&typeof backend.newPage==='function'&&typeof backend.journal.read==='function','NATIVE_SCOPE_UNPROVEN');\n  await backend.assertOwnedScope();\n  need(!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_CHANGED');\n  return prepareBoundTwoRoomInputs(seed,backend,p,true);\n}\nasync function prepareBoundTwoRoomInputs(seed,backend,p,native){\n  p.used=true; // Never"),
    ("status:'LOCAL_INPUTS_READY'","status:native?'NATIVE_INPUTS_READY':'LOCAL_INPUTS_READY'")])
overlay('scale07-ack-evidence.chromium.mjs','native-ack.mjs','3e11af62363e927bcee36e4896560b4a5450ee2016456474c9ed4660a74a70de','818458fc453699607299a1172edf7477cb2e104934932f0e448ae887d5595d07',[
    ("import {chromium} from '@playwright/test';\n",""),
    ("const servers=[];let browser,proxyFault=false;","export async function checkAck(browser){\nconst servers=[];let proxyFault=false;"),
    ("  browser=await chromium.launch({headless:true});","  assert.ok(browser.isConnected()&&browser.contexts().length===0);"),
    ("  await browser?.close();","  for(const ctx of browser.contexts())await ctx.close();"),
    ("olve=>server.close(resolve));\n  }\n}\n","olve=>server.close(resolve));\n  }\n}\n}\n")])
overlay('scale07-socket-roles.mjs','native-roles.mjs','f3ad1299e5305884758636f6d3b715c33341a6adb5c48d84a7f7dea4d970cb84','4811e7c2e1862b780b5ab8da866f126225b7503f9bb3addd1ca0adb53f9dfe6b',[
    ('const rows=[],index=new WeakMap();', 'const rows=[],ends=[],index=new WeakMap();'),
    ("    if(!rows.length)Object.defineProperty(window,'__S07_SOCKET_ROLES'", (
       "    if(!rows.length)Object.defineProperty(window,'__S07_SOCKET_ENDS',{value:()=>ends.map(e=>({...e}))});\n"
       "    if(!rows.length)Object.defineProperty(window,'__S07_SOCKET_ROLES'"
   )),
    ("    socket.addEventListener('close',()=>{row.state='closed';},{once:true});", (
       '    let opened=false;\n'
       "    socket.addEventListener('open',()=>{opened=true;},{once:true});\n"
       "    socket.addEventListener('close',event=>{\n"
       '      check(socket.readyState===3);\n'
       '      const code=event.code??0;\n'
       "      const tag=!opened&&row.state==='opening'&&code===4001&&typeof event.reason==='string'&&/^s07-block-[a-f0-9-]{36}$/.test(event.reason)\n"
       '        ?event.reason.slice(10):null;\n'
       "      ends.push({id:row.id,code,tag});row.state='closed';\n"
       '    },{once:true});'
   )),
    ((
       'export async function socketRoles(page,wireCount,previous=[]){\n'
       '  const rows=await page.evaluate(()=>window.__S07_SOCKET_ROLES?.());\n'
       "  const lanes=['durable','preview-publish','preview-receive'];\n"
       '  ensure(Array.isArray(rows)&&rows.length<=32&&new Set(rows.map(r=>r?.id)).size===rows.length&&\n'
       "    rows.every(r=>r&&Object.keys(r).sort().join(',')==='id,role,state'&&\n"
       "      typeof r.id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.id)&&\n"
       "      lanes.includes(r.role)&&['opening','joined','reading','closed'].includes(r.state)),'S07_ROLE_PROOF_MISSING');\n"
       '  if(rows.length!==wireCount)return null;\n'
       "  if(previous.length)return previous.every(p=>rows.some(r=>r.id===p.id&&r.role===p.role&&r.state==='closed'));\n"
       "  const live=rows.filter(r=>r.state!=='closed');\n"
       "  return live.length===3&&lanes.every(l=>live.some(r=>r.role===l&&r.state===(l==='preview-receive'?'reading':'joined')))?live:null;\n"
       '}'
   ), (
       '// Compare every application-created socket with every wire event. Only an\n'
       '// exact, closed before-open offline denial can exist without a real wire.\n'
       'export async function inspectRows(page,blocked){\n'
       '  const [rows,events]=await page.evaluate(()=>[window.__S07_SOCKET_ROLES?.(),window.__S07_SOCKET_ENDS?.()]);\n'
       "  const lanes=['durable','preview-publish','preview-receive'];\n"
       "  const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);\n"
       '  ensure(Array.isArray(rows)&&rows.length<=32&&new Set(rows.map(r=>r?.id)).size===rows.length&&\n'
       "    rows.every(r=>r&&Object.keys(r).sort().join(',')==='id,role,state'&&id(r.id)&&\n"
       "      lanes.includes(r.role)&&['opening','joined','reading','closed'].includes(r.state)),'S07_ROLE_PROOF_MISSING');\n"
       '  ensure(Array.isArray(events)&&events.length<=32&&new Set(events.map(e=>e?.id)).size===events.length&&\n'
       "    events.every(e=>e&&Object.keys(e).sort().join(',')==='code,id,tag'&&rows.some(r=>r.id===e.id&&r.state==='closed')&&\n"
       '      Number.isInteger(e.code)&&e.code>=0&&e.code<=4999&&(e.tag===null||id(e.tag)))&&\n'
       "    events.length===rows.filter(r=>r.state==='closed').length,'S07_CLOSE_PROOF_MISSING');\n"
       '  const denied=events.filter(e=>e.tag!==null);\n'
       '  const matched=denied.filter(e=>e.code===4001&&blocked.has(e.tag));\n'
       '  const exact=matched.length===denied.length&&matched.length===blocked.size&&new Set(matched.map(e=>e.tag)).size===blocked.size;\n'
       '  return {rows,events,matched,exact,lanes};\n'
       '}\n'
       'export async function socketRoles(page,wireCount,previous=[],blocked=new Set()){\n'
       '  return matchRoles(await inspectRows(page,blocked),wireCount,previous);\n'
       '}\n'
       'export function matchRoles({rows,events,matched,exact,lanes},wireCount,previous=[]){\n'
       '  if(!exact||rows.length!==wireCount+matched.length)return null;\n'
       "  if(previous.length)return rows.every(r=>r.state==='closed')&&previous.length===3&&\n"
       "    previous.every(p=>rows.some(r=>r.id===p.id&&r.role===p.role&&r.state==='closed')&&events.some(e=>e.id===p.id&&e.tag===null));\n"
       "  const live=rows.filter(r=>r.state!=='closed');\n"
       "  return live.length===3&&lanes.every(l=>live.some(r=>r.role===l&&r.state===(l==='preview-receive'?'reading':'joined')))?live:null;\n"
       '}'
   ))])
