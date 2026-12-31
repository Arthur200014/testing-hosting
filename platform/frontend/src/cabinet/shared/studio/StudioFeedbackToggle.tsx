import {useEffect,useState} from 'react';
import {studioFeedback} from './studio-feedback-audio';

export function StudioFeedbackToggle(){
 const [enabled,setEnabled]=useState(studioFeedback.enabled);
 useEffect(()=>studioFeedback.subscribe(setEnabled),[]);
 return <button type="button" data-tas-button="secondary" data-studio-feedback-toggle aria-label="Звуки проверки" aria-pressed={enabled} onClick={()=>studioFeedback.setEnabled(!enabled)} style={{minHeight:44,whiteSpace:'nowrap'}}>Звук проверки: {enabled?'вкл.':'выкл.'}</button>;
}
