import {createRoot} from 'react-dom/client';
import {useRef,useState} from 'react';
import {Button} from '../src/cabinet/shared/Button';
import {TasSelect} from '../src/cabinet/shared/TasSelect';
import {FormChoices,FormHeading} from '../src/cabinet/shared/FormPresentation';
import {useNativeDialog} from '../src/cabinet/shared/useNativeDialog';
import {useMotionOwner} from '../src/cabinet/shared/motion';
import '../src/appearance/tokens.css';
import '../src/cabinet/controls.css';
import '../src/cabinet/shell.css';
function Dialog({close}:{close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);useNativeDialog(ref);
 return <dialog ref={ref} aria-label="Настройка" onCancel={e=>{e.preventDefault();close()}}><FormHeading icon="settings" title="Настройка"/><TasSelect aria-label="Номер" defaultValue="1"><option value="1">Первый</option><option value="2">Второй</option></TasSelect><Button onClick={close}>Закрыть</Button></dialog>
}
function Fixture(){
 const frame=useRef<HTMLDivElement>(null);useMotionOwner(frame);
 const [choice,choose]=useState('first'),[match,setMatch]=useState(false),[weekly,setWeekly]=useState(false),[opened,setOpened]=useState(false),[theme,setTheme]=useState('mirror'),[motion,setMotion]=useState(true),[payload,setPayload]=useState('');
 const controlStyle={display:'grid',gap:12,maxWidth:420,padding:12};
 return <div data-tas-appearance data-theme-id={theme} data-ui-motion-effective={motion?'on':'off'} style={{minHeight:'100vh'}}><div className="tas-cab-frame" ref={frame} style={{display:'block',width:'100%',padding:12,boxSizing:'border-box'}}><div className="tas-cab-content" style={controlStyle}>
 <button onClick={()=>setTheme(t=>t==='mirror'?'pearl':'mirror')}>Тема</button><button onClick={()=>setMotion(m=>!m)}>Движение</button>
 <form style={{display:'grid',gap:12}} onSubmit={e=>{e.preventDefault();setPayload(JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))))}}>
 <label>Имя<input name="name" required defaultValue="Тест"/></label>
 <label style={{display:'flex',gap:8,alignItems:'center',minHeight:44}}><input type="checkbox" name="match" checked={match} onChange={e=>setMatch(e.currentTarget.checked)}/>Выбрано</label>
 <label style={{display:'flex',gap:8,alignItems:'center',minHeight:44}}><input type="radio" name="mode" value="first" defaultChecked/>Режим А</label>
 <label style={{display:'flex',gap:8,alignItems:'center',minHeight:44}}><input type="radio" name="mode" value="second"/>Режим Б</label>
 <FormChoices label="Тип" value={choice} options={ [['first','Первое'],['second','Второе']] as const } onChange={choose}/>
 <button type="button" role="switch" aria-checked={weekly} onClick={()=>setWeekly(x=>!x)} style={{display:'flex',gap:8,alignItems:'center',minHeight:44}}><svg width="34" height="20" viewBox="0 0 34 20" aria-hidden="true"><rect x=".5" y=".5" width="33" height="19" rx="9.5" fill={weekly?'var(--tas-primary)':'var(--tas-line)'}/><circle cx={weekly?24:10} cy="10" r="7" fill="var(--tas-ink)"/></svg>Повтор</button>
 <TasSelect name="number" aria-label="Вариант" defaultValue="1"><option value="1">Первый вариант</option><option value="2">Второй вариант</option><option value="3">Третий вариант</option><option disabled value="4">Недоступно</option></TasSelect>
 <Button variant="primary" type="submit">Сохранить</Button><Button onClick={()=>setOpened(true)}>Открыть форму</Button>
 </form><output>{payload}</output>{opened&&<Dialog close={()=>setOpened(false)}/>}
 </div></div></div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
