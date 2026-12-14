import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyDormantScale1000Routing,createScale1000ConstructorAudit} from './scale06-1000-pinned-audit.mjs';
function config(){return {services:Object.fromEntries(['api','migrate','teacher-bootstrap'].map(k=>[k,{environment:{BoardSignalR__Scale1000Fixture:'true'}}]))};}
test('new routing config and private CLI are incompatible with the single-API fixture',()=>{
 assert.doesNotThrow(()=>verifyDormantScale1000Routing(config()));
 for(const key of ['BoardSignalR__StaticRoomRouting__LocalOwner','BOARDSIGNALR:Split100RoomRouting:LocalOwner','BoardSignalR__Split40RoomRouting','DOTNET_BoardSignalR__PlannedRoomHandoff','SCALE07_NATIVE_HANDOFF_FIXTURE']){
  for(const name of ['api','migrate','teacher-bootstrap']){
   const c=config();c.services[name].environment[key]='a';assert.throws(()=>verifyDormantScale1000Routing(c),/ROUTING_MUST_REMAIN_DISABLED/);
  }
  assert.throws(()=>verifyDormantScale1000Routing(config(),{[key]:'a'}),/ROUTING_MUST_REMAIN_DISABLED/);
 }
 const c=config();c.services.migrate.command=['dotnet','--scale07-handoff-fixture'];
 assert.throws(()=>verifyDormantScale1000Routing(c),/ROUTING_MUST_REMAIN_DISABLED/);
});
test('only each known dormant path and constructor match, exactly once',()=>{
 const a=createScale1000ConstructorAudit(),prefix='platform/src/Platform.Api/Boards/';
 const p=prefix+'StaticBoardRoomRouting.cs',f=prefix+'PlannedRoomOwnershipFixture.cs';
 assert.equal(a.complete(),false);assert.equal(a.accept(prefix+'Other.cs','newNpgsqlConnection(plannedConnection!)'),false);
 assert.equal(a.accept(p,'newNpgsqlConnection(unrelated)'),false);
 for(const c of ['newNpgsqlConnection(split40Connection??throw','newNpgsqlConnection(plannedConnection!)','newNpgsqlConnection(Split40?split40Connection??throw']){
  assert.equal(a.accept(p,c),true);assert.equal(a.accept(p,c),false);
 }
 assert.equal(a.complete(),false);
 assert.equal(a.accept(f,'newNpgsqlConnection(settings.ConnectionString)'),true);
 assert.equal(a.complete(),true);
});
