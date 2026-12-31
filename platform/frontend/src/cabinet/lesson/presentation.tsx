import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {createElement,Fragment,useLayoutEffect,useState,type MutableRefObject,type ReactElement} from 'react';import './presentation.css';
import {bindBoardChromeTheme} from './board-theme';
// @ts-expect-error Existing independently pinned board UI module owns presentation-only chrome.
import {renderLessonShell} from '../../../../lesson-board-ui.mjs';
export type LessonView='room'|'board'|'materials'|'tasks'|'interactives'|'interactive-picker';
export type LessonWorkspaceHandle=Readonly<{select:(view:LessonView)=>void;dispose:()=>void}>;
/** The already authenticated board controller owns the dialog, iframe, permissions, token, keyboard/cancel, confirmation and final close. */
export type ExistingLessonPresentation=Readonly<{
 dialog:HTMLDialogElement;
 frame:HTMLIFrameElement;
 backLabel:string;
 contextTitle:string;
 contextKind:string;
 requestClose:()=>boolean;
 initialView?:'board'|'interactives';
 mountCompanion?:(slot:HTMLElement,footer:HTMLElement)=>()=>void;
 mountWorkspace?:(host:HTMLElement)=>LessonWorkspaceHandle|null;
 mountInteractiveWorkspace?:(host:HTMLElement,showView:(view:'board'|'interactives')=>void)=>LessonWorkspaceHandle|null;
}>;
type Slots={back:HTMLButtonElement|null;frame:HTMLDivElement|null;companion:HTMLDivElement|null;content:HTMLDivElement|null;footer:HTMLElement|null;interactives:HTMLDivElement|null;selectView:((view:LessonView)=>void)|null};
const backdropChanged=()=>document.dispatchEvent(new Event('tas:lesson-backdrop-change'));
type LessonTab=Exclude<LessonView,'interactive-picker'>;
function LessonShell({input,hasWorkspace,hasInteractives,slots,changeView}:{input:ExistingLessonPresentation;hasWorkspace:boolean;hasInteractives:boolean;slots:MutableRefObject<Slots>;changeView:(view:LessonView)=>void}){const combined=!!input.mountCompanion||hasInteractives,[view,setView]=useState<LessonView>(input.initialView==='interactives'&&input.mountInteractiveWorkspace?'interactives':'board'),[collapsed,setCollapsed]=useState(false);const tabs:readonly LessonTab[]=[...(input.mountCompanion?['room' as const]:[]),'board',...(hasInteractives?['interactives' as const]:[]),...(hasWorkspace?['materials','tasks'] as const:[])];useLayoutEffect(()=>{backdropChanged();},[view]);function choose(next:LessonView){if(next===view||!(next==='interactive-picker'?hasInteractives:tabs.includes(next)))return;changeView(next);setView(next);}
 useLayoutEffect(()=>{slots.current.selectView=choose;return()=>{slots.current.selectView=null;};});
 return renderLessonShell(createElement,Fragment,{input,combined,view,collapsed,tabs,slots,choose,toggleCollapsed:()=>setCollapsed(value=>!value)}) as ReactElement;
}
const presentations=new WeakSet<HTMLDialogElement>();
/**
 * A presenter for the *one* existing board host, not a second board/session.
 * `frame` has already been created and security/load listeners attached by the
 * caller, but must be disconnected. The caller appends the dialog, invokes
 * showModal(), then calls activate(). The caller still owns `requestClose`,
 * its unsaved confirmation, Escape/shortcut listeners and focus restoration.
 * On close: presenter.dispose() first, then native dialog close/remove.
 */
export function mountLessonPresentation(input:ExistingLessonPresentation){if(presentations.has(input.dialog)||input.dialog.childNodes.length||input.frame.isConnected)throw Error('Lesson host must have one presentation owner.');if(input.frame.ownerDocument!==input.dialog.ownerDocument)throw Error('Lesson frame belongs to another document.');presentations.add(input.dialog);const root=createRoot(input.dialog);const slots:MutableRefObject<Slots>={current:{back:null,frame:null,companion:null,content:null,footer:null,interactives:null,selectView:null}};let unbindTheme:()=>void=()=>{};let workspace:LessonWorkspaceHandle|null=null,interactiveWorkspace:LessonWorkspaceHandle|null=null,releaseCompanion:(()=>void)|null=null,disposed=false,activated=false,view:LessonView=input.initialView==='interactives'&&input.mountInteractiveWorkspace?'interactives':'board';
 const adjust=(next:LessonView)=>{if(disposed||next===view)return;view=next;input.frame.inert=next==='interactive-picker';input.frame.hidden=next!=='board'&&!input.frame.inert;workspace?.select(next);interactiveWorkspace?.select(next);};
 const render=(hasWorkspace:boolean,hasInteractives:boolean)=>flushSync(()=>root.render(<LessonShell input={input} hasWorkspace={hasWorkspace} hasInteractives={hasInteractives} slots={slots} changeView={adjust}/>));
 input.dialog.classList.add('tas-react-lesson-dialog');if(input.mountCompanion)input.dialog.classList.add('tas-board-with-companion');
 try{render(false,!!input.mountInteractiveWorkspace);const {frame,content,companion,footer,interactives}=slots.current;if(!frame)throw Error('Lesson frame slot missing.');input.frame.hidden=view!=='board';input.frame.style.width='100%';input.frame.style.height='100%';input.frame.style.border='0';if(input.mountCompanion||input.mountInteractiveWorkspace)input.frame.id='tas-lesson-workspace-board';if(input.mountCompanion){if(!content||!companion||!footer)throw Error('Lesson companion slots missing.');companion.hidden=true;footer.hidden=true;}unbindTheme=bindBoardChromeTheme(input.frame);frame.append(input.frame);if(input.mountCompanion&&content&&input.mountWorkspace)workspace=input.mountWorkspace(content);if(input.mountInteractiveWorkspace&&interactives)interactiveWorkspace=input.mountInteractiveWorkspace(interactives,next=>slots.current.selectView?.(next));render(!!workspace,!!interactiveWorkspace);workspace?.select(view);interactiveWorkspace?.select(view);}catch(error){unbindTheme();workspace?.dispose();interactiveWorkspace?.dispose();root.unmount();presentations.delete(input.dialog);input.dialog.classList.remove('tas-react-lesson-dialog','tas-board-with-companion');throw error;}
 return {openInteractivePicker(){if(!disposed&&activated&&interactiveWorkspace&&view==='board'){slots.current.selectView?.('interactive-picker');return true;}return false;},closeInteractivePicker(){if(view!=='interactive-picker')return false;slots.current.selectView?.('board');return true;},activate(){if(disposed||activated)return;if(!input.dialog.open)throw Error('Lesson dialog must be open before activating its media owner.');activated=true;backdropChanged();if(input.mountCompanion){const {companion,footer}=slots.current;if(!companion||!footer)throw Error('Lesson companion slots missing.');releaseCompanion=input.mountCompanion(companion,footer);}slots.current.back?.focus();},dispose(){if(disposed)return;disposed=true;unbindTheme();const release=releaseCompanion;releaseCompanion=null;const content=workspace;workspace=null;try{release?.();}finally{try{content?.dispose();}finally{try{interactiveWorkspace?.dispose();}finally{root.unmount();presentations.delete(input.dialog);input.dialog.classList.remove('tas-react-lesson-dialog','tas-board-with-companion');backdropChanged();}}}}};
}
