import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {ROSTER} from './scale07-split40-contract.mjs';
import {createSplit40LaunchBuilder} from './scale07-split40-launch.mjs';
const id=n=>n.toString(16).padStart(32,'0');

test('Split40 builds immutable private setup/A/B spawn inputs, with a redacted non-admitting receipt',()=>{
  const fixture=createFixture();
  const config={fixture,privateRoot:'/tmp/synthetic',dotnet:'/usr/bin/dotnet',dll:'/tmp/synthetic/publish/Platform.Api.dll'};
  const build=createSplit40LaunchBuilder(config);
  const roster=ROSTER.map(r=>({index:r.index,workspace:id(r.index<5?2:1),board:'lesson-'+id(r.index+100),
    members:r.members.map(m=>({...m,subject:id(200+m.slot),membership:id(300+m.slot)}))}));
  const ownershipReadback=roster.map((r,i)=>({board:r.board,workspace:r.workspace,owner:ROSTER[i].owner,
    state:'active',generation:'1',target_owner:null,transfer_id:null,cutover_head:null})).reverse();
  const pw=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
  const setup={role:'setup',poolMax:7,testAdmission:false};
  const a={...setup,role:'a',roster,ownershipReadback}, b={...a,role:'b',testAdmission:true};
  const results=[build(setup),build(a),build(b)];
  const specs=results.map(x=>x.privateSpawnArguments());
  for(const [i,[command,argv,options]] of specs.entries()){
    const receipt=results[i].receipt,env=options.env;
    assert.equal(command,config.dotnet);assert.deepEqual(argv,[config.dll]);
    assert.deepEqual(Object.keys(options).sort(),['cwd','env','shell']);
    assert.equal(options.shell,false);assert.equal(options.cwd,'/tmp/synthetic/publish');
    assert.equal(env.Database__ConnectionString,'Host=127.0.0.1;Port=15439;Database=platform_tests;Username=platform_tests;Password='+pw+
      ';Pooling=true;Multiplexing=false;Minimum Pool Size=0;Maximum Pool Size=7');
    assert.equal(env.ASPNETCORE_ENVIRONMENT,'IntegrationTests');assert.equal(env.DOTNET_ENVIRONMENT,'IntegrationTests');
    assert.equal(env.ASPNETCORE_URLS,i===2?'http://127.0.0.1:18082':'http://127.0.0.1:18081');
    assert.equal(env.URLS,env.ASPNETCORE_URLS);
    assert.equal(env.DOTNET_HOSTBUILDER__RELOADCONFIGONCHANGE,'false');
    assert.equal(env.WorkspaceActivation__TestAdmission,i===2?'true':'false');
    assert.equal(receipt.declaredMaintenanceLease,i===2?1:0);assert.equal(receipt.declaredPoolMax,7);
    assert.equal(Object.keys(env).filter(k=>k.startsWith('BoardSignalR__Split40RoomRouting__')).length,i?31:0);
    assert.ok(!Object.keys(env).some(k=>k.startsWith('BoardSignalR__StaticRoomRouting__')));
    assert.equal(receipt.runtimeAdmission,'BLOCKED');assert.equal(receipt.effectiveRuntimeKey,'NOT_OBSERVED');
    assert.deepEqual(JSON.parse(JSON.stringify(results[i])),{receipt});
    for(const secret of [pw,env.Jwt__SigningKey,env.StudentCodes__Pepper,env.BoardPrototype__SigningKey,env.BoardPrototype__SceneRootKey])
      assert.ok(!JSON.stringify(results[i]).includes(secret));
    assert.ok(Object.isFrozen(env)&&Object.isFrozen(options)&&Object.isFrozen(argv)&&Object.isFrozen(specs[i]));
  }
  assert.equal(results[1].receipt.revision,results[2].receipt.revision);assert.equal(results[0].receipt.revision,null);
  assert.throws(()=>build({...a,argv:['--migrate']}),/LAUNCH_FIELDS/);
  assert.throws(()=>build({...a,env:{Database__ConnectionString:'other'}}),/LAUNCH_FIELDS/);
  assert.throws(()=>build({...setup,testAdmission:undefined}),/LAUNCH_ADMISSION/);
  for(const bad of [0,67,1.1,'7'])assert.throws(()=>build({...setup,poolMax:bad}),/LAUNCH_POOL_LIMIT/);
  assert.throws(()=>build({...a,ownershipReadback:[]}),/READBACK_COUNT/);
  assert.throws(()=>createSplit40LaunchBuilder({...config,dll:'/tmp/elsewhere/Platform.Api.dll'}),/LAUNCH_PATH/);
  const tampered=structuredClone(fixture);tampered.compose.services.migrate.environment.DOTNET_STARTUP_HOOKS='untrusted';
  assert.throws(()=>createSplit40LaunchBuilder({...config,fixture:tampered}),{message:'LAUNCH_BASE_FIXTURE'});
  fixture.compose.services.migrate.environment.Jwt__SigningKey='later';fixture.compose.services.db.environment.POSTGRES_PASSWORD='later';
  assert.equal(build(setup).privateSpawnArguments()[2].env.Jwt__SigningKey,specs[0][2].env.Jwt__SigningKey);
});
