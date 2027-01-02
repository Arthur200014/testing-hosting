// In-memory fixture for existing role/placement/browser regression tests. No production writes.
export function makePracticeAttemptFixture(resolveTask,onCheck){
 const attempts=new Map();
 function result(a){const answered=a.answers.filter(x=>x.rows?.some(r=>r.some(c=>c.trim()))||x.answer?.trim()).length,correct=a.answers.filter(x=>x.checked&&x.correct===true).length,incorrect=a.answers.filter(x=>x.checked&&x.correct===false).length,manual=a.answers.filter(x=>x.checked&&x.kind==='manual').length;return {total:a.tasks.length,answered,correct,incorrect,manual,unchecked:answered-correct-incorrect-manual};}
 const reply=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 return async function handle(route){const u=new URL(route.request().url()),p=u.pathname.match(/\/student\/practice\/attempts(?:\/([a-f0-9-]{36})(?:\/(save|finish))?)?$/i);if(!p)return false;const body=route.request().method()==='POST'?route.request().postDataJSON():null;
  if(!p[1]&&!body){const offset=Number(u.searchParams.get('offset'))||0,items=[...attempts.values()].reverse().map(({tasks,answers,...a})=>({...a,result:result({tasks,answers})}));await reply(route,{total:items.length,offset,limit:30,items:items.slice(offset,offset+30)});return true;}
  if(!p[1]){const now=new Date().toISOString();const a=attempts.get(body.id)??{...body,minutes:body.minutes??null,variantId:body.variantId??null,index:0,version:0,status:'in_progress',createdAt:now,updatedAt:now,completedAt:null,answers:[]};attempts.set(a.id,a);await reply(route,{...a,result:result(a)});return true;}
  const a=attempts.get(p[1]);if(!a){await reply(route,{},404);return true;}if(body&&body.version!==a.version){await reply(route,{code:'attempt_version_conflict'},409);return true;}
  if(p[2]==='save'){if(body.position!==undefined){const t=resolveTask(a.tasks[body.position]);const answer={position:body.position,kind:t.answerKind,correct:null,checked:body.check===true,...(body.rows?{rows:body.rows}:{answer:body.answer??''})};if(body.check){const pin=a.tasks[body.position],checkBody={revision:pin.revision,...(pin.placementId?{placementId:pin.placementId}:{}),...(body.rows?{rows:body.rows.slice(0,body.rows.findLastIndex(r=>r.some(c=>c.trim()))+1)}:{answer:body.answer})};answer.correct=onCheck(t,checkBody,route);}
      a.answers=a.answers.filter(x=>x.position!==body.position);a.answers.push(answer);}a.index=body.index;a.version++;a.updatedAt=new Date().toISOString();}
  if(p[2]==='finish'){a.status='completed';a.completedAt=a.updatedAt=new Date().toISOString();a.version++;}
  await reply(route,{...a,result:result(a)});return true;
 };
}
