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
overlay('scale07-two-room-inputs.mjs','native-inputs.mjs','52d4685712be932b62d89194fadb5976edfbf6bb9b004d0fec3eb7869eb9dc71','1ab2d905624859d95f70d2a76dbec8b8b184539dd811631e17aff15d943b5e74',[
    ("// There is deliberately no live transport, DB opener, browser launcher or\n// admission switch here. Only the local-input path is reachable today.","// Native functional input binding is separate from the unchanged offline gate.\n// This module opens no DB or sockets and cannot promote Compose admission."),
    ('    for(const s of sessions){\n      const {room,stored,tokens}=s,members=[];',(
       '    if(native){\n'
       '      const first=sessions[0],members=[];\n'
       "      for(const [index,role] of [[1,'student'],[0,'teacher']]){\n"
       '        stillBound();const member=await newPage(first.room,role,first.tokens[index]);\n'
       '        const page=member?.page,context=page?.context();\n'
       "        need(context&&page.url()==='about:blank'&&!contexts.includes(context),'BROWSER_CONTEXT_UNPROVEN');\n"
       '        contexts.push(context);members.push(member);\n'
       '      }\n'
       '      for(const {room,stored} of sessions)rooms.push(Object.freeze({owner:room.owner,board:room.board,workspace:room.workspace,\n'
       '        members:Object.freeze(room===first.room?members:[]),stored}));\n'
       "      stillBound();return Object.freeze({rooms:Object.freeze(rooms),site:'http://127.0.0.1:8768',runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN',status:'NATIVE_INPUTS_READY'});\n"
       '    }\n'
       '    for(const s of sessions){\n'
       '      const {room,stored,tokens}=s,members=[];'
   )),
    ("  p.used=true; // Never","  return prepareBoundTwoRoomInputs(seed,backend,p,false);\n}\n\n// Separate, explicitly native functional path. The offline entry and its\n// fail-closed checks remain unchanged. No promotion of Compose admission.\nexport async function prepareNativeTwoRoomInputs(seed,backend){\n  const p=plans.get(seed);\n  need(p&&!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_UNPROVEN');\n  need(backend?.kind==='native-functional-input'&&backend.seed===seed&&backend.journal?.kind==='native-journal-input'&&backend.journal.seed===seed&&typeof backend.assertOwnedScope==='function'&&typeof backend.request==='function'&&typeof backend.newPage==='function'&&typeof backend.journal.read==='function','NATIVE_SCOPE_UNPROVEN');\n  await backend.assertOwnedScope();\n  need(!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_CHANGED');\n  return prepareBoundTwoRoomInputs(seed,backend,p,true);\n}\nasync function prepareBoundTwoRoomInputs(seed,backend,p,native){\n  p.used=true; // Never"),
    ("status:'LOCAL_INPUTS_READY'","status:native?'NATIVE_INPUTS_READY':'LOCAL_INPUTS_READY'")])
overlay('scale07-ack-evidence.chromium.mjs','native-ack.mjs','3e11af62363e927bcee36e4896560b4a5450ee2016456474c9ed4660a74a70de','818458fc453699607299a1172edf7477cb2e104934932f0e448ae887d5595d07',[
    ("import {chromium} from '@playwright/test';\n",""),
    ("const servers=[];let browser,proxyFault=false;","export async function checkAck(browser){\nconst servers=[];let proxyFault=false;"),
    ("  browser=await chromium.launch({headless:true});","  assert.ok(browser.isConnected()&&browser.contexts().length===0);"),
    ("  await browser?.close();","  for(const ctx of browser.contexts())await ctx.close();"),
    ("olve=>server.close(resolve));\n  }\n}\n","olve=>server.close(resolve));\n  }\n}\n}\n")])
