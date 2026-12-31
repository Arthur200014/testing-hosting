import {renderPracticeMathText as math} from '../../shared/practice/math';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {BridgeConfig,BridgeRubric,BridgeRule,StudioProofBridge} from '../../shared/studio/proof-bridge-model';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

export function StudioProofBridgeFields({block,onChange,shared}:{block:StudioProofBridge;onChange:(block:StudioProofBridge)=>void;shared:StudioAuthorBridge}){
 const {config:c,rubric:r}=block,limits=shared.proofBridgeLimits;
 const config=(patch:Partial<BridgeConfig>)=>onChange({...block,config:{...c,...patch}});
 const rubric=(patch:Partial<BridgeRubric>)=>onChange({...block,rubric:{...r,...patch}});
 const toggle=(items:string[],id:string,value:boolean)=>value?[...items,id]:items.filter(i=>i!==id);
 const usedClaims=new Set([...c.givenIds,...c.goalIds,...r.rules.flatMap(x=>[x.claimId,...x.premiseIds])]);
 const usedReasons=new Set(r.rules.map(x=>x.reasonId));
 const changeRule=(id:string,patch:Partial<BridgeRule>)=>rubric({rules:r.rules.map(x=>x.id===id?{...x,...patch}:x)});
 function addRule(){
  const target=c.claims.find(x=>!c.givenIds.includes(x.id));
  const premise=c.givenIds[0],reason=c.reasons[0];
  if(target&&premise&&reason&&r.rules.length<limits.rules)rubric({rules:[...r.rules,{id:crypto.randomUUID(),claimId:target.id,reasonId:reason.id,premiseIds:[premise],hint:''}]});
 }
 return <>
  <label>Название моста<input required maxLength={limits.title} value={c.title} onChange={e=>config({title:e.target.value})}/></label>
  <label>Условие задачи<textarea required maxLength={limits.statement} value={c.statement} rows={3} onChange={e=>config({statement:e.target.value})}/></label>
  <p>Ученик составляет цепочку из выбранных утверждений и теорем. Для каждого допустимого шага задай точную совокупность предпосылок; альтернативные доказательства можно описать несколькими связями.</p>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Утверждения и цели</legend>
   {c.claims.map((claim,i)=><div key={claim.id} style={{display:'grid',gap:6,borderBottom:'1px solid var(--tas-line)',paddingBlock:8}}>
    <div className="tas-studio-actions"><label style={{flex:1,minWidth:0}}>Утверждение {i+1}<textarea required maxLength={limits.label} rows={2} value={claim.label} onChange={e=>config({claims:c.claims.map(x=>x.id===claim.id?{...x,label:e.target.value}:x)})}/></label>
     <IconButton icon="trash" tone="danger" label={'Удалить утверждение '+(i+1)} disabled={c.claims.length<=3||usedClaims.has(claim.id)} onClick={()=>config({claims:c.claims.filter(x=>x.id!==claim.id)})}/></div>
    <label className="tas-studio-check"><input type="checkbox" checked={c.givenIds.includes(claim.id)} disabled={c.goalIds.includes(claim.id)||r.rules.some(x=>x.claimId===claim.id)||!c.givenIds.includes(claim.id)&&c.givenIds.length>=limits.givens} onChange={e=>config({givenIds:toggle(c.givenIds,claim.id,e.target.checked)})}/> Дано</label>
    <label className="tas-studio-check"><input type="checkbox" checked={c.goalIds.includes(claim.id)} disabled={c.givenIds.includes(claim.id)||!c.goalIds.includes(claim.id)&&c.goalIds.length>=limits.goals} onChange={e=>config({goalIds:toggle(c.goalIds,claim.id,e.target.checked)})}/> Обязательная цель</label>
   </div>)}
   <Button disabled={c.claims.length>=limits.claims} onClick={()=>config({claims:[...c.claims,{id:crypto.randomUUID(),label:''}]})}>Добавить утверждение</Button>
  </fieldset>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Математические основания</legend>
   {c.reasons.map((item,i)=><div className="tas-studio-actions" key={item.id}><label style={{flex:1,minWidth:0}}>Основание {i+1}<textarea required rows={2} maxLength={limits.label} value={item.label} onChange={e=>config({reasons:c.reasons.map(x=>x.id===item.id?{...x,label:e.target.value}:x)})}/></label><IconButton icon="trash" tone="danger" label={'Удалить основание '+(i+1)} disabled={c.reasons.length<=2||usedReasons.has(item.id)} onClick={()=>config({reasons:c.reasons.filter(x=>x.id!==item.id)})}/></div>)}
   <Button disabled={c.reasons.length>=limits.reasons} onClick={()=>config({reasons:[...c.reasons,{id:crypto.randomUUID(),label:''}]})}>Добавить основание</Button>
  </fieldset>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Допустимые связи · только учителю</legend>
   {r.rules.map((edge,i)=><details className="tas-studio-compose-maze-node" key={edge.id} open={i===0||undefined}>
    <summary><strong>Связь {i+1}</strong><span>{math(c.claims.find(x=>x.id===edge.claimId)?.label||'Новое утверждение',55)}</span></summary>
    <label>Какой вывод доказан<TasSelect renderLabel={math} value={edge.claimId} onChange={e=>{const target=e.target.value;changeRule(edge.id,{claimId:target,premiseIds:edge.premiseIds.filter(p=>p!==target)});}}>{c.claims.filter(x=>!c.givenIds.includes(x.id)).map((x,j)=><option key={x.id} value={x.id}>{x.label||'Утверждение '+(j+1)}</option>)}</TasSelect></label>
    <label>Какое основание применено<TasSelect renderLabel={math} value={edge.reasonId} onChange={e=>changeRule(edge.id,{reasonId:e.target.value})}>{c.reasons.map((x,j)=><option key={x.id} value={x.id}>{x.label||'Основание '+(j+1)}</option>)}</TasSelect></label>
    <div aria-label={'Предпосылки связи '+(i+1)}><strong>Все необходимые предпосылки</strong>
     {c.claims.filter(x=>x.id!==edge.claimId).map((x,j)=><label className="tas-studio-check" key={x.id}><input type="checkbox" checked={edge.premiseIds.includes(x.id)} disabled={!edge.premiseIds.includes(x.id)&&edge.premiseIds.length>=limits.premises} onChange={e=>changeRule(edge.id,{premiseIds:toggle(edge.premiseIds,x.id,e.target.checked)})}/> {math(x.label||'Утверждение '+(j+1))}</label>)}</div>
    <label>Методическая подсказка<textarea required maxLength={limits.hint} rows={2} value={edge.hint} onChange={e=>changeRule(edge.id,{hint:e.target.value})}/></label>
    <Button disabled={r.rules.length<=1} onClick={()=>rubric({rules:r.rules.filter(x=>x.id!==edge.id)})}>Удалить связь</Button>
   </details>)}
   <Button disabled={r.rules.length>=limits.rules||!c.givenIds.length||!c.claims.some(x=>!c.givenIds.includes(x.id))} onClick={addRule}>Добавить допустимую связь</Button>
  </fieldset>
  <label>Итоговое объяснение<textarea required rows={3} maxLength={limits.explanation} value={r.explanation} onChange={e=>rubric({explanation:e.target.value})}/></label>
  <p>Проверяются только авторские связи. Циклические, недостижимые и не относящиеся к цели утверждения не допускаются; это не автоматическая оценка открытого доказательства.</p>
 </>;
}
