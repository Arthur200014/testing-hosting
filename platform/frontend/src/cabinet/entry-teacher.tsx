import {contextKey} from './teacher/teacher-context';
import {mountTeacherCabinet as mountRole, type MountTeacherOptions} from './teacher/mount';
import {atlasPresenters, AtlasTeacherTools} from './teacher/integration-atlas';
import {dimensionFeatures, renderDimensionAppearance, wrapDimensionAppearance} from './teacher/integration-dimension';
import {workshopPresenters, openWorkshopHomework, hasWorkshopHomework, type WorkshopOptions} from './teacher/integration-workshop';
import {createTeacherEngineBridge, TeacherCallSlot, TeacherInteractiveHost, loadTeacherStudio, type TeacherEngineBridge} from './teacher/engine-bridge';
import {StudioModuleGate} from './shared/StudioModuleGate';
import {PracticeRouteBoundary} from './shared/practice/PracticeRouteBoundary';
import './teacher-role-entry.css';

const loadPractice=()=>import('./shared/practice/PracticeRoute');

// The admitted host invokes this once, after retiring its native controller.
// Leaf routes receive the one authenticated controller, never a stored bearer.
export type TeacherEntryOptions=Pick<MountTeacherOptions,'apiOrigin'|'requestFetch'|'now'|'sessionFactory'|'confirmDiscard'|'positionStore'> & {
  printReport?:MountTeacherOptions['printReport'];
};
export function mountTeacherCabinet(root:HTMLElement,options:TeacherEntryOptions={apiOrigin:location.origin}):()=>void {
  const formula17=location.hash==='#formula17';
  let engine:TeacherEngineBridge|null=null;
  const board={
    get enabled(){return engine?.board.enabled??false;},
    openClass(id:string,kind:'individual'|'group',returnLabel:string,sourceSelector:string){return engine?.board.openClass(id,kind,returnLabel,sourceSelector)??false;},
    openPersonal(id:string,title:string,sourceSelector:string,onClosed:(maySaveLater:boolean)=>void){return engine?.board.openPersonal(id,title,sourceSelector,onClosed)??false;},
  };
  const atlas=atlasPresenters({formula17,board});
  const dimension=dimensionFeatures({openHomework:openWorkshopHomework,hasHomework:hasWorkshopHomework,openClassBoard:(id,kind,label)=>{if(!board.openClass(id,kind,label,'[data-cabinet-route="overview"]'))throw Error('Доска недоступна.');}});
  const workshop=workshopPresenters({board,
    get renderCallSlot():WorkshopOptions['renderCallSlot']{return engine&&(engine.videoEnabled||engine.compositionEnabled)?(record=>engine?<TeacherCallSlot bridge={engine} lessonId={record.lesson.id}/>:null):undefined;},
    get renderInteractive():WorkshopOptions['renderInteractive']{return engine?.interactiveEnabled?(record=>engine?<TeacherInteractiveHost bridge={engine} lessonId={record.lesson.id} contextRevision={record.lesson.revision}/>:null):undefined;},
  });
  return mountRole(root,{...options,formula17,
    mountShell:atlas.mountShell,authEntry:atlas.authEntry,
    features:{...atlas.features,...dimension,...workshop,
      practice:(snapshot,host)=><PracticeRouteBoundary key={host.scopeKey()+':'+contextKey(snapshot.context)}><StudioModuleGate key={host.scopeKey()} label="Практику" load={loadPractice} render={({PracticeRoute})=><PracticeRoute {...{context:snapshot.context??null,contextScope:host.scopeKey()+':'+contextKey(snapshot.context)}} role="teacher" accountScope={snapshot.scope?"teacher/"+snapshot.scope.workspaceId+"/"+snapshot.scope.teacherId:undefined} transport={{request:(path,opts)=>host.authorizedRequest(path,{method:opts.body===undefined?'GET':'POST',...opts}),readAsset:host.readPracticeAsset}} importPackage={snapshot.scope?.role==='owner'&&location.origin==='https://arthur200014-testing-hosting-8c4e.twc1.net'?host.practiceImportPackage:undefined} auditExport={snapshot.scope?.role==='owner'&&location.origin==='https://arthur200014-testing-hosting-8c4e.twc1.net'?host.practiceAuditExport:undefined}/>}/></PracticeRouteBoundary>,
      studio:(snapshot,host)=><StudioModuleGate key={snapshot.account?.accountId} load={loadTeacherStudio} render={({TeacherStudioRoute})=><TeacherStudioRoute {...{context:snapshot.context??null}} host={host}/>}/>,
      formula17:()=>engine?.interactiveEnabled?<TeacherInteractiveHost bridge={engine}/>:<p role="status">Интерактив недоступен.</p>,
      libraryInteractives:()=>engine?.interactiveEnabled?<TeacherInteractiveHost bridge={engine}/>:<p role="status">Интерактивы недоступны.</p>,
    },
    boardEnabled:()=>board.enabled,interactiveEnabled:()=>engine?.interactiveEnabled??false,
    connectController(controller){engine=createTeacherEngineBridge(controller.enginePort(),{directFormula17:formula17});return ()=>{engine?.dispose();engine=null;};},
    onSessionRenewed:()=>engine?.renew(),
    renderAppearanceControl:(snapshot,controller)=><AtlasTeacherTools controller={controller}>{renderDimensionAppearance(snapshot)}</AtlasTeacherTools>,
    wrapAppearance:wrapDimensionAppearance,
    printReport:options.printReport??(()=>window.print()),
  });
}
