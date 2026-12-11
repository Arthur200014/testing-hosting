import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSplit40PoolDependencies as inspect} from './scale07-split40-pool-deps.mjs';
const target='.NETCoreApp,Version=v10.0',names=['Npgsql','Npgsql.EntityFrameworkCore.PostgreSQL','Microsoft.EntityFrameworkCore','Microsoft.EntityFrameworkCore.Relational','Microsoft.EntityFrameworkCore.Abstractions'];
const fixture=()=>({runtimeTarget:{name:target},targets:{[target]:Object.fromEntries(names.map(n=>[n+'/10.0.0',{runtime:{['lib/net10.0/'+n+'.dll']:{}}}]))},libraries:Object.fromEntries(names.map(n=>[n+'/10.0.0',{type:'package'}]))});
test('resolved manifest gate is exact and never grants runtime admission',()=>{
  assert.deepEqual(inspect(fixture()),{status:'MATCH_DECLARED_RESOLVED_MANIFEST',version:'10.0.0',binaryProvenance:'NOT_PROVEN',poolIdentity:'NOT_PROVEN',runtimeAdmission:'BLOCKED'});
  const cases=[
    [m=>m.runtimeTarget.name='net9','DEPENDENCY_TARGET'],
    [m=>delete m.targets[target],'DEPENDENCY_MANIFEST'],
    [m=>delete m.targets[target]['Npgsql/10.0.0'],'DEPENDENCY_VERSION'],
    [m=>m.targets[target]['Npgsql/10.0.1']=m.targets[target]['Npgsql/10.0.0'],'DEPENDENCY_VERSION'],
    [m=>m.libraries['Npgsql/10.0.0'].type='project','DEPENDENCY_VERSION'],
    [m=>delete m.targets[target]['Npgsql/10.0.0'].runtime,'DEPENDENCY_RUNTIME_ASSET'],
    [m=>m.targets[target]['Other/1.0.0']={runtime:{'lib/Npgsql.dll':{}}},'DEPENDENCY_RUNTIME_ASSET'],
    [m=>m.targets[target]['Npgsql/10.0.0'].runtimeTargets={'runtimes/linux-x64/lib/Npgsql.dll':{}},'DEPENDENCY_ALTERNATE_ASSET']
  ];
  for(const [mutate,code] of cases){const m=fixture();mutate(m);assert.throws(()=>inspect(m),{message:code});}
});
