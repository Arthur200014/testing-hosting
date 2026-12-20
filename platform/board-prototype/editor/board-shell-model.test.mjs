import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boardDisplayContext} from '../../lesson-board-ui.mjs';
import {BASE_PAGE,boardPages,pageTarget,newPageSpec,timerLabel,statusKind,textMatches,watchTextMatches,PEN_PRESETS,cameraView,cameraAt,cameraZoom,mapOverview,overviewPoint} from './board-shell-model.mjs';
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
test('a new page leaves its normal gap beyond rotated scene content',()=>{
 const rectangle={id:'rotated',type:'rectangle',x:100,y:80,width:100,height:800,angle:Math.PI/2};
 const deleted={...rectangle,id:'deleted',x:5000,isDeleted:true};
 const scene=[rectangle,deleted];
 const prior=structuredClone(scene);
 const page=newPageSpec(scene);
 assert.ok(Math.abs(page.x-710)<1e-8,'Rotated rectangle ends at 550; a new page starts 160 units farther right');
 assert.equal(newPageSpec([{...rectangle,angle:0},deleted]).x,360);
 assert.deepEqual(scene,prior,'Creating a page spec cannot move existing elements');
});
test('timer format, search, presets and quiet sync states are deterministic',()=>{
 assert.equal(timerLabel(0),'00:00');assert.equal(timerLabel(61001),'01:01');assert.equal(timerLabel(3601000),'01:00:01');
 assert.equal(statusKind('Сохранено'),'ready');assert.equal(statusKind('Не сохранено'),'pending');assert.equal(statusKind('Нет связи — правки не подтверждены'),'problem');
 assert.deepEqual(textMatches([{id:'a',type:'text',text:'Уравнение'},{id:'b',type:'text',text:'Уравнение',isDeleted:true}],'УРАВНЕНИЕ'),[{id:'a',text:'Уравнение'}]);
 assert.equal(PEN_PRESETS.length,6);assert.ok(PEN_PRESETS.filter(p=>p.opacity<100).every(p=>p.width>2));
});

test('open search follows the latest scene, coalesces updates and stops on close',()=>{
 let elements=[],onChange,reads=0,frameId=0;
 const jobs=new Map(),output=[];
 const api={getSceneElements:()=>{reads++;return elements;},onChange:callback=>{onChange=callback;return ()=>{onChange=null;};}};
 const scheduler={schedule:callback=>{jobs.set(++frameId,callback);return frameId;},cancel:id=>jobs.delete(id)};
 const flush=()=>{const pending=[...jobs.values()];jobs.clear();for(const callback of pending)callback();};
 const stop=watchTextMatches(api,' equation ',rows=>output.push(rows),scheduler);
 assert.deepEqual(output,[[]]);
 const matching={id:'remote',type:'text',text:'Equation 1'};
 elements=[matching];onChange();onChange();onChange();assert.equal(jobs.size,1);
 flush();assert.equal(reads,2);assert.deepEqual(output.at(-1),[{id:'remote',text:'Equation 1'}]);
 elements=[{...matching,x:10}];onChange();flush();
 assert.equal(output.length,2,'Unrelated scene changes must not publish the same search results');
 elements=[{...matching,text:'Equation 2'}];onChange();flush();
 assert.deepEqual(output.at(-1),[{id:'remote',text:'Equation 2'}]);
 elements=[{...matching,isDeleted:true}];onChange();flush();
 assert.deepEqual(output.at(-1),[]);
 onChange();assert.equal(jobs.size,1);stop();flush();
 assert.equal(jobs.size,0);assert.equal(onChange,null);assert.equal(reads,5);
 watchTextMatches(api,'   ',rows=>output.push(rows),scheduler)();
 assert.equal(onChange,null);assert.equal(reads,5,'No subscription or scan for an empty search');
});

test('camera zoom preserves center and bounds scale without touching scene',()=>{
 const app={width:800,height:600,scrollX:-100,scrollY:40,zoom:{value:1}};
 const before=cameraView(app),after=cameraView({...app,...cameraZoom(app,.25)});
 assert.equal(before.x+before.width/2,after.x+after.width/2);
 assert.equal(before.y+before.height/2,after.y+after.height/2);
 assert.equal(after.zoom,1.25);
 assert.equal(cameraZoom(app,-10).zoom.value,.1);
 assert.equal(cameraZoom(app,100).zoom.value,10);
 assert.deepEqual(cameraAt(app,1000,2000),{scrollX:-600,scrollY:-1700,zoom:{value:1}});
 assert.equal(cameraView({...app,width:0}),null);
});
test('overview projects actual viewport and rotated content, ignores deleted items and bounds rendering',()=>{
 const app={width:800,height:600,scrollX:0,scrollY:0,zoom:{value:1}};
 const elements=[{x:1200,y:-300,width:100,height:400,angle:Math.PI/2,type:'rectangle'},
 {x:1e6,y:1e6,width:1,height:1,isDeleted:true},...Array.from({length:220},(_,i)=>({x:i*10,y:30,width:5,height:7}))];
 const map=mapOverview(elements,app);assert.equal(map.marks.length,180);assert.ok(map.left<=0&&map.top<0);
 assert.ok(map.view.x>=0&&map.view.x+map.view.width<=232.001);
 const point=overviewPoint(map,map.view.x+map.view.width/2,map.view.y+map.view.height/2);
 assert.ok(Math.abs(point.x-400)<1e-6&&Math.abs(point.y-300)<1e-6);
 assert.ok(map.scale>.01);assert.ok(map.marks[0].width>map.marks[0].height);
 assert.equal(mapOverview([], {...app,zoom:{value:0}}),null);
 assert.equal(mapOverview([],app).marks.length,0);
});

test('board labels are actual display-only context; pupil role never receives teacher roster',()=>{
 const record={title:'  Синтетическая пара  ',roster:['Первый ученик',' Второй ученик ','']};
 assert.deepEqual(boardDisplayContext(record,'teacher'),{title:'Синтетическая пара',roster:['Первый ученик','Второй ученик'],rosterLimited:false});
 assert.deepEqual(boardDisplayContext(record,'student'),{title:'Синтетическая пара',roster:[],rosterLimited:false});
 assert.equal(boardDisplayContext(null,'teacher').title,'');
 assert.equal(boardDisplayContext({roster:Array(101).fill('Synthetic')},'teacher').rosterLimited,true);
});
