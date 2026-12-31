import {useId,useState} from 'react';
import {Button} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {StudioMechanicThumbnail} from './StudioMechanicThumbnail';
import {quickDefault,quickGoals,quickPrograms,quickPowerTopic,quickTimes,quickTemplate,quickTemplateTimes,quickRecipes,type QuickSetup} from './studio-quick-plan';

// Four decisions; no fake generator progress or source promises. The route is
// an actual preview of the named authored recipe, not generated lesson content.
const routeRows=[
 ['Теория','Вспоминаем правила','explanation'],
 ['Сортировка','Распределяем примеры','math-sort'],
 ['Детектив ошибок','Исправляем ошибки','detective'],
 ['Проверка','Открываем код','safe'],
] as const;
function Segment<T extends string|number>({label,choices,value,select}:{label:string;choices:readonly (readonly [T,string])[];value:T;select:(v:T)=>void}){
 return <div className="tas-studio-quick-seg" aria-label={label}>{choices.map(([v,name])=><Button key={v} type="button" aria-pressed={value===v} onClick={()=>select(v)}>{name}</Button>)}</div>;
}
export function StudioQuickForm({onSubmit}:{onSubmit:(setup:QuickSetup)=>void}){
 const [setup,setSetup]=useState<QuickSetup>(quickDefault),template=quickTemplate(setup.topic),supported=quickPowerTopic(setup.topic)||!!template,sample=!setup.topic.trim(),times=template?quickTemplateTimes(setup):quickTimes(setup);
 const topics=useId();
 const route=template?[['Разбор','Наглядное правило',template[2]],['Практика','Второй пример','guided-check']] as const:routeRows;
 const change=(value:Partial<QuickSetup>)=>setSetup(s=>({...s,...value}));
 return <div className="tas-studio-quick-grid" data-studio-quick="">
  <form className="tas-studio-quick-form" aria-label="Собрать урок" onSubmit={e=>{e.preventDefault();if(setup.topic.trim())onSubmit({...setup,topic:setup.topic.trim()});}}>
   <h2>Соберите урок</h2>
   <label>Тема урока<input required maxLength={140} value={setup.topic} onChange={e=>change({topic:e.target.value})} placeholder="Свойства степеней" list={topics}/><datalist id={topics}><option value="Свойства степеней"/>{quickRecipes.map(r=><option key={r[0]} value={r[3][0]} label={r[1]}/>)}</datalist></label>
   <div className="tas-studio-quick-pair">
    <label>Программа<TasSelect value={setup.program} onChange={e=>change({program:e.target.value as QuickSetup['program']})}>{quickPrograms.map(([id,label])=><option key={id} value={id}>{label}</option>)}</TasSelect></label>
    <div><span className="tas-studio-quick-label">Длительность</span><Segment label="Длительность" choices={([30,45,60] as const).map(n=>[n,n+' мин'])} value={setup.duration} select={duration=>change({duration})}/></div>
   </div>
   <div><span className="tas-studio-quick-label">Что освоим?</span><Segment label="Цель сборки" choices={quickGoals.map(g=>[g,g])} value={setup.goal} select={goal=>change({goal})}/></div>
   <div className="tas-studio-quick-source"><div><strong>Материалы</strong><small>По желанию</small></div><Segment label="Материалы" choices={[['bank','Из банка'],['txt','TXT'],['pdf','PDF']]} value={setup.source} select={source=>change({source:setup.source===source?'none':source})}/></div>
   <p className="tas-studio-quick-note">{setup.source==='none'?'Без ИИ.':'Выберите материал после настройки.'}</p>
   <div className="tas-studio-quick-footer"><small>{!sample&&!supported?'Ручная сборка.':'Шаблон можно изменить.'}</small><Button type="submit" variant="primary" disabled={!setup.topic.trim()}>Собрать урок <span aria-hidden="true">→</span></Button></div>
  </form>
  <aside className="tas-studio-quick-journey" aria-label="Маршрут урока">
   <small>КАК БУДЕТ ВЫГЛЯДЕТЬ</small><h2>Маршрут урока</h2>
   {sample||supported?<><p>{sample?'Пример: свойства степеней':template?.[1]??setup.topic} · {setup.duration} мин</p><ol>{route.map(([name,description,kind],i)=><li key={name}><span className="tas-studio-quick-art" aria-hidden="true"><StudioMechanicThumbnail kind={kind}/></span><div><strong>{name}</strong><small>{description}</small></div><span>{times[i]} мин</span></li>)}</ol>{setup.source!=='none'&&<small>+ 5 мин на выбранный материал</small>}<div className="tas-studio-quick-journey-foot">Этапы можно изменить.</div></>:<><p>Для этой темы нет шаблона.</p><div className="tas-studio-quick-manual"><strong>Ручной план</strong><span>Добавьте свои этапы и игры.</span></div></>}
  </aside>
 </div>;
}
