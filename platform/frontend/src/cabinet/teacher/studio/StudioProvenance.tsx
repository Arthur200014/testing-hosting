import {useEffect,useMemo,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {localZone} from '../../shared/local-time';
import type {TeacherCabinetController} from '../mount-controller';
import type {CompositionReceipt} from './studio-plan-api';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

const labels:Record<string,string>={theory:'Теория',template:'Интерактивный шаблон','private-source':'Личный TXT','studio-version':'Опубликованный урок','practice-task':'Условие из банка','skill-theory':'Теория из навыков','teacher-pdf-transcript':'PDF: транскрипция учителя','native-game':'Нативная игра (авторская)','native-game-version':'Готовая игра из урока'};
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});
type State={kind:'closed'|'loading'|'absent'|'error'}|{kind:'ready';receipt:CompositionReceipt};
export function StudioProvenance({host,lessonId,revision,kind='draft',auto=false,dirty=false,manual=false,shared}:{shared:StudioAuthorBridge;host:TeacherCabinetController;lessonId:string;revision:number;kind?:'draft'|'versions';auto?:boolean;dirty?:boolean;manual?:boolean}){
 const api=useMemo(()=>shared.createStudioPlanApi(host.authorizedRequest),[host]);
 const [query,setQuery]=useState(auto?1:0),[state,setState]=useState<State>({kind:auto?'loading':'closed'});
 useEffect(()=>{
  if(!query)return;const ctrl=new AbortController();setState({kind:'loading'});
  void api.receipt(lessonId,kind,revision,ctrl.signal).then(result=>{
   if(!ctrl.signal.aborted)setState(result?{kind:'ready',receipt:result}:{kind:'absent'});
  },()=>{if(!ctrl.signal.aborted)setState({kind:'error'});});
  return()=>ctrl.abort();
 },[api,query,lessonId,kind,revision]);
 return <section className="tas-studio-compose-provenance" aria-label="Происхождение редакции">
  {dirty?<p>Несохранённые ручные правки не подтверждены. Квитанция относится только к сохранённой редакции.</p>:manual?<p>Последняя редакция сохранена вручную без переноса квитанции.</p>:null}
  {state.kind==='closed'&&<Button onClick={()=>setQuery(q=>q+1)}>Проверить происхождение</Button>}
  {state.kind==='loading'&&<LoadingState>Проверяем квитанцию редакции…</LoadingState>}
  {state.kind==='error'&&<ErrorState>Не удалось проверить квитанцию. Сервер не подтвердил происхождение. <Button onClick={()=>setQuery(q=>q+1)}>Повторить проверку</Button></ErrorState>}
  {state.kind==='absent'&&<p role="status">Для этой редакции сервер не предоставил квитанцию плана. Это не подтверждённая привязка к источникам.</p>}
  {state.kind==='ready'&&<><strong role="status">Квитанция плана подтверждена сервером</strong><p>Редакция {state.receipt.draftRevision}{state.receipt.version!==null?' · версия '+state.receipt.version:''} · учитель подтвердил проверку {date.format(new Date(state.receipt.reviewedAt))}.</p>
   <details><summary>Посмотреть этапы и сведения об источниках</summary>
    <p>{state.receipt.definition.title} · {state.receipt.definition.minutes} мин</p>
    <ol>{state.receipt.definition.steps.map(step=><li key={step.id}>{labels[step.kind]??step.kind} · {step.minutes} мин</li>)}</ol>
    {state.receipt.sourcePins.length>0&&<ul>{state.receipt.sourcePins.map(pin=><li key={pin.stepId}><strong>{labels[pin.kind]??pin.kind}</strong>{pin.revision!==null?' · редакция '+pin.revision:''}{pin.chunkIndex!=null?' · фрагмент '+(pin.chunkIndex+1):''}{pin.blockIndex!=null?' · блок '+(pin.blockIndex+1)+(pin.kind==='native-game-version'?' · точная версия':' · импорт, требует проверки'):''}<br/><small>Идентификатор <code>{pin.sourceId}</code></small><br/><small>SHA-256 <code>{pin.sha256}</code></small>{pin.blockSha256&&<><br/><small>SHA-256 блока <code>{pin.blockSha256}</code></small></>}{pin.reviewStatus==='teacher-transcript-unverified'&&<><br/><small>PDF · заявлено страниц: {pin.declaredPages}. Оригинал закреплён по хэшу, эквивалентность транскрипции не подтверждена.</small><br/><small>SHA-256 транскрипции <code>{pin.transcriptSha256}</code></small></>}</li>)}</ul>}
    <p><small>План SHA-256 <code>{state.receipt.definitionSha256}</code><br/>Документ SHA-256 <code>{state.receipt.documentSha256}</code></small></p>
    <p>Квитанция подтверждает точную сборку и отметку учителя, но не независимую методическую экспертизу, не текущую доступность исходников и не оценку ученика.</p>
   </details>
  </>}
 </section>;
}
