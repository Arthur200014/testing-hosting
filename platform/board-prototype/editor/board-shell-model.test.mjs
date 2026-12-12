import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BASE_PAGE,boardPages,pageTarget,newPageSpec,timerLabel,statusKind,textMatches,PEN_PRESETS} from './board-shell-model.mjs';
test('old scenes keep their base page; only explicit live TAS frames are page navigation',()=>{
 const old={id:'legacy',type:'rectangle',x:10,y:20,width:50,height:80};
 const ordinary={id:'ordinary',type:'frame',x:30,y:20,width:100,height:100};
 const page={id:'page',type:'frame',name:'Страница 2',customData:{tasBoardPage:1},x:300,y:80,width:960,height:680};
 const child={id:'child',type:'text',frameId:'page',text:'Equation'};
 const deleted={...page,id:'deleted',isDeleted:true};
 const all=[old,ordinary,page,child,deleted];
 assert.deepEqual(boardPages([old,ordinary]),[{id:BASE_PAGE,name:'Основной холст'}]);
 assert.deepEqual(boardPages(all),[{id:BASE_PAGE,name:'Основной холст'},{id:'page',name:'Страница 2'}]);
 assert.deepEqual(pageTarget(all,BASE_PAGE),[old,ordinary]);
 assert.deepEqual(pageTarget(all,'page'),[page]);
 assert.deepEqual(pageTarget(all,'missing'),[]);
 const spec=newPageSpec(all);assert.ok(spec.x>page.x+page.width);assert.equal(spec.name,'Страница 3');assert.equal(spec.customData.tasBoardPage,1);
});
test('timer format, search, presets and quiet sync states are deterministic',()=>{
 assert.equal(timerLabel(0),'00:00');assert.equal(timerLabel(61001),'01:01');assert.equal(timerLabel(3601000),'01:00:01');
 assert.equal(statusKind('Сохранено'),'ready');assert.equal(statusKind('Не сохранено'),'pending');assert.equal(statusKind('Нет связи — правки не подтверждены'),'problem');
 assert.deepEqual(textMatches([{id:'a',type:'text',text:'Уравнение'},{id:'b',type:'text',text:'Уравнение',isDeleted:true}],'УРАВНЕНИЕ'),[{id:'a',text:'Уравнение'}]);
 assert.equal(PEN_PRESETS.length,6);assert.ok(PEN_PRESETS.filter(p=>p.opacity<100).every(p=>p.width>2));
});
