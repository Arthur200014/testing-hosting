import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { TeacherLessonView } from '../../contracts/teacher-read.generated';

export type AgendaRow = Readonly<{ id: TeacherLessonView['id']; label: string; time: string }>;
export type AgendaModel = Readonly<{ day: string; date: string; rows: readonly AgendaRow[] }>;

function Icon({name}: {name: 'calendar' | 'arrow' | 'plus'}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'calendar' ? <><rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M7 3v5M17 3v5M3.5 10h17"/></> :
      name === 'arrow' ? <path d="M6 18 18 6M7 6h11v11"/> : <path d="M12 4v16M4 12h16"/>}
  </svg>;
}

// The cabinet owns authentication, requests, mutations, routing and actions.
function Agenda({model}: {model: AgendaModel}) {
  return <>
    <header className="home-panel-head"><h2>Расписание на сегодня, {model.date}</h2><button className="home-circle" type="button" data-home-action="add-lesson" aria-label="Добавить занятие"><Icon name="plus"/></button></header>
    <div className="home-event-list">{model.rows.length ? model.rows.map(row=>
      <div className="home-event" key={row.id}><Icon name="calendar"/><div><strong>Занятие: {row.label}</strong><small>{row.time}</small></div><button type="button" className="home-circle" data-home-action="lesson" data-home-lesson={row.id} aria-label={'Открыть занятие: '+row.label}><Icon name="arrow"/></button></div>
    ) : <div className="home-event home-empty"><Icon name="calendar"/><span>На сегодня занятий нет</span></div>}</div>
    <button type="button" className="home-button home-outline" data-home-action="calendar">Открыть ленту событий</button>
  </>;
}

export function mountAgenda(column: HTMLElement, model: AgendaModel): () => void {
  const root = createRoot(column);
  try {
    flushSync(()=>root.render(<Agenda model={model}/>));
    column.dataset.sa06Agenda='1';
  } catch (error) {
    root.unmount();
    throw error;
  }
  return () => { root.unmount(); delete column.dataset.sa06Agenda; };
}

export {mountRoster,mountProfile} from './students';

export {mountClasses,mountMonth} from './calendar-classes';

export {mountDay,mountWeek} from './calendar-time-grids';

export {mountDetailTabs,mountGroupRoster,mountNearest,mountRules,mountClassLessons,mountLessonHero,mountLessonParticipants} from './class-detail';

export {mountMaterialRows,mountProgramRows,mountLessonTopics} from './class-content';

export {mountHomeworkQueue,mountHomeworkTemplates} from './homework';

export {mountContextAssignments,mountContextTemplates} from './context-homework';

export {mountHomeworkRecipients,mountHomeworkCompose} from './homework-compose';

export {mountContextTaskForm,mountContextAssignForm} from './context-homework';
export {mountHomeworkDetail} from './homework-detail';

export {mountLibraryResults,mountLibraryFolderHeader,mountLibraryFolders,mountLibraryManagement,mountRecordingResults,mountRecordingClasses,mountLibraryFolderForm,mountLibraryAttachForm,mountLibraryAssignForm,mountFileUploadForm,mountRecordingForm} from './library';

export {mountResults} from './results';

export {mountFinanceHistory,mountFinanceHeat,mountFinanceChartPanel,mountFinanceDialogChart} from './finance';

export {mountFinanceToolbar,mountFinanceSummary,mountFinanceMiddle,mountFinanceAverages,mountFinancePlanned,mountFinanceActions,mountFinanceWallet,mountFinanceIncome} from './finance-summary';

export {mountBillingForm,mountReportHeader,mountReportIntro,mountReportMetrics,mountReportPanels} from './billing-report';

export {mountBillingList,mountInvoicePayments} from './billing-lists';

export {mountClassStats,mountArchiveCards} from './class-stats';

export {mountAccountForm,mountAccountRows} from './account';

export {mountStudentWorks,mountRepresentativeLessons} from './student-cabinet';

export {mountStudentAssets} from './student-assets';

export {createTeacherQueryReads} from './teacher-query-reads';
