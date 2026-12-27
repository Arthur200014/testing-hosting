import assert from 'node:assert/strict';
import test from 'node:test';
// This scenario explicitly checks Moscow's day boundary, independently of runner TZ.
process.env.TZ='Europe/Moscow';
const {homeAgendaModel,renderTeacherHome}=await import('../teacher-home.mjs');
const now=new Date('2030-06-02T10:00:00Z');
const data={students:[],lessons:[
 {id:'late',title:'Late',lessonAt:'2030-06-02T14:00:00Z',participants:[]},
 {id:'early',lessonAt:'2030-06-01T22:30:00Z',participants:[{membershipId:'a',durationMinutes:60},{membershipId:'b',durationMinutes:90}]},
 {id:'old',lessonAt:'2030-06-01T20:59:00Z',participants:[]},
 {id:'unsafe',title:'<img src=x onerror=alert(1)>',lessonAt:'2030-06-02T11:00:00Z',participants:[{membershipId:'a'}]}
]};
const name=id=>id==='a'?'Alpha':'Beta';
test('exact Moscow day, ordering, duration and plain text',()=>{
 const model=homeAgendaModel(data,name,now);
 assert.equal(model.day,'2030-06-02');
 assert.equal(model.date,'02.06.30');
 assert.deepEqual(model.rows,[
  {id:'early',label:'Alpha · Beta',time:'01:30–03:00'},
  {id:'unsafe',label:'<img src=x onerror=alert(1)>',time:'14:00–15:00'},
  {id:'late',label:'Late',time:'17:00–17:01'}
 ]);
 const html=renderTeacherHome(data,name,now,false);
 assert.ok(html.includes('Alpha · Beta'));
 assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
 assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
 assert.ok(!html.includes('data-home-lesson="old"'));
});
test('empty authorized data',()=>{
 assert.deepEqual(homeAgendaModel({lessons:[]},name,now).rows,[]);
 assert.match(renderTeacherHome({lessons:[]},name,now,false),/На сегодня занятий нет/);
});
