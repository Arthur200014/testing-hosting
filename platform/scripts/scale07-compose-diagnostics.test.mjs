import test from 'node:test';
import assert from 'node:assert/strict';
import {collectResolvedDiagnostics,neutralShapeCategories} from './scale07-compose-diagnostics.mjs';

test('aggregate report continues past failures and emits only fixed names and categories',()=>{
  const marker='PRIVATE_SENTINEL_DO_NOT_LOG';
  const c={name:marker,services:{db:{entrypoint:null,environment:{[marker]:marker},ports:[{host_ip:marker,mode:marker,app_protocol:marker,[marker]:marker}],volumes:[{source:marker,volume:{[marker]:marker},bind:{[marker]:marker}}],[marker]:marker},api_a:{build:{context:marker,args:{[marker]:marker}}},[marker]:{}},networks:{default:{name:marker,ipam:{config:[{subnet:marker}]}},[marker]:{}},volumes:{'postgres-data':{name:marker}}};
  const report=collectResolvedDiagnostics(c,check=>{
    check('project','RESOLVED_SERVICES',()=>false);
    check('network.default','RESOLVED_NETWORK',()=>{throw Error(marker);});
    check('service.db','RESOLVED_EXTRA_SERVICE_FIELD',()=>false);
    check('service.api_a','RESOLVED_BUILD',()=>false);
    check('service.api_b','RESOLVED_ENV',()=>true);
  });
  assert.deepEqual(report.failures.map(x=>x.category),['RESOLVED_SERVICES','RESOLVED_NETWORK','RESOLVED_EXTRA_SERVICE_FIELD','RESOLVED_BUILD']);
  assert.equal(report.status,'DIAGNOSTIC_ONLY');
  assert.equal(report.fields.find(x=>x.scope==='service.db').unrecognizedFieldCount,1);
  assert.ok(report.fields.find(x=>x.scope==='service.db').fields.includes('entrypoint'));
  assert.deepEqual(report.fields.find(x=>x.scope==='service.db.ports').notComparedFields,['app_protocol']);
  assert.deepEqual(report.fields.find(x=>x.scope==='service.db.volumes').notComparedFields,['bind']);
  assert.ok(report.fields.find(x=>x.scope==='service.api_a.build').fields.includes('args'));
  assert.equal(report.fields.find(x=>x.scope==='service.migrate').shape,'MISSING');
  assert.equal(JSON.stringify(report).includes(marker),false);
  assert.equal(JSON.stringify(report).includes('environment.'),false);
});

test('neutral-shape categories distinguish exact expected defaults from changed shapes',()=>{
  const c={services:{db:{entrypoint:null,ports:[{mode:'ingress'}],volumes:[{volume:{}}]},migrate:{entrypoint:[]},api_a:{command:null,ports:[{mode:'host'}]},api_b:{entrypoint:'',command:[],ports:[{mode:'ingress'},{}],volumes:[{volume:{nocopy:true}}]}},networks:{default:{ipam:{}}}};
  const r=neutralShapeCategories(c),get=(scope,category)=>r.find(x=>x.scope===scope&&x.category===category).result;
  for(const [scope,category,result] of [['network.default','EMPTY_IPAM','MATCH'],['service.db','UNSET_ENTRYPOINT_NULL','MATCH'],['service.db.ports','DEFAULT_PORT_MODE','MATCH'],['service.db.volumes','EMPTY_NAMED_VOLUME_OPTIONS','MATCH'],['service.migrate','UNSET_ENTRYPOINT_NULL','DIFFERENT'],['service.api_a','UNSET_ENTRYPOINT_NULL','ABSENT'],['service.api_a','UNSET_COMMAND_NULL','MATCH'],['service.api_a.ports','DEFAULT_PORT_MODE','DIFFERENT'],['service.api_b','UNSET_ENTRYPOINT_NULL','DIFFERENT'],['service.api_b','UNSET_COMMAND_NULL','DIFFERENT'],['service.api_b.ports','DEFAULT_PORT_MODE','MIXED'],['service.api_b.volumes','EMPTY_NAMED_VOLUME_OPTIONS','DIFFERENT']])assert.equal(get(scope,category),result);
  assert.equal(JSON.stringify(r).includes('ingress'),false);
  assert.equal(JSON.stringify(r).includes('nocopy'),false);
});
