import {useRef,type ReactNode} from 'react';
import {useSectionMotion} from '../shared/motion';
import {useReadReveal} from '../shared/ReadState';
import type {TeacherHomeAction} from './home-data';
import type {CalendarAction} from './calendar-route';
import type {PeriodAction} from './calendar-period-route';
import type {LibraryAction} from './library';
import type {StudentAction} from './students';
import {TeacherHomeRoute} from './home-route';
import {CalendarPlanner,TeacherCalendarDay} from './calendar-route';
import {TeacherCalendarPeriod} from './calendar-period-route';
import {TeacherLibraryRoute} from './library';
import {TeacherStudentsRoute} from './students';
import {TeacherFinanceRoute} from './finance';
import {TeacherReportRoute} from './report';
import type {FinanceData} from './finance';
import type {StudentData} from './students';
import type {ReportData} from './report';
import {createTeacherCabinetController} from './mount-controller';
import type {TeacherCabinetController,TeacherControllerOptions,TeacherSnapshot,TeacherFeatureRoute} from './mount-controller';
type ShellController={subscribe:(fn:()=>void)=>()=>void;getSnapshot:()=>TeacherSnapshot;navigate:(r:string)=>void;retry:()=>void;logout:()=>void};
type ShellMountArguments={controller:ShellController;renderRoute:(s:TeacherSnapshot)=>ReactNode;renderEntry:(s:TeacherSnapshot)=>ReactNode;renderError:(s:TeacherSnapshot,retry:()=>void)=>ReactNode;renderAppearanceControl?:(s:TeacherSnapshot)=>ReactNode;wrapAppearance?:(content:ReactNode,s:TeacherSnapshot)=>ReactNode};
export type TeacherFeatureContext={snapshot:TeacherSnapshot;controller:TeacherCabinetController};
export type TeacherRoutePresenter=(snapshot:TeacherSnapshot,controller:TeacherCabinetController)=>ReactNode;
export type MountTeacherOptions=Omit<TeacherControllerOptions,'features'>&{
 // Supply the shared mountCabinet implementation; it owns the single React root.
 mountShell:(root:HTMLElement,options:ShellMountArguments)=>()=>void;
 authEntry:(snapshot:TeacherSnapshot,controller:TeacherCabinetController)=>ReactNode;
 features:Partial<Record<TeacherFeatureRoute,TeacherRoutePresenter>>;
 renderAppearanceControl?:(snapshot:TeacherSnapshot,controller:TeacherCabinetController)=>ReactNode;
 wrapAppearance?:(content:ReactNode,snapshot:TeacherSnapshot,controller:TeacherCabinetController)=>ReactNode;
 printReport:(membershipId:string)=>void;connectController?:(controller:TeacherCabinetController)=>(()=>void)|void;
};
function NestedRoute({snapshot:s,children}:{snapshot:TeacherSnapshot;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null),feature=s.feature;
 // Do not fade the board/video/interactive DOM or replay on modal intent, typing, or response refresh.
 const semantic=s.routeId==='overview'?(feature?.kind==='class'?feature.target.classKind+':'+feature.target.classId:feature?.kind==='lesson'?'lesson:'+feature.lessonId:'list'):
  s.routeId==='lessons'?s.calendar.mode:
  s.routeId==='students'?s.student.card?s.student.card.membershipId+':'+s.student.card.tab+':'+(s.student.card.workSource??''):'list':'fixed';
 const safe=s.routeId!=='boards'&&s.routeId!=='formula17'&&feature?.kind!=='board'&&!(s.routeId==='library'&&s.library.section==='interactives');
 const view=useRef({route:s.routeId,semantic,serial:0});
 // The shell already animates principal navigation. Preserve the existing
 // presenter identity (notably shared FinanceRoute across its own pages).
 if(view.current.route!==s.routeId)view.current={route:s.routeId,semantic,serial:view.current.serial};
 else if(view.current.semantic!==semantic)view.current={route:s.routeId,semantic,serial:view.current.serial+(safe?1:0)};
 useSectionMotion(view.current.serial,ref,{kind:'panel'});
 useReadReveal(safe?s.status:'ready',ref,s.routeId+':'+semantic);
 return <div ref={ref} data-tas-route-outlet>{children}</div>;
}
const mounted=new WeakMap<HTMLElement,()=>void>();
let activeTeacherMount:HTMLElement|null=null;
function Unavailable({message,retry}:{message:string;retry?:()=>void}){return <section aria-label="Состояние раздела"><p role="status">{message}</p>{retry&&<button type="button" onClick={retry}>Повторить</button>}</section>;}
function choosePresenter(s:TeacherSnapshot,controller:TeacherCabinetController,options:MountTeacherOptions):ReactNode{
 const retry=()=>void controller.refresh(true);
 if(!s.scope)return <Unavailable message="Войдите в кабинет."/>;
 // Scope key changes unmount old local drafts and never reuse previous-account state.
 const key=s.scope.workspaceId+':'+s.scope.teacherId+':'+s.scope.role+':'+s.scope.restricted+':'+s.scope.financeRead+':'+s.scope.financeWrite;
 switch(s.routeId){
 case 'home':{
  const plan=s.calendar.homePlan;
  const profileName=(s.data.profile as {displayName?:unknown}|undefined)?.displayName;
  const teacherName=typeof profileName==='string'&&profileName.trim()?profileName.trim():undefined;
  return s.homeReader?<>{s.calendar.homePlanSaved&&<p role="status" className="tas-home-plan-notice">Занятие запланировано.</p>}<TeacherHomeRoute key={key} teacherName={teacherName} reader={s.homeReader} canCreateClass={!s.scope.restricted&&!!options.features.overview} onAction={async (a:TeacherHomeAction)=>{await controller.homeAction(a);}}/>{plan&&<CalendarPlanner model={plan.model} seed={plan.seed} save={controller.savePlan} onCancel={()=>controller.finishHomePlan()} onSaved={()=>controller.finishHomePlan(true)} onRetry={()=>void controller.loadHomePlan(true)} registerLeaveGuard={controller.registerLeaveGuard}/>}</>:<Unavailable message="Главная ещё не загружена." retry={retry}/>;
 }
 case 'lessons':{
  const c=s.calendar;
  const props={model:c.model,registerLeaveGuard:controller.registerLeaveGuard,onAction:async(a:CalendarAction|PeriodAction)=>{await controller.calendarAction(a);},save:controller.savePlan,refresh:()=>controller.refresh()};
  return c.mode==='day'?<TeacherCalendarDay key={key} {...props} today={s.today} miniDay={c.miniDay} miniStatus={c.miniStatus} seed={c.seed} onSeedConsumed={controller.consumeCalendarSeed}/>:<TeacherCalendarPeriod key={key+':'+c.mode} {...props} mode={c.mode} today={s.today} miniDay={c.miniDay} miniStatus={c.miniStatus}/>;
 }
 case 'library':{
  const l=s.library;
  return <>{s.notice==='Шаблон создан.'&&<p role="status">{s.notice}</p>}<TeacherLibraryRoute key={key} {...{context:s.context??null}} data={l.data} filters={l.filters} page={l.page} section={l.section} uploadRequested={l.uploadRequested} onUploadRequestConsumed={controller.consumeLibraryUploadRequest} interactives={l.section==='interactives'?options.features.libraryInteractives?.(s,controller):undefined} recordingContext={l.recordingContext} canCreateTemplate={!s.scope.restricted&&!!options.features.homework} canCreateLink={!!options.features.overview} status={s.status} interactiveEnabled={!!options.features.libraryInteractives&&(typeof options.interactiveEnabled==='function'?options.interactiveEnabled():options.interactiveEnabled===true)} onAction={async(a:LibraryAction)=>{await controller.libraryAction(a);}} write={controller.write} upload={controller.upload} download={controller.download} readProtectedBlob={controller.readProtectedBlob} recordingSource={controller.recordingSource} registerLeaveGuard={controller.registerLeaveGuard} refresh={()=>controller.refresh()}/>{s.feature?.kind==='homework'&&s.feature.action==='create-template'&&options.features.homework?.(s,controller)}</>;
 }
 case 'students':return <TeacherStudentsRoute key={key} data={s.data as StudentData} card={s.student.card} status={s.status} workStatus={s.student.workStatus} feedbackStatus={s.student.feedbackStatus} restricted={s.scope.restricted} financeRead={s.scope.financeRead} onAction={async(a:StudentAction)=>{await controller.studentAction(a);}} registerLeaveGuard={controller.registerLeaveGuard} write={controller.write} refresh={()=>controller.refresh()} homeworkAttachments={controller.homeworkAttachments}/>;
 case 'report':if(s.reportMode==='pupil')return <TeacherReportRoute key={key} data={s.data as ReportData} student={s.selectedReportStudent} restricted={s.scope.restricted} status={s.status} onStudent={controller.selectReportStudent} retry={retry} print={options.printReport} readExport={controller.readReportExport} back={{label:controller.reportBackLabel(),onBack:()=>void controller.returnFromReport()}}/>;
 // Falls through to analytics for the primary report tab.
 case 'invoices':case 'subscriptions':return <TeacherFinanceRoute shellNavigation key={key} data={s.data as FinanceData} route={s.routeId==='report'?'analytics':s.routeId} state={s.finance.state} today={s.today} read={s.scope.financeRead} writeAllowed={s.scope.financeWrite} restricted={s.scope.restricted} status={s.status} paymentsLoading={s.finance.paymentsLoading} paymentsError={s.finance.paymentsError} initialInvoiceId={s.finance.initialInvoiceId} createInvoice={s.finance.createInvoice} initialLedger={s.finance.initialLedger} onAction={controller.financeAction} registerLeaveGuard={controller.registerLeaveGuard} write={controller.write} refresh={()=>controller.refresh()}/>;
 case 'overview':{
  if(s.feature?.kind==='lesson')return options.features.lesson?.(s,controller)??<Unavailable message="Журнал занятия ещё не подключён."/>;
  return options.features.overview?.(s,controller)??<Unavailable message="Раздел классов ещё не подключён."/>;
 }
 default:return options.features[s.routeId]?.(s,controller)??<Unavailable message="Этот раздел пока недоступен в React-кабинете."/>;
 }
}
/**
 * Standalone role root intended for single-owner admission by the canonical host.
 * No automatic mount, no HTML rewrite, no concurrent legacy controller.
 * The embedding entrypoint must first dispose any old owner before calling this.
 */
export function mountTeacherCabinet(root:HTMLElement,options:MountTeacherOptions):()=>void{
 if(activeTeacherMount!==null||mounted.has(root))throw Error('Teacher cabinet already mounted');
 const controller=createTeacherCabinetController({...options,features:Object.keys(options.features) as TeacherFeatureRoute[]});
 const shellController:ShellController={subscribe:controller.subscribe,getSnapshot:controller.getSnapshot,navigate:route=>{void controller.navigate(route).catch(()=>{});},retry:()=>void controller.retry(),logout:()=>void controller.logout().catch(()=>{})};
 let unmount:()=>void;let disconnect:(()=>void)|void=undefined;
 try{disconnect=options.connectController?.(controller);unmount=options.mountShell(root,{controller:shellController,renderRoute:s=><>{s.notice==='Раздел или запись недоступны.'&&<p role="status">{s.notice}</p>}<NestedRoute snapshot={s}>{choosePresenter(s,controller,options)}</NestedRoute></>,renderEntry:s=>options.authEntry(s,controller),renderError:s=>options.authEntry(s,controller),renderAppearanceControl:options.renderAppearanceControl?s=>options.renderAppearanceControl!(s,controller):undefined,wrapAppearance:options.wrapAppearance?(content,s)=>options.wrapAppearance!(content,s,controller):undefined});}
 catch(error){disconnect?.();controller.dispose();throw error;}
 let active=true;
 const dispose=()=>{if(!active)return;active=false;try{unmount();}finally{disconnect?.();controller.dispose();mounted.delete(root);if(activeTeacherMount===root)activeTeacherMount=null;}};
 mounted.set(root,dispose);activeTeacherMount=root;
 void controller.start();
 return dispose;
}
