// Generated from teacher-read.openapi.json by generate-client.mjs. Do not edit.

export interface ProgramLookup {
  id: string;
  code: string;
  displayName: string;
}

export interface TeacherStudentView {
  membershipId: string;
  studentId: string;
  studentName: string;
  programId: string;
  programCode: string;
  programName: string;
  importExternalId: string | null;
  grade: string | null;
  groupId: string | null;
  targetScore: string | null;
  targetGrade: string | null;
  initialScore: string | null;
  initialPrimaryScore: string | null;
  initialGrade: string | null;
  parentName: string | null;
  notes: string | null;
}

export interface TeacherClassView {
  id: string;
  title: string;
  description: string;
  kind: string;
  studentMembershipId: string | null;
  studentName: string | null;
  programId: string | null;
  programName: string | null;
  isArchived: boolean;
  createdAt: string;
  durationMinutes: number | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  priceBasis: string | null;
  allowLessonChat: boolean;
  allowPrivateMessages: boolean;
  revision: number;
  coverStyle: string;
  invitationStatus: string | null;
  invitationExpiresAt: string | null;
  invitationAcceptedAt: string | null;
}

export interface TeacherGroupClassView {
  id: string;
  title: string;
  description: string;
  kind: string;
  isArchived: boolean;
  revision: number;
  createdAt: string;
  coverStyle: string;
  capacity: number;
  autoApproveInvites: boolean;
  durationMinutes: number | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  priceBasis: string | null;
  allowLessonChat: boolean;
  allowPrivateMessages: boolean;
  invitationStatus: string | null;
  invitationExpiresAt: string | null;
  members: Array<TeacherGroupMemberView>;
}

export interface TeacherGroupMemberView {
  membershipId: string;
  studentName: string;
  programName: string;
  isApproved: boolean;
}

export interface TeacherLessonView {
  id: string;
  legacyLessonId: string;
  lessonAt: string;
  participants: Array<TeacherLessonParticipantView>;
  revision: string;
  individualClassId: string | null;
  groupClassId: string | null;
  title: string | null;
  description: string | null;
  completedAt: string | null;
  createdAt: string | null;
}

export interface TeacherLessonParticipantView {
  membershipId: string;
  studentId: string;
  programId: string;
  durationMinutes: number;
  taskNumbers: string | null;
  topicComment: string | null;
  attendanceStatus: string;
  reaction: string | null;
  feedback: string | null;
}

export interface TeacherScheduleRuleView {
  id: string;
  classId: string;
  classKind: string;
  daysMask: number;
  startMinute: number;
  durationMinutes: number;
  timeZoneId: string;
  isActive: boolean;
  revision: number;
  startsOn?: string | null;
  endsOn?: string | null;
}

export interface TeacherSubscriptionView {
  membershipId: string;
  studentId: string;
  programId: string;
  packageSize: number;
  resetAt: string | null;
  updatedAt: string;
  lessonPrice: number | null;
  baseLessonCount: number | null;
}

export interface ProfileRow {
  email: string;
  workspace: string;
  role: string;
  displayName: string | null;
}

export interface Settings {
  lessonReminders: boolean;
  overdueInvoiceReminders: boolean;
  paymentRecipient: string | null;
  paymentBank: string | null;
  paymentUrl: string | null;
}

export interface NativeTaskView {
  id: string;
  programId: string;
  title: string;
  prompt: string;
  createdAt: string;
  structured?: boolean;
  items?: Array<StructuredHomeworkPin> | null;
  policy?: StructuredHomeworkPolicy | null;
  supersedesTaskId?: string | null;
  isCurrent?: boolean;
  canEdit?: boolean;
}

export interface NativeAssignmentView {
  id: string;
  taskId: string;
  membershipId: string;
  programId: string;
  title: string;
  prompt: string;
  assignedAt: string;
  deadlineAt: string;
  answer: string | null;
  submittedAt: string | null;
  scorePercent: number | null;
  teacherFeedback: string | null;
  gradedAt: string | null;
  groupClassId: string | null;
  individualClassId: string | null;
  lessonId: string | null;
  assignmentBatchId: string | null;
  structured?: boolean;
}

export interface StudentHomeworkPage {
  items: Array<NativeAssignmentView>;
  total: number;
  page: number;
  pageSize: number;
}

export interface TeacherHomeworkCatalogView {
  id: string;
  programId: string;
  homeworkId: string;
  taskNumber: number;
  name: string;
  url: string;
  isActive: boolean;
  sortOrder: number;
}

export interface TeacherHomeworkAssignmentView {
  id: string;
  membershipId: string;
  studentId: string;
  programId: string;
  assignmentRecordId: string;
  homeworkId: string;
  taskNumber: number;
  name: string;
  url: string;
  assignedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  status: string;
  scorePercent: number | null;
  legacyLessonId: string | null;
}

export interface TeacherHomeworkSubmissionView {
  id: string;
  assignmentId: string;
  membershipId: string;
  studentId: string;
  programId: string;
  scorePercent: number;
  durationSeconds: number;
  completedAt: string;
  isLate: boolean;
}

export interface TeacherTestResultView {
  membershipId: string;
  testId: string;
  testDate: string;
  topicId: string;
  topicName: string;
  taskNumber: number;
  correctCount: number | null;
  totalCount: number | null;
  scorePercent: number;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TeacherLiveTestAttemptView {
  membershipId: string;
  testId: string;
  topic: string;
  taskNumber: number;
  correct: number;
  total: number;
  percent: number;
  completedAt: string;
  durationSeconds: number;
  moscowMonthKey: string;
}

export interface TeacherMockResultView {
  membershipId: string;
  mockId: string;
  mockDate: string;
  variantName: string;
  score: number | null;
  primaryScore: number;
  maxPrimaryScore: number;
  scorePercent: number;
  gradeMark: number | null;
}

export interface TeacherMockTaskView {
  membershipId: string;
  mockId: string;
  mockDate: string;
  taskNumber: number;
  topicId: string;
  topicName: string;
  isCorrect: boolean;
  answered: boolean;
  earnedPoints: number | null;
  maxPoints: number | null;
}

export interface TeacherMockSessionView {
  membershipId: string;
  mockId: string;
  startedAt: string;
  deadlineAt: string;
  status: string;
  submittedAt: string | null;
  primaryScore: number | null;
  maxPrimaryScore: number | null;
  scorePercent: number | null;
  gradeMark: number | null;
}

export interface TeacherLibraryFolder {
  id: string;
  workspaceId: string;
  title: string;
  revision: number;
  createdAt: string;
}

export interface TeacherMaterialView {
  id: string;
  title: string;
  url: string;
  createdAt: string;
  fileId: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  contentType: string | null;
  revision: number;
  folderId: string | null;
  canManage: boolean;
  canReuse: boolean;
}

export interface TeacherClassMaterialView {
  id: string;
  materialId: string;
  individualClassId: string | null;
  groupClassId: string | null;
  title: string;
  url: string;
  createdAt: string;
  fileId: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  contentType: string | null;
}

export interface TeacherLessonMaterialView {
  id: string;
  lessonId: string;
  materialId: string;
  title: string;
  url: string;
  createdAt: string;
  fileId: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  contentType: string | null;
}

export interface TeacherClassTopicView {
  id: string;
  individualClassId: string | null;
  groupClassId: string | null;
  title: string;
  plan: string;
  sortOrder: number;
  createdAt: string;
  completedAt: string | null;
  completionRevision: number;
}

export interface TeacherTopicMaterialView {
  id: string;
  topicId: string;
  materialId: string;
  title: string;
  url: string;
  createdAt: string;
  fileId: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  contentType: string | null;
}

export interface TeacherTopicTaskView {
  id: string;
  topicId: string;
  taskId: string;
  programId: string;
  title: string;
  prompt: string;
  createdAt: string;
}

export interface TeacherLessonTopicSet {
  lessonId: string;
  revision: number;
  topicIds: Array<string>;
}

export interface TeacherRecordingView {
  id: string;
  lessonId: string;
  title: string;
  sourceUrl: string;
  revision: number;
  isAvailable: boolean;
  accessUntil: string | null;
  createdAt: string;
  lessonAt: string;
  lessonTitle: string | null;
  individualClassId: string | null;
  groupClassId: string | null;
}

export interface PriceRow {
  id: string;
  kind: string;
  priceAmount: number | null;
  priceCurrency: string | null;
  priceBasis: string | null;
  revision: number;
  isArchived: boolean;
}

export interface Invoice {
  id: string;
  membershipId: string;
  studentName: string;
  description: string;
  amount: number;
  paid: number;
  dueOn: string | null;
  createdAt: string;
  cancelledAt: string | null;
}

export interface Payment {
  id: string;
  amount: number;
  receivedOn: string;
  note: string | null;
  recordedAt: string;
}

export interface PracticeRow {
  sessionId: string;
  sessionCreatedAt: string;
  mode: string;
  roundId: string;
  membershipId: string;
  attemptCount: number;
  answeredCount: number;
  correctCount: number;
  completedCount: number;
  percent: number;
}

export interface PracticeFeed {
  enabled: boolean;
  truncated: boolean;
  rows: Array<PracticeRow>;
}

export interface DashboardStudentName {
  membershipId: string;
  studentName: string;
}

export interface DashboardDebt {
  membershipId: string;
  name: string;
  amount: number;
}

export interface DashboardDebts {
  day: string;
  total: number;
  items: Array<DashboardDebt>;
}

export interface MemberRow {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
}

export interface InvitationRow {
  id: string;
  email: string;
  expiresAt: string;
}

export interface WorkspaceAccessView {
  members: Array<MemberRow>;
  invitations: Array<InvitationRow>;
}

export interface RecordingSourceView {
  url: string;
}

export interface FeedbackNativeWork {
  id: string;
  membershipId: string;
  title: string;
  assignedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  scorePercent: number | null;
  teacherFeedback: string | null;
}

export interface FeedbackReportData {
  lessons: Array<TeacherLessonView>;
  assignments: Array<TeacherHomeworkAssignmentView>;
  nativeAssignments: Array<FeedbackNativeWork>;
  tests: Array<TeacherTestResultView>;
  liveTests: Array<TeacherLiveTestAttemptView>;
  mocks: Array<TeacherMockResultView>;
}

export interface FeedbackInput {
  generatedAt: string;
  membershipId: string;
  studentName: string;
  programName: string;
  data: FeedbackReportData;
}

export interface FeedbackDraftView {
  title: string;
  body: string;
  revision: number;
  updatedAt: string;
  snapshot: FeedbackInput;
}

export interface FeedbackEditorView {
  current: FeedbackInput;
  draft: FeedbackDraftView | null;
}

export interface MaterialPageResult {
  items: Array<TeacherMaterialView>;
  nextCursor: string | null;
}

export interface MaterialFolderTotal {
  folderId: string | null;
  isFile: boolean;
  count: number;
  usedBytes: number;
}

export interface MaterialCatalogResult {
  items: Array<TeacherMaterialView>;
  nextCursor: string | null;
  totals: Array<MaterialFolderTotal>;
}

export interface MixedLibraryResult {
  mixedVersion: number;
  items: Array<TeacherMaterialView>;
  tasks: Array<NativeTaskView>;
  order: Array<string>;
  nextCursor: string | null;
  totals: Array<MaterialFolderTotal>;
  taskCount: number;
}

export interface HistoryImportedAttempt {
  id: string;
  assignmentId: string;
  scorePercent: number;
  completedAt: string;
  durationSeconds: number;
  isLate: boolean;
}

export interface HistoryImportedDetails {
  homeworkId: string;
  taskNumber: number;
  url: string;
  assignedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  status: string;
  legacyLessonId: string | null;
}

export interface HistoryImportedRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "imported";
  title: string;
  date: string;
  scorePercent: number | null;
  details: HistoryImportedDetails;
  attempts: Array<HistoryImportedAttempt>;
}

export interface HistoryImportedPage {
  items: Array<HistoryImportedRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface HistoryTestsDetails {
  testId: string;
  taskNumber: number;
  correctCount: number | null;
  totalCount: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationSeconds: number;
}

export interface HistoryTestsRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "tests";
  title: string;
  date: string;
  scorePercent: number | null;
  details: HistoryTestsDetails;
  attempts: null;
}

export interface HistoryTestsPage {
  items: Array<HistoryTestsRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface HistoryLiveTestsDetails {
  testId: string;
  taskNumber: number;
  correctCount: number;
  totalCount: number;
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
}

export interface HistoryLiveTestsRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "liveTests";
  title: string;
  date: string;
  scorePercent: number | null;
  details: HistoryLiveTestsDetails;
  attempts: null;
}

export interface HistoryLiveTestsPage {
  items: Array<HistoryLiveTestsRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface HistoryMocksDetails {
  mockId: string;
  score: number | null;
  primaryScore: number;
  maxPrimaryScore: number;
  gradeMark: number | null;
  durationSeconds: number;
}

export interface HistoryMocksRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "mocks";
  title: string;
  date: string;
  scorePercent: number | null;
  details: HistoryMocksDetails;
  attempts: null;
}

export interface HistoryMocksPage {
  items: Array<HistoryMocksRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface HistoryMockTasksDetails {
  mockId: string;
  taskNumber: number;
  isCorrect: boolean;
  answered: boolean;
  earnedPoints: number | null;
  maxPoints: number | null;
}

export interface HistoryMockTasksRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "mockTasks";
  title: string;
  date: string;
  scorePercent: null;
  details: HistoryMockTasksDetails;
  attempts: null;
}

export interface HistoryMockTasksPage {
  items: Array<HistoryMockTasksRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface HistoryMockSessionsDetails {
  mockId: string;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  status: string;
  primaryScore: number | null;
  maxPrimaryScore: number | null;
  score: number | null;
  gradeMark: number | null;
  durationSeconds: number | null;
}

export interface HistoryMockSessionsRow {
  id: string;
  membershipId: string;
  programId: string;
  source: "mockSessions";
  title: string;
  date: string;
  scorePercent: number | null;
  details: HistoryMockSessionsDetails;
  attempts: null;
}

export interface HistoryMockSessionsPage {
  items: Array<HistoryMockSessionsRow>;
  total: number;
  page: number;
  pageSize: number;
}

export interface TeacherLessonParticipantRequest {
  membershipId: string;
  durationMinutes: number;
  taskNumbers?: string | null;
  topicComment?: string | null;
  attendanceStatus: string;
}

export interface TeacherLessonWriteRequest {
  requestId: string;
  lessonAt: string;
  participants: Array<TeacherLessonParticipantRequest>;
  individualClassId?: string | null;
  groupClassId?: string | null;
  title?: string | null;
  description?: string | null;
}

export interface TeacherLessonWriteResponse {
  lessonId: string;
  legacyLessonId: string;
  participantCount: number;
}

export interface TeacherLessonCorrectionRequest {
  expectedRevision: string;
  lessonAt: string;
  participants: Array<TeacherLessonParticipantRequest>;
  complete?: boolean;
}

export interface TeacherLessonFeedbackRequest {
  expectedRevision: string;
  reaction?: "positive" | "neutral" | "negative" | null;
  feedback?: string | null;
}

export interface CreateNativeTaskRequest {
  requestId: string;
  programId: string;
  title: string;
  prompt: string;
  items?: Array<StructuredHomeworkPin> | null;
  policy?: StructuredHomeworkPolicy | null;
  supersedesTaskId?: string | null;
}

export interface AssignNativeTaskRequest {
  requestId: string;
  taskId: string;
  membershipIds: Array<string>;
  deadlineHours: 24 | 48 | 72;
  groupClassId?: string | null;
  individualClassId?: string | null;
  lessonId?: string | null;
  rubricVersion?: number | null;
  deadlineAt?: string | null;
  variantMode?: "same" | "equivalent";
}

export interface SubmitNativeAnswerRequest {
  submissionId: string;
  assignmentId: string;
  answer?: string | null;
  attachmentIds?: Array<string> | null;
}

export interface GradeNativeAnswerRequest {
  requestId: string;
  assignmentId: string;
  scorePercent: number;
  feedback?: string | null;
  evaluationId?: string | null;
  decision?: "accepted" | "overridden" | null;
}

export interface NativeSubmissionReceipt {
  id: string;
  submittedAt: string;
}

export interface NativeGradeReceipt {
  id: string;
  scorePercent: number;
  teacherFeedback: string | null;
  gradedAt: string;
}

export interface TeacherStudentProfile {
  grade?: string | null;
  groupId?: string | null;
  targetScore?: string | null;
  targetGrade?: string | null;
  initialScore?: string | null;
  initialPrimaryScore?: string | null;
  initialGrade?: string | null;
  parentName?: string | null;
  notes?: string | null;
}

export interface TeacherEditStudentRequest {
  studentName: string;
  profile?: TeacherStudentProfile | null;
  expectedStudentName: string;
  expectedProfile: TeacherStudentProfile;
}

export interface TeacherUpdateClassRequest {
  expectedRevision: number;
  title: string;
  description?: string | null;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
  coverStyle?: string | null;
}

export interface TeacherUpdateGroupRequest {
  expectedRevision: number;
  title: string;
  description?: string | null;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
  coverStyle?: string | null;
  memberIds?: Array<string> | null;
  capacity?: number;
  autoApproveInvites?: boolean;
}

export interface TeacherScheduleRuleCreateRequest {
  requestId: string;
  classId: string;
  classKind: "individual" | "group";
  daysMask: number;
  startMinute: number;
  durationMinutes: number;
  timeZoneId: string;
  isActive?: boolean;
}

export interface TeacherScheduleRuleUpdateRequest {
  expectedRevision: number;
  daysMask: number;
  startMinute: number;
  durationMinutes: number;
  timeZoneId: string;
  isActive: boolean;
}

export interface TeacherClassRevisionRequest {
  expectedRevision: number;
}

export interface TeacherPeriodCandidate {
  ruleId: string;
  lessonAt: string;
  durationMinutes: number;
  timeZoneId: string;
  existingLessonIds: Array<string>;
}

export interface TeacherPeriodPreviewRequest {
  classId: string;
  classKind: "individual" | "group";
  from: string;
  to?: string;
  count?: number | null;
}

export interface TeacherPeriodPlanRequest {
  requestId: string;
  period: TeacherPeriodPreviewRequest;
  expectedCandidates: Array<TeacherPeriodCandidate>;
}

export interface TeacherPeriodPlanResponse {
  createdLessonIds: Array<string>;
  skippedCount: number;
}

export interface TeacherScheduleApplyChange {
  ruleId?: string | null;
  expectedRevision?: number | null;
  remove?: boolean;
  repeatWeekly?: boolean;
  daysMask?: number;
  startMinute?: number;
  durationMinutes?: number;
  timeZoneId?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
}

export interface TeacherScheduleApplyRequest {
  requestId: string;
  classId: string;
  classKind: "individual" | "group";
  changes: Array<TeacherScheduleApplyChange>;
}

export interface TeacherScheduleApplyResponse {
  rules: Array<TeacherScheduleRuleView>;
  createdLessonIds: Array<string>;
  skippedCount: number;
}

export interface TeacherClassTopicCreateRequest {
  requestId: string;
  classId: string;
  classKind: "individual" | "group";
  title: string;
  plan?: string | null;
}

export interface TeacherTopicMoveRequest {
  topicId: string;
  direction: "up" | "down";
  expectedOrder: Array<string>;
}

export interface TeacherTopicCompletionRequest {
  topicId: string;
  completed: boolean;
  expectedRevision: number;
}

export interface TeacherLessonTopicRequest {
  lessonId: string;
  expectedRevision: number;
  topicIds: Array<string>;
}

export interface CreateLibraryFolderRequest {
  requestId: string;
  title: string;
}

export interface RenameLibraryFolderRequest {
  requestId: string;
  expectedRevision: number;
  title: string;
}

export interface MoveMaterialRequest {
  requestId: string;
  expectedRevision: number;
  folderId: string | null;
}

export interface LibraryFolderReceipt {
  id: string;
  revision: number;
}

export interface MaterialMoveReceipt {
  materialId: string;
  revision: number;
}

export interface AttachExistingClassMaterialRequest {
  requestId: string;
  classId: string;
  classKind: "individual" | "group";
  materialId: string;
}

export interface TeacherLessonMaterialWriteRequest {
  requestId: string;
  lessonId: string;
  materialId: string;
}

export interface TeacherTopicMaterialRequest {
  requestId: string;
  topicId: string;
  materialId: string;
}

export interface SaveFeedbackRequest {
  requestId: string;
  expectedRevision: number;
  generatedAt: string;
  title: string;
  body: string;
}

export interface TeacherTopicTaskRequest {
  requestId: string;
  topicId: string;
  taskId: string;
}

export interface CreateInvoice {
  requestId: string;
  membershipId: string;
  description: string;
  amount: number;
  dueOn?: string | null;
}

export interface ClassAnnouncementView {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
}

export interface StructuredHomeworkPin {
  taskId: string;
  revision: number;
  maxPoints?: number;
}

export interface StructuredHomeworkPolicy {
  timerMinutes?: number | null;
  allowLate: boolean;
  allowResubmission: boolean;
  reveal: "afterSubmission" | "afterDeadline" | "afterGrading" | "never";
}

export class TasApiError extends Error {
  constructor(public readonly status: number) { super("TAS API request failed (" + status + ")"); this.name = "TasApiError"; }
}
export class TasContractError extends Error {
  constructor() { super("Incompatible TAS API response"); this.name = "TasContractError"; }
}
type Schema = { description?: string; const?: string; enum?: readonly (string | number)[]; pattern?: string; minimum?: number; maximum?: number; minItems?: number; maxItems?: number; default?: boolean | number; type?: string; format?: string; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
const schemas: Readonly<Record<string, Schema>> = {
  "ProgramLookup": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "code": {
        "type": "string"
      },
      "displayName": {
        "type": "string"
      }
    },
    "required": [
      "id",
      "code",
      "displayName"
    ]
  },
  "TeacherStudentView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentId": {
        "type": "string",
        "format": "uuid"
      },
      "studentName": {
        "type": "string"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "programCode": {
        "type": "string"
      },
      "programName": {
        "type": "string"
      },
      "importExternalId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "grade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "targetScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "targetGrade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialPrimaryScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialGrade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "parentName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "notes": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "studentId",
      "studentName",
      "programId",
      "programCode",
      "programName",
      "importExternalId",
      "grade",
      "groupId",
      "targetScore",
      "targetGrade",
      "initialScore",
      "initialPrimaryScore",
      "initialGrade",
      "parentName",
      "notes"
    ]
  },
  "TeacherClassView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "kind": {
        "type": "string"
      },
      "studentMembershipId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "studentName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "programId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "programName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "isArchived": {
        "type": "boolean"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "durationMinutes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceAmount": {
        "anyOf": [
          {
            "type": "number"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceCurrency": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceBasis": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "allowLessonChat": {
        "type": "boolean"
      },
      "allowPrivateMessages": {
        "type": "boolean"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "coverStyle": {
        "type": "string"
      },
      "invitationStatus": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "invitationExpiresAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "invitationAcceptedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "title",
      "description",
      "kind",
      "studentMembershipId",
      "studentName",
      "programId",
      "programName",
      "isArchived",
      "createdAt",
      "durationMinutes",
      "priceAmount",
      "priceCurrency",
      "priceBasis",
      "allowLessonChat",
      "allowPrivateMessages",
      "revision",
      "coverStyle",
      "invitationStatus",
      "invitationExpiresAt",
      "invitationAcceptedAt"
    ]
  },
  "TeacherGroupClassView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "kind": {
        "type": "string"
      },
      "isArchived": {
        "type": "boolean"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "coverStyle": {
        "type": "string"
      },
      "capacity": {
        "type": "integer",
        "format": "int32"
      },
      "autoApproveInvites": {
        "type": "boolean"
      },
      "durationMinutes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceAmount": {
        "anyOf": [
          {
            "type": "number"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceCurrency": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceBasis": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "allowLessonChat": {
        "type": "boolean"
      },
      "allowPrivateMessages": {
        "type": "boolean"
      },
      "invitationStatus": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "invitationExpiresAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "members": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherGroupMemberView"
        }
      }
    },
    "required": [
      "id",
      "title",
      "description",
      "kind",
      "isArchived",
      "revision",
      "createdAt",
      "coverStyle",
      "capacity",
      "autoApproveInvites",
      "durationMinutes",
      "priceAmount",
      "priceCurrency",
      "priceBasis",
      "allowLessonChat",
      "allowPrivateMessages",
      "invitationStatus",
      "invitationExpiresAt",
      "members"
    ]
  },
  "TeacherGroupMemberView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentName": {
        "type": "string"
      },
      "programName": {
        "type": "string"
      },
      "isApproved": {
        "type": "boolean"
      }
    },
    "required": [
      "membershipId",
      "studentName",
      "programName",
      "isApproved"
    ]
  },
  "TeacherLessonView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "legacyLessonId": {
        "type": "string"
      },
      "lessonAt": {
        "type": "string",
        "format": "date-time"
      },
      "participants": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherLessonParticipantView"
        }
      },
      "revision": {
        "type": "string"
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "title": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "description": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "completedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "createdAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "legacyLessonId",
      "lessonAt",
      "participants",
      "revision",
      "individualClassId",
      "groupClassId",
      "title",
      "description",
      "completedAt",
      "createdAt"
    ]
  },
  "TeacherLessonParticipantView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32"
      },
      "taskNumbers": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "topicComment": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "attendanceStatus": {
        "type": "string"
      },
      "reaction": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "feedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "studentId",
      "programId",
      "durationMinutes",
      "taskNumbers",
      "topicComment",
      "attendanceStatus",
      "reaction",
      "feedback"
    ]
  },
  "TeacherScheduleRuleView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string"
      },
      "daysMask": {
        "type": "integer",
        "format": "int32"
      },
      "startMinute": {
        "type": "integer",
        "format": "int32"
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32"
      },
      "timeZoneId": {
        "type": "string"
      },
      "isActive": {
        "type": "boolean"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "startsOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      },
      "endsOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "classId",
      "classKind",
      "daysMask",
      "startMinute",
      "durationMinutes",
      "timeZoneId",
      "isActive",
      "revision"
    ]
  },
  "TeacherSubscriptionView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "packageSize": {
        "type": "integer",
        "format": "int32"
      },
      "resetAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "updatedAt": {
        "type": "string",
        "format": "date-time"
      },
      "lessonPrice": {
        "anyOf": [
          {
            "type": "number"
          },
          {
            "type": "null"
          }
        ]
      },
      "baseLessonCount": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "studentId",
      "programId",
      "packageSize",
      "resetAt",
      "updatedAt",
      "lessonPrice",
      "baseLessonCount"
    ]
  },
  "ProfileRow": {
    "type": "object",
    "properties": {
      "email": {
        "type": "string"
      },
      "workspace": {
        "type": "string"
      },
      "role": {
        "type": "string"
      },
      "displayName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "email",
      "workspace",
      "role",
      "displayName"
    ]
  },
  "Settings": {
    "type": "object",
    "properties": {
      "lessonReminders": {
        "type": "boolean"
      },
      "overdueInvoiceReminders": {
        "type": "boolean"
      },
      "paymentRecipient": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "paymentBank": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "paymentUrl": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "lessonReminders",
      "overdueInvoiceReminders",
      "paymentRecipient",
      "paymentBank",
      "paymentUrl"
    ]
  },
  "NativeTaskView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "prompt": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "structured": {
        "type": "boolean"
      },
      "items": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/StructuredHomeworkPin"
            },
            "minItems": 1,
            "maxItems": 50
          },
          {
            "type": "null"
          }
        ]
      },
      "policy": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/StructuredHomeworkPolicy"
          },
          {
            "type": "null"
          }
        ]
      },
      "supersedesTaskId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "isCurrent": {
        "type": "boolean",
        "description": "No visible successor in the reader’s template catalog."
      },
      "canEdit": {
        "type": "boolean",
        "description": "Structured current version managed by this teacher or workspace owner."
      }
    },
    "required": [
      "id",
      "programId",
      "title",
      "prompt",
      "createdAt"
    ]
  },
  "NativeAssignmentView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "taskId": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "prompt": {
        "type": "string"
      },
      "assignedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "answer": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "teacherFeedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "gradedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "lessonId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "assignmentBatchId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "structured": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "taskId",
      "membershipId",
      "programId",
      "title",
      "prompt",
      "assignedAt",
      "deadlineAt",
      "answer",
      "submittedAt",
      "scorePercent",
      "teacherFeedback",
      "gradedAt",
      "groupClassId",
      "individualClassId",
      "lessonId",
      "assignmentBatchId"
    ]
  },
  "StudentHomeworkPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/NativeAssignmentView"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "TeacherHomeworkCatalogView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "homeworkId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "name": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "isActive": {
        "type": "boolean"
      },
      "sortOrder": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "id",
      "programId",
      "homeworkId",
      "taskNumber",
      "name",
      "url",
      "isActive",
      "sortOrder"
    ]
  },
  "TeacherHomeworkAssignmentView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "assignmentRecordId": {
        "type": "string"
      },
      "homeworkId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "name": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "assignedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "status": {
        "type": "string"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "legacyLessonId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "membershipId",
      "studentId",
      "programId",
      "assignmentRecordId",
      "homeworkId",
      "taskNumber",
      "name",
      "url",
      "assignedAt",
      "deadlineAt",
      "submittedAt",
      "status",
      "scorePercent",
      "legacyLessonId"
    ]
  },
  "TeacherHomeworkSubmissionView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "assignmentId": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32"
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      },
      "completedAt": {
        "type": "string",
        "format": "date-time"
      },
      "isLate": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "assignmentId",
      "membershipId",
      "studentId",
      "programId",
      "scorePercent",
      "durationSeconds",
      "completedAt",
      "isLate"
    ]
  },
  "TeacherTestResultView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "testId": {
        "type": "string"
      },
      "testDate": {
        "type": "string",
        "format": "date"
      },
      "topicId": {
        "type": "string"
      },
      "topicName": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "correctCount": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "totalCount": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32"
      },
      "startedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "finishedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "testId",
      "testDate",
      "topicId",
      "topicName",
      "taskNumber",
      "correctCount",
      "totalCount",
      "scorePercent",
      "startedAt",
      "finishedAt"
    ]
  },
  "TeacherLiveTestAttemptView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "testId": {
        "type": "string"
      },
      "topic": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "correct": {
        "type": "integer",
        "format": "int32"
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "percent": {
        "type": "integer",
        "format": "int32"
      },
      "completedAt": {
        "type": "string",
        "format": "date-time"
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      },
      "moscowMonthKey": {
        "type": "string"
      }
    },
    "required": [
      "membershipId",
      "testId",
      "topic",
      "taskNumber",
      "correct",
      "total",
      "percent",
      "completedAt",
      "durationSeconds",
      "moscowMonthKey"
    ]
  },
  "TeacherMockResultView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "mockId": {
        "type": "string"
      },
      "mockDate": {
        "type": "string",
        "format": "date"
      },
      "variantName": {
        "type": "string"
      },
      "score": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "primaryScore": {
        "type": "integer",
        "format": "int32"
      },
      "maxPrimaryScore": {
        "type": "integer",
        "format": "int32"
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32"
      },
      "gradeMark": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "mockId",
      "mockDate",
      "variantName",
      "score",
      "primaryScore",
      "maxPrimaryScore",
      "scorePercent",
      "gradeMark"
    ]
  },
  "TeacherMockTaskView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "mockId": {
        "type": "string"
      },
      "mockDate": {
        "type": "string",
        "format": "date"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "topicId": {
        "type": "string"
      },
      "topicName": {
        "type": "string"
      },
      "isCorrect": {
        "type": "boolean"
      },
      "answered": {
        "type": "boolean"
      },
      "earnedPoints": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "maxPoints": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "mockId",
      "mockDate",
      "taskNumber",
      "topicId",
      "topicName",
      "isCorrect",
      "answered",
      "earnedPoints",
      "maxPoints"
    ]
  },
  "TeacherMockSessionView": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "mockId": {
        "type": "string"
      },
      "startedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "status": {
        "type": "string"
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "primaryScore": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "maxPrimaryScore": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "gradeMark": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "membershipId",
      "mockId",
      "startedAt",
      "deadlineAt",
      "status",
      "submittedAt",
      "primaryScore",
      "maxPrimaryScore",
      "scorePercent",
      "gradeMark"
    ]
  },
  "TeacherLibraryFolder": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "workspaceId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "workspaceId",
      "title",
      "revision",
      "createdAt"
    ]
  },
  "TeacherMaterialView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "fileId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "fileName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "sizeBytes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int64"
          },
          {
            "type": "null"
          }
        ]
      },
      "contentType": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "folderId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "canManage": {
        "type": "boolean"
      },
      "canReuse": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "title",
      "url",
      "createdAt",
      "fileId",
      "fileName",
      "sizeBytes",
      "contentType",
      "revision",
      "folderId",
      "canManage",
      "canReuse"
    ]
  },
  "TeacherClassMaterialView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "title": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "fileId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "fileName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "sizeBytes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int64"
          },
          {
            "type": "null"
          }
        ]
      },
      "contentType": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "materialId",
      "individualClassId",
      "groupClassId",
      "title",
      "url",
      "createdAt",
      "fileId",
      "fileName",
      "sizeBytes",
      "contentType"
    ]
  },
  "TeacherLessonMaterialView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "fileId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "fileName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "sizeBytes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int64"
          },
          {
            "type": "null"
          }
        ]
      },
      "contentType": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "lessonId",
      "materialId",
      "title",
      "url",
      "createdAt",
      "fileId",
      "fileName",
      "sizeBytes",
      "contentType"
    ]
  },
  "TeacherClassTopicView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "title": {
        "type": "string"
      },
      "plan": {
        "type": "string"
      },
      "sortOrder": {
        "type": "integer",
        "format": "int32"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "completedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "completionRevision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "id",
      "individualClassId",
      "groupClassId",
      "title",
      "plan",
      "sortOrder",
      "createdAt",
      "completedAt",
      "completionRevision"
    ]
  },
  "TeacherTopicMaterialView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "url": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "fileId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "fileName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "sizeBytes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int64"
          },
          {
            "type": "null"
          }
        ]
      },
      "contentType": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "topicId",
      "materialId",
      "title",
      "url",
      "createdAt",
      "fileId",
      "fileName",
      "sizeBytes",
      "contentType"
    ]
  },
  "TeacherTopicTaskView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "taskId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "prompt": {
        "type": "string"
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "topicId",
      "taskId",
      "programId",
      "title",
      "prompt",
      "createdAt"
    ]
  },
  "TeacherLessonTopicSet": {
    "type": "object",
    "properties": {
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "topicIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "required": [
      "lessonId",
      "revision",
      "topicIds"
    ]
  },
  "TeacherRecordingView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "sourceUrl": {
        "type": "string"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "isAvailable": {
        "type": "boolean"
      },
      "accessUntil": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "lessonAt": {
        "type": "string",
        "format": "date-time"
      },
      "lessonTitle": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "lessonId",
      "title",
      "sourceUrl",
      "revision",
      "isAvailable",
      "accessUntil",
      "createdAt",
      "lessonAt",
      "lessonTitle",
      "individualClassId",
      "groupClassId"
    ]
  },
  "PriceRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "kind": {
        "type": "string"
      },
      "priceAmount": {
        "anyOf": [
          {
            "type": "number"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceCurrency": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceBasis": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "isArchived": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "kind",
      "priceAmount",
      "priceCurrency",
      "priceBasis",
      "revision",
      "isArchived"
    ]
  },
  "Invoice": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentName": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "amount": {
        "type": "number"
      },
      "paid": {
        "type": "number"
      },
      "dueOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      },
      "createdAt": {
        "type": "string",
        "format": "date-time"
      },
      "cancelledAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "membershipId",
      "studentName",
      "description",
      "amount",
      "paid",
      "dueOn",
      "createdAt",
      "cancelledAt"
    ]
  },
  "Payment": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "amount": {
        "type": "number"
      },
      "receivedOn": {
        "type": "string",
        "format": "date"
      },
      "note": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "recordedAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "amount",
      "receivedOn",
      "note",
      "recordedAt"
    ]
  },
  "PracticeRow": {
    "type": "object",
    "properties": {
      "sessionId": {
        "type": "string",
        "format": "uuid"
      },
      "sessionCreatedAt": {
        "type": "string",
        "format": "date-time"
      },
      "mode": {
        "type": "string"
      },
      "roundId": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "attemptCount": {
        "type": "integer"
      },
      "answeredCount": {
        "type": "integer"
      },
      "correctCount": {
        "type": "integer"
      },
      "completedCount": {
        "type": "integer"
      },
      "percent": {
        "type": "integer"
      }
    },
    "required": [
      "sessionId",
      "sessionCreatedAt",
      "mode",
      "roundId",
      "membershipId",
      "attemptCount",
      "answeredCount",
      "correctCount",
      "completedCount",
      "percent"
    ]
  },
  "PracticeFeed": {
    "type": "object",
    "properties": {
      "enabled": {
        "type": "boolean"
      },
      "truncated": {
        "type": "boolean"
      },
      "rows": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/PracticeRow"
        }
      }
    },
    "required": [
      "enabled",
      "truncated",
      "rows"
    ]
  },
  "DashboardStudentName": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentName": {
        "type": "string"
      }
    },
    "required": [
      "membershipId",
      "studentName"
    ]
  },
  "DashboardDebt": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "name": {
        "type": "string"
      },
      "amount": {
        "type": "number"
      }
    },
    "required": [
      "membershipId",
      "name",
      "amount"
    ]
  },
  "DashboardDebts": {
    "type": "object",
    "properties": {
      "day": {
        "type": "string",
        "format": "date"
      },
      "total": {
        "type": "integer",
        "format": "int64"
      },
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/DashboardDebt"
        }
      }
    },
    "required": [
      "day",
      "total",
      "items"
    ]
  },
  "MemberRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "email": {
        "type": "string"
      },
      "role": {
        "type": "string"
      },
      "isActive": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "email",
      "role",
      "isActive"
    ]
  },
  "InvitationRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "email": {
        "type": "string"
      },
      "expiresAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "email",
      "expiresAt"
    ]
  },
  "WorkspaceAccessView": {
    "type": "object",
    "properties": {
      "members": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/MemberRow"
        }
      },
      "invitations": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/InvitationRow"
        }
      }
    },
    "required": [
      "members",
      "invitations"
    ]
  },
  "RecordingSourceView": {
    "type": "object",
    "properties": {
      "url": {
        "type": "string"
      }
    },
    "required": [
      "url"
    ]
  },
  "FeedbackNativeWork": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "assignedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "teacherFeedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "id",
      "membershipId",
      "title",
      "assignedAt",
      "deadlineAt",
      "submittedAt",
      "scorePercent",
      "teacherFeedback"
    ]
  },
  "FeedbackReportData": {
    "type": "object",
    "properties": {
      "lessons": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherLessonView"
        }
      },
      "assignments": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherHomeworkAssignmentView"
        }
      },
      "nativeAssignments": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/FeedbackNativeWork"
        }
      },
      "tests": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherTestResultView"
        }
      },
      "liveTests": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherLiveTestAttemptView"
        }
      },
      "mocks": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherMockResultView"
        }
      }
    },
    "required": [
      "lessons",
      "assignments",
      "nativeAssignments",
      "tests",
      "liveTests",
      "mocks"
    ]
  },
  "FeedbackInput": {
    "type": "object",
    "properties": {
      "generatedAt": {
        "type": "string",
        "format": "date-time"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "studentName": {
        "type": "string"
      },
      "programName": {
        "type": "string"
      },
      "data": {
        "$ref": "#/components/schemas/FeedbackReportData"
      }
    },
    "required": [
      "generatedAt",
      "membershipId",
      "studentName",
      "programName",
      "data"
    ]
  },
  "FeedbackDraftView": {
    "type": "object",
    "properties": {
      "title": {
        "type": "string"
      },
      "body": {
        "type": "string"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "updatedAt": {
        "type": "string",
        "format": "date-time"
      },
      "snapshot": {
        "$ref": "#/components/schemas/FeedbackInput"
      }
    },
    "required": [
      "title",
      "body",
      "revision",
      "updatedAt",
      "snapshot"
    ]
  },
  "FeedbackEditorView": {
    "type": "object",
    "properties": {
      "current": {
        "$ref": "#/components/schemas/FeedbackInput"
      },
      "draft": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/FeedbackDraftView"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "current",
      "draft"
    ]
  },
  "MaterialPageResult": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherMaterialView"
        }
      },
      "nextCursor": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "items",
      "nextCursor"
    ]
  },
  "MaterialFolderTotal": {
    "type": "object",
    "properties": {
      "folderId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "isFile": {
        "type": "boolean"
      },
      "count": {
        "type": "integer",
        "format": "int32"
      },
      "usedBytes": {
        "type": "integer",
        "format": "int64"
      }
    },
    "required": [
      "folderId",
      "isFile",
      "count",
      "usedBytes"
    ]
  },
  "MaterialCatalogResult": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherMaterialView"
        }
      },
      "nextCursor": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "totals": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/MaterialFolderTotal"
        }
      }
    },
    "required": [
      "items",
      "nextCursor",
      "totals"
    ]
  },
  "MixedLibraryResult": {
    "type": "object",
    "properties": {
      "mixedVersion": {
        "type": "integer",
        "format": "int32"
      },
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherMaterialView"
        }
      },
      "tasks": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/NativeTaskView"
        }
      },
      "order": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "nextCursor": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "totals": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/MaterialFolderTotal"
        }
      },
      "taskCount": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "mixedVersion",
      "items",
      "tasks",
      "order",
      "nextCursor",
      "totals",
      "taskCount"
    ]
  },
  "HistoryImportedAttempt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "assignmentId": {
        "type": "string",
        "format": "uuid"
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32"
      },
      "completedAt": {
        "type": "string",
        "format": "date-time"
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      },
      "isLate": {
        "type": "boolean"
      }
    },
    "required": [
      "id",
      "assignmentId",
      "scorePercent",
      "completedAt",
      "durationSeconds",
      "isLate"
    ]
  },
  "HistoryImportedDetails": {
    "type": "object",
    "properties": {
      "homeworkId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "url": {
        "type": "string"
      },
      "assignedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "status": {
        "type": "string"
      },
      "legacyLessonId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "homeworkId",
      "taskNumber",
      "url",
      "assignedAt",
      "deadlineAt",
      "submittedAt",
      "status",
      "legacyLessonId"
    ]
  },
  "HistoryImportedRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "imported"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "details": {
        "$ref": "#/components/schemas/HistoryImportedDetails"
      },
      "attempts": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryImportedAttempt"
        }
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryImportedPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryImportedRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "HistoryTestsDetails": {
    "type": "object",
    "properties": {
      "testId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "correctCount": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "totalCount": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "startedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "finishedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "testId",
      "taskNumber",
      "correctCount",
      "totalCount",
      "startedAt",
      "finishedAt",
      "durationSeconds"
    ]
  },
  "HistoryTestsRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "tests"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "details": {
        "$ref": "#/components/schemas/HistoryTestsDetails"
      },
      "attempts": {
        "type": "null"
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryTestsPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryTestsRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "HistoryLiveTestsDetails": {
    "type": "object",
    "properties": {
      "testId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "correctCount": {
        "type": "integer",
        "format": "int32"
      },
      "totalCount": {
        "type": "integer",
        "format": "int32"
      },
      "startedAt": {
        "type": "string",
        "format": "date-time"
      },
      "finishedAt": {
        "type": "string",
        "format": "date-time"
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "testId",
      "taskNumber",
      "correctCount",
      "totalCount",
      "startedAt",
      "finishedAt",
      "durationSeconds"
    ]
  },
  "HistoryLiveTestsRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "liveTests"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "details": {
        "$ref": "#/components/schemas/HistoryLiveTestsDetails"
      },
      "attempts": {
        "type": "null"
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryLiveTestsPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryLiveTestsRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "HistoryMocksDetails": {
    "type": "object",
    "properties": {
      "mockId": {
        "type": "string"
      },
      "score": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "primaryScore": {
        "type": "integer",
        "format": "int32"
      },
      "maxPrimaryScore": {
        "type": "integer",
        "format": "int32"
      },
      "gradeMark": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "durationSeconds": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "mockId",
      "score",
      "primaryScore",
      "maxPrimaryScore",
      "gradeMark",
      "durationSeconds"
    ]
  },
  "HistoryMocksRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "mocks"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "details": {
        "$ref": "#/components/schemas/HistoryMocksDetails"
      },
      "attempts": {
        "type": "null"
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryMocksPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryMocksRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "HistoryMockTasksDetails": {
    "type": "object",
    "properties": {
      "mockId": {
        "type": "string"
      },
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "isCorrect": {
        "type": "boolean"
      },
      "answered": {
        "type": "boolean"
      },
      "earnedPoints": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "maxPoints": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "mockId",
      "taskNumber",
      "isCorrect",
      "answered",
      "earnedPoints",
      "maxPoints"
    ]
  },
  "HistoryMockTasksRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "mockTasks"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "type": "null"
      },
      "details": {
        "$ref": "#/components/schemas/HistoryMockTasksDetails"
      },
      "attempts": {
        "type": "null"
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryMockTasksPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryMockTasksRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "HistoryMockSessionsDetails": {
    "type": "object",
    "properties": {
      "mockId": {
        "type": "string"
      },
      "startedAt": {
        "type": "string",
        "format": "date-time"
      },
      "deadlineAt": {
        "type": "string",
        "format": "date-time"
      },
      "submittedAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "status": {
        "type": "string"
      },
      "primaryScore": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "maxPrimaryScore": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "score": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "gradeMark": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "durationSeconds": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "mockId",
      "startedAt",
      "deadlineAt",
      "submittedAt",
      "status",
      "primaryScore",
      "maxPrimaryScore",
      "score",
      "gradeMark",
      "durationSeconds"
    ]
  },
  "HistoryMockSessionsRow": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "source": {
        "type": "string",
        "const": "mockSessions"
      },
      "title": {
        "type": "string"
      },
      "date": {
        "type": "string",
        "format": "date"
      },
      "scorePercent": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "details": {
        "$ref": "#/components/schemas/HistoryMockSessionsDetails"
      },
      "attempts": {
        "type": "null"
      }
    },
    "required": [
      "id",
      "membershipId",
      "programId",
      "source",
      "title",
      "date",
      "scorePercent",
      "details",
      "attempts"
    ]
  },
  "HistoryMockSessionsPage": {
    "type": "object",
    "properties": {
      "items": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/HistoryMockSessionsRow"
        }
      },
      "total": {
        "type": "integer",
        "format": "int32"
      },
      "page": {
        "type": "integer",
        "format": "int32"
      },
      "pageSize": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "items",
      "total",
      "page",
      "pageSize"
    ]
  },
  "TeacherLessonParticipantRequest": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32",
        "minimum": 1,
        "maximum": 1440
      },
      "taskNumbers": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "topicComment": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "attendanceStatus": {
        "type": "string"
      }
    },
    "required": [
      "membershipId",
      "durationMinutes",
      "attendanceStatus"
    ]
  },
  "TeacherLessonWriteRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "lessonAt": {
        "type": "string",
        "format": "date-time"
      },
      "participants": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherLessonParticipantRequest"
        },
        "minItems": 1,
        "maxItems": 100
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "title": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "description": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "lessonAt",
      "participants"
    ],
    "description": "Link to at most one class. Replaying a requestId only succeeds if the normalized saved lesson matches."
  },
  "TeacherLessonWriteResponse": {
    "type": "object",
    "properties": {
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "legacyLessonId": {
        "type": "string"
      },
      "participantCount": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "lessonId",
      "legacyLessonId",
      "participantCount"
    ]
  },
  "TeacherLessonCorrectionRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "string",
        "pattern": "^[0-9a-fA-F]{64}$"
      },
      "lessonAt": {
        "type": "string",
        "format": "date-time"
      },
      "participants": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherLessonParticipantRequest"
        },
        "minItems": 1,
        "maxItems": 100
      },
      "complete": {
        "type": "boolean",
        "default": false
      }
    },
    "required": [
      "expectedRevision",
      "lessonAt",
      "participants"
    ],
    "description": "Use the last read revision and the full original membership set. Changing time or attendance preserves the lesson ID and class links. complete marks the lesson finished; it does not cancel it."
  },
  "TeacherLessonFeedbackRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "string",
        "pattern": "^[0-9a-fA-F]{64}$"
      },
      "reaction": {
        "anyOf": [
          {
            "type": "string",
            "enum": [
              "positive",
              "neutral",
              "negative"
            ]
          },
          {
            "type": "null"
          }
        ]
      },
      "feedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "expectedRevision"
    ],
    "description": "Null or omitted feedback/reaction clears the corresponding field."
  },
  "CreateNativeTaskRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "programId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string",
        "description": "1–200 characters after trimming."
      },
      "prompt": {
        "type": "string",
        "description": "1–10000 characters after trimming."
      },
      "items": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/StructuredHomeworkPin"
            },
            "minItems": 1,
            "maxItems": 50
          },
          {
            "type": "null"
          }
        ]
      },
      "policy": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/StructuredHomeworkPolicy"
          },
          {
            "type": "null"
          }
        ]
      },
      "supersedesTaskId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "programId",
      "title",
      "prompt"
    ]
  },
  "AssignNativeTaskRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "taskId": {
        "type": "string",
        "format": "uuid"
      },
      "membershipIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        },
        "minItems": 1
      },
      "deadlineHours": {
        "type": "integer",
        "format": "int32",
        "enum": [
          24,
          48,
          72
        ]
      },
      "groupClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "individualClassId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "lessonId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "rubricVersion": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32",
            "minimum": 1,
            "maximum": 100
          },
          {
            "type": "null"
          }
        ],
        "description": "Optional immutable numeric rubric version. Omit for manual homework."
      },
      "deadlineAt": {
        "anyOf": [
          {
            "type": "string",
            "format": "date-time"
          },
          {
            "type": "null"
          }
        ]
      },
      "variantMode": {
        "type": "string",
        "enum": [
          "same",
          "equivalent"
        ]
      }
    },
    "required": [
      "requestId",
      "taskId",
      "membershipIds",
      "deadlineHours"
    ],
    "description": "One to 100 distinct learners from the task program. At most one class link. A lesson link requires its matching class and lesson participants."
  },
  "SubmitNativeAnswerRequest": {
    "type": "object",
    "properties": {
      "submissionId": {
        "type": "string",
        "format": "uuid"
      },
      "assignmentId": {
        "type": "string",
        "format": "uuid"
      },
      "answer": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ],
        "description": "1–10000 trimmed characters unless a verified attachment is selected."
      },
      "attachmentIds": {
        "anyOf": [
          {
            "type": "array",
            "maxItems": 1,
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ],
        "description": "Optional exact staged attachment ID. Omit for text-only submission."
      }
    },
    "required": [
      "submissionId",
      "assignmentId"
    ]
  },
  "GradeNativeAnswerRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "assignmentId": {
        "type": "string",
        "format": "uuid"
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 100
      },
      "feedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "evaluationId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ],
        "description": "Optional ready evaluation of this exact submission and pinned rubric, paired with decision."
      },
      "decision": {
        "anyOf": [
          {
            "type": "string",
            "enum": [
              "accepted",
              "overridden"
            ]
          },
          {
            "type": "null"
          }
        ],
        "description": "Explicit teacher review decision. Accepted requires the suggested numeric score; overridden applies the teacher chosen score. Omit both optional fields for ordinary manual grading."
      }
    },
    "required": [
      "requestId",
      "assignmentId",
      "scorePercent"
    ]
  },
  "NativeSubmissionReceipt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "submittedAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "submittedAt"
    ]
  },
  "NativeGradeReceipt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "scorePercent": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 100
      },
      "teacherFeedback": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "gradedAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "scorePercent",
      "teacherFeedback",
      "gradedAt"
    ]
  },
  "TeacherStudentProfile": {
    "type": "object",
    "properties": {
      "grade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "groupId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "targetScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "targetGrade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialPrimaryScore": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "initialGrade": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "parentName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "notes": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [],
    "description": "Student card text fields. Use the values from the last read unchanged as the expected profile."
  },
  "TeacherEditStudentRequest": {
    "type": "object",
    "properties": {
      "studentName": {
        "type": "string"
      },
      "profile": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherStudentProfile"
          },
          {
            "type": "null"
          }
        ]
      },
      "expectedStudentName": {
        "type": "string"
      },
      "expectedProfile": {
        "$ref": "#/components/schemas/TeacherStudentProfile"
      }
    },
    "required": [
      "studentName",
      "expectedStudentName",
      "expectedProfile"
    ],
    "description": "Replace ordinary pupil details using the original name and profile as the optimistic-concurrency snapshot. Omitted profile means all optional profile fields are cleared."
  },
  "TeacherUpdateClassRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "title": {
        "type": "string"
      },
      "description": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "durationMinutes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32",
            "description": "15 to 240 minutes in increments of five."
          },
          {
            "type": "null"
          }
        ]
      },
      "priceAmount": {
        "anyOf": [
          {
            "type": "number",
            "description": "Nonnegative currency amount with at most two fractional digits."
          },
          {
            "type": "null"
          }
        ]
      },
      "priceCurrency": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceBasis": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "allowLessonChat": {
        "type": "boolean",
        "default": false
      },
      "allowPrivateMessages": {
        "type": "boolean",
        "default": false
      },
      "coverStyle": {
        "anyOf": [
          {
            "type": "string",
            "description": "Omit or pass null to retain the selected cover."
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "expectedRevision",
      "title"
    ],
    "description": "Existing class full-form editing; omitted optional fields take API defaults; this is not a JSON merge patch. Read the current class and preserve fields you do not intend to change."
  },
  "TeacherUpdateGroupRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "title": {
        "type": "string"
      },
      "description": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "durationMinutes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32",
            "description": "15 to 240 minutes in increments of five."
          },
          {
            "type": "null"
          }
        ]
      },
      "priceAmount": {
        "anyOf": [
          {
            "type": "number",
            "description": "Nonnegative currency amount with at most two fractional digits."
          },
          {
            "type": "null"
          }
        ]
      },
      "priceCurrency": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "priceBasis": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "allowLessonChat": {
        "type": "boolean",
        "default": false
      },
      "allowPrivateMessages": {
        "type": "boolean",
        "default": false
      },
      "coverStyle": {
        "anyOf": [
          {
            "type": "string",
            "description": "Omit or pass null to retain the selected cover."
          },
          {
            "type": "null"
          }
        ]
      },
      "memberIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            },
            "description": "Omit or pass null to retain current students; supplying a list replaces the editable membership list."
          },
          {
            "type": "null"
          }
        ]
      },
      "capacity": {
        "type": "integer",
        "format": "int32",
        "minimum": 1,
        "maximum": 20,
        "default": 20
      },
      "autoApproveInvites": {
        "type": "boolean",
        "default": true
      }
    },
    "required": [
      "expectedRevision",
      "title"
    ],
    "description": "Existing group full-form editing with current revision; omitted capacity and boolean settings take API defaults. Omit memberIds to preserve enrollment. No invitation command is available through this client."
  },
  "TeacherScheduleRuleCreateRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string",
        "enum": [
          "individual",
          "group"
        ]
      },
      "daysMask": {
        "type": "integer",
        "format": "int32",
        "minimum": 1,
        "maximum": 127,
        "description": "Bit 0 (1) is Monday; bit 6 (64) is Sunday."
      },
      "startMinute": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 1439,
        "description": "Local minute of the day in five-minute increments. A slot cannot run past midnight."
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32",
        "minimum": 15,
        "maximum": 240,
        "description": "Duration in five-minute increments."
      },
      "timeZoneId": {
        "type": "string",
        "description": "A valid IANA zone; all active slots in the class must use one zone."
      },
      "isActive": {
        "type": "boolean",
        "default": true
      }
    },
    "required": [
      "requestId",
      "classId",
      "classKind",
      "daysMask",
      "startMinute",
      "durationMinutes",
      "timeZoneId"
    ],
    "description": "Saves a repeating schedule rule only; no lesson or attendance is created."
  },
  "TeacherScheduleRuleUpdateRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "daysMask": {
        "type": "integer",
        "format": "int32",
        "minimum": 1,
        "maximum": 127,
        "description": "Bit 0 (1) is Monday; bit 6 (64) is Sunday."
      },
      "startMinute": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 1439,
        "description": "Local minute of the day in five-minute increments. A slot cannot run past midnight."
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32",
        "minimum": 15,
        "maximum": 240,
        "description": "Duration in five-minute increments."
      },
      "timeZoneId": {
        "type": "string",
        "description": "A valid IANA zone; all active slots in the class must use one zone."
      },
      "isActive": {
        "type": "boolean"
      }
    },
    "required": [
      "expectedRevision",
      "daysMask",
      "startMinute",
      "durationMinutes",
      "timeZoneId",
      "isActive"
    ]
  },
  "TeacherClassRevisionRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      }
    },
    "required": [
      "expectedRevision"
    ]
  },
  "TeacherPeriodCandidate": {
    "type": "object",
    "properties": {
      "ruleId": {
        "type": "string",
        "format": "uuid"
      },
      "lessonAt": {
        "type": "string",
        "format": "date-time"
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32"
      },
      "timeZoneId": {
        "type": "string"
      },
      "existingLessonIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "required": [
      "ruleId",
      "lessonAt",
      "durationMinutes",
      "timeZoneId",
      "existingLessonIds"
    ],
    "description": "Reuse these complete values (including ordered existingLessonIds and the timestamp string) in the period save."
  },
  "TeacherPeriodPreviewRequest": {
    "type": "object",
    "properties": {
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string",
        "enum": [
          "individual",
          "group"
        ]
      },
      "from": {
        "type": "string",
        "format": "date"
      },
      "to": {
        "type": "string",
        "format": "date"
      },
      "count": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32",
            "minimum": 1,
            "maximum": 31
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "classId",
      "classKind",
      "from"
    ],
    "description": "Dates are local; range mode requires to and includes 1–31 calendar days. With count, preview the next 1–31 slots from from and to may be omitted."
  },
  "TeacherPeriodPlanRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "period": {
        "$ref": "#/components/schemas/TeacherPeriodPreviewRequest"
      },
      "expectedCandidates": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherPeriodCandidate"
        }
      }
    },
    "required": [
      "requestId",
      "period",
      "expectedCandidates"
    ],
    "description": "Pass the same period and the exact ordered preview candidates. Reuse requestId only for an identical normalized request."
  },
  "TeacherPeriodPlanResponse": {
    "type": "object",
    "properties": {
      "createdLessonIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        }
      },
      "skippedCount": {
        "type": "integer",
        "format": "int32",
        "minimum": 0
      }
    },
    "required": [
      "createdLessonIds",
      "skippedCount"
    ],
    "description": "IDs of newly created lessons and the count of existing starts skipped."
  },
  "TeacherScheduleApplyChange": {
    "type": "object",
    "properties": {
      "ruleId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid"
          },
          {
            "type": "null"
          }
        ]
      },
      "expectedRevision": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      },
      "remove": {
        "type": "boolean"
      },
      "repeatWeekly": {
        "type": "boolean"
      },
      "daysMask": {
        "type": "integer",
        "format": "int32"
      },
      "startMinute": {
        "type": "integer",
        "format": "int32"
      },
      "durationMinutes": {
        "type": "integer",
        "format": "int32"
      },
      "timeZoneId": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "startsOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      },
      "endsOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [],
    "description": "Remove uses existing ruleId/expectedRevision. Otherwise days/time/zone/start required; weekly needs inclusive endsOn. One-off requires start plus matching weekday, no recurring rule."
  },
  "TeacherScheduleApplyRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string",
        "enum": [
          "individual",
          "group"
        ]
      },
      "changes": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherScheduleApplyChange"
        },
        "minItems": 1,
        "maxItems": 32
      }
    },
    "required": [
      "requestId",
      "classId",
      "classKind",
      "changes"
    ],
    "description": "Apply only submitted changes. Future concrete lessons only, at most 366 days and 512 occurrences; same request ID/body returns same receipt. No deletion or silent correction of stored lessons."
  },
  "TeacherScheduleApplyResponse": {
    "type": "object",
    "properties": {
      "rules": {
        "type": "array",
        "items": {
          "$ref": "#/components/schemas/TeacherScheduleRuleView"
        }
      },
      "createdLessonIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        }
      },
      "skippedCount": {
        "type": "integer",
        "format": "int32",
        "minimum": 0
      }
    },
    "required": [
      "rules",
      "createdLessonIds",
      "skippedCount"
    ]
  },
  "TeacherClassTopicCreateRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string",
        "enum": [
          "individual",
          "group"
        ]
      },
      "title": {
        "type": "string",
        "description": "1–200 characters after trimming."
      },
      "plan": {
        "anyOf": [
          {
            "type": "string",
            "description": "At most 2000 characters after trimming."
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "classId",
      "classKind",
      "title"
    ]
  },
  "TeacherTopicMoveRequest": {
    "type": "object",
    "properties": {
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "direction": {
        "type": "string",
        "enum": [
          "up",
          "down"
        ]
      },
      "expectedOrder": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        },
        "minItems": 1,
        "maxItems": 200,
        "description": "Distinct topic IDs in the full order last read for this class."
      }
    },
    "required": [
      "topicId",
      "direction",
      "expectedOrder"
    ]
  },
  "TeacherTopicCompletionRequest": {
    "type": "object",
    "properties": {
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "completed": {
        "type": "boolean"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 2147483646
      }
    },
    "required": [
      "topicId",
      "completed",
      "expectedRevision"
    ]
  },
  "TeacherLessonTopicRequest": {
    "type": "object",
    "properties": {
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "maximum": 2147483646
      },
      "topicIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        },
        "maxItems": 50,
        "description": "Distinct topic IDs belonging to the same saved class as the lesson. Empty explicitly removes all links."
      }
    },
    "required": [
      "lessonId",
      "expectedRevision",
      "topicIds"
    ],
    "description": "Replace only topic links. Lesson time, attendance and assignments are unchanged."
  },
  "CreateLibraryFolderRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string",
        "description": "1–100 characters after trimming."
      }
    },
    "required": [
      "requestId",
      "title"
    ]
  },
  "RenameLibraryFolderRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "title": {
        "type": "string",
        "description": "1–100 characters after trimming."
      }
    },
    "required": [
      "requestId",
      "expectedRevision",
      "title"
    ]
  },
  "MoveMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "folderId": {
        "anyOf": [
          {
            "type": "string",
            "format": "uuid",
            "description": "Destination folder. Explicit null puts the material in Without folder."
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "expectedRevision",
      "folderId"
    ],
    "description": "Moves an existing material; the folder is flat and is not itself moved."
  },
  "LibraryFolderReceipt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      }
    },
    "required": [
      "id",
      "revision"
    ]
  },
  "MaterialMoveReceipt": {
    "type": "object",
    "properties": {
      "materialId": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      }
    },
    "required": [
      "materialId",
      "revision"
    ]
  },
  "AttachExistingClassMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "type": "string",
        "enum": [
          "individual",
          "group"
        ]
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      }
    },
    "required": [
      "requestId",
      "classId",
      "classKind",
      "materialId"
    ],
    "description": "Existing material attachment mode only. This typed operation does not create a new URL material."
  },
  "TeacherLessonMaterialWriteRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "lessonId": {
        "type": "string",
        "format": "uuid"
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      }
    },
    "required": [
      "requestId",
      "lessonId",
      "materialId"
    ]
  },
  "TeacherTopicMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "materialId": {
        "type": "string",
        "format": "uuid"
      }
    },
    "required": [
      "requestId",
      "topicId",
      "materialId"
    ]
  },
  "SaveFeedbackRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32",
        "minimum": 0,
        "description": "Use 0 for the first draft; otherwise use the current draft revision."
      },
      "generatedAt": {
        "type": "string",
        "format": "date-time",
        "description": "Exact current source or saved snapshot timestamp; do not normalize or truncate it."
      },
      "title": {
        "type": "string",
        "description": "1–200 characters after trimming."
      },
      "body": {
        "type": "string",
        "description": "1–20,000 characters after trimming."
      }
    },
    "required": [
      "requestId",
      "expectedRevision",
      "generatedAt",
      "title",
      "body"
    ],
    "description": "Existing draft save only. Stores the report without delivering it to anyone."
  },
  "TeacherTopicTaskRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "taskId": {
        "type": "string",
        "format": "uuid",
        "description": "ID of an existing native homework template, not an assignment."
      }
    },
    "required": [
      "requestId",
      "topicId",
      "taskId"
    ],
    "description": "Attach an existing template to a topic. IDs must be nonempty; no task or pupil assignment is created."
  },
  "CreateInvoice": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "description": {
        "type": "string",
        "description": "The server trims the description and requires 1–160 characters without control characters."
      },
      "amount": {
        "type": "number",
        "minimum": 0.01,
        "maximum": 9999999999.99,
        "description": "Positive currency amount with at most two decimal places."
      },
      "dueOn": {
        "anyOf": [
          {
            "type": "string",
            "format": "date"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "membershipId",
      "description",
      "amount"
    ]
  },
  "ClassAnnouncementView": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "title": {
        "type": "string"
      },
      "body": {
        "type": "string"
      },
      "publishedAt": {
        "type": "string",
        "format": "date-time"
      }
    },
    "required": [
      "id",
      "title",
      "body",
      "publishedAt"
    ]
  },
  "StructuredHomeworkPin": {
    "type": "object",
    "properties": {
      "taskId": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32",
        "minimum": 1
      },
      "maxPoints": {
        "type": "integer",
        "format": "int32",
        "minimum": 1,
        "maximum": 10,
        "description": "Optional teacher-selected practice weight; default 1, not official exam points."
      }
    },
    "required": [
      "taskId",
      "revision"
    ]
  },
  "StructuredHomeworkPolicy": {
    "type": "object",
    "properties": {
      "timerMinutes": {
        "anyOf": [
          {
            "type": "integer",
            "format": "int32",
            "minimum": 1,
            "maximum": 1440
          },
          {
            "type": "null"
          }
        ]
      },
      "allowLate": {
        "type": "boolean"
      },
      "allowResubmission": {
        "type": "boolean"
      },
      "reveal": {
        "type": "string",
        "enum": [
          "afterSubmission",
          "afterDeadline",
          "afterGrading",
          "never"
        ]
      }
    },
    "required": [
      "allowLate",
      "allowResubmission",
      "reveal"
    ]
  }
};
function matches(value: unknown, schema: Schema): boolean {
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.some(item => item === value)) return false;
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value, target); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value, s));
  switch (schema.type) {
    case "null": return value === null;
    case "string": return typeof value === "string" && (!schema.pattern || new RegExp(schema.pattern).test(value)) && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value)) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
    case "number": return typeof value === "number" && Number.isFinite(value) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
    case "array": return Array.isArray(value) && !!schema.items && (schema.minItems === undefined || value.length >= schema.minItems) && (schema.maxItems === undefined || value.length <= schema.maxItems) && value.every(v => matches(v, schema.items!));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string, unknown>;
      return (schema.required ?? []).every(k => Object.hasOwn(row,k)) &&
        Object.entries(schema.properties ?? {}).every(([k,s]) => !Object.hasOwn(row,k) || matches(row[k],s));
    }
    default: return false;
  }
}
// Project only contract-declared own properties, including nested array items.
function requestBody(value: unknown, schema: Schema): unknown {
  if (value === null || value === undefined) return value;
  if (schema.$ref) return requestBody(value, schemas[schema.$ref.split("/").pop() ?? ""]);
  if (schema.anyOf) return requestBody(value, schema.anyOf[0]);
  if (schema.type === "object" && typeof value === "object" && !Array.isArray(value)) {
    const input = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(schema.properties ?? {}).flatMap(([key, field]) => {
      const val = Object.hasOwn(input,key) ? input[key] : undefined;
      return val === undefined ? [] : [[key, requestBody(val,field)]];
    }));
  }
  if (schema.type === "array" && Array.isArray(value) && schema.items)
    return Array.from(value, item => requestBody(item, schema.items!));
  return value;
}
export interface TasReadClientOptions {
  /** Trusted configured origin, not user-provided or returned by an API. */
  origin: string;
  getToken: () => string | null;
  fetch?: typeof globalThis.fetch;
}
class TasTransport {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url = new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin = url.origin;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  protected async request<T>(path: string, schema: Schema, signal?: AbortSignal, mutation?: { method: "PATCH" | "POST"; json: string; success: readonly number[] }): Promise<T> {
    const token = this.options.getToken();
    if (!token) throw new TasApiError(401);
    const headers: Record<string,string> = { Authorization: "Bearer " + token, Accept: "application/json" };
    if (mutation) headers["Content-Type"] = "application/json";
    const response = await this.fetcher(new URL(path,this.origin), {
      ...(mutation ? { method: mutation.method, body: mutation.json } : { method: "GET" }),
      headers, cache: "no-store", credentials: "omit", redirect: "error", signal
    });
    if (!response.ok || (mutation && !mutation.success.includes(response.status))) throw new TasApiError(response.status);
    let value: unknown;
    try { value = await response.json(); } catch { throw new TasContractError(); }
    if (!matches(value,schema)) throw new TasContractError();
    return value as T;
  }
}
export class TasReadClient extends TasTransport {
  private read<T>(path: string, schema: Schema, signal?: AbortSignal): Promise<T> {
    return this.request<T>(path, schema, signal);
  }
  listPrograms(signal?: AbortSignal): Promise<Array<ProgramLookup>> {
    return this.read<Array<ProgramLookup>>("/api/v1/teacher/programs", {"type":"array","items":{"$ref":"#/components/schemas/ProgramLookup"}}, signal);
  }
  listStudents(signal?: AbortSignal): Promise<Array<TeacherStudentView>> {
    return this.read<Array<TeacherStudentView>>("/api/v1/teacher/students", {"type":"array","items":{"$ref":"#/components/schemas/TeacherStudentView"}}, signal);
  }
  listDashboardStudents(signal?: AbortSignal): Promise<Array<DashboardStudentName>> {
    const params = new URLSearchParams();
    params.set("summary", "dashboard");
    const search = params.toString();
    return this.read<Array<DashboardStudentName>>(("/api/v1/teacher/students" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/DashboardStudentName"}}, signal);
  }
  getStudent(membershipId: string, signal?: AbortSignal): Promise<TeacherStudentView> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<TeacherStudentView>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}`, {"$ref":"#/components/schemas/TeacherStudentView"}, signal);
  }
  listClasses(signal?: AbortSignal): Promise<Array<TeacherClassView>> {
    return this.read<Array<TeacherClassView>>("/api/v1/teacher/classes", {"type":"array","items":{"$ref":"#/components/schemas/TeacherClassView"}}, signal);
  }
  listGroups(signal?: AbortSignal): Promise<Array<TeacherGroupClassView>> {
    return this.read<Array<TeacherGroupClassView>>("/api/v1/teacher/groups", {"type":"array","items":{"$ref":"#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  listScheduleRules(signal?: AbortSignal): Promise<Array<TeacherScheduleRuleView>> {
    return this.read<Array<TeacherScheduleRuleView>>("/api/v1/teacher/schedule-rules", {"type":"array","items":{"$ref":"#/components/schemas/TeacherScheduleRuleView"}}, signal);
  }
  listLessons(signal?: AbortSignal): Promise<Array<TeacherLessonView>> {
    return this.read<Array<TeacherLessonView>>("/api/v1/teacher/lessons", {"type":"array","items":{"$ref":"#/components/schemas/TeacherLessonView"}}, signal);
  }
  listLessonsInRange(query: { from: string; to: string; }, signal?: AbortSignal): Promise<Array<TeacherLessonView>> {
    const params = new URLSearchParams();
    if (!matches(query.from, {"type":"string","format":"date-time"})) throw new TasContractError();
    params.set("from", String(query.from));
    if (!matches(query.to, {"type":"string","format":"date-time"})) throw new TasContractError();
    params.set("to", String(query.to));
    const search = params.toString();
    return this.read<Array<TeacherLessonView>>(("/api/v1/teacher/lessons" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherLessonView"}}, signal);
  }
  listSubscriptions(signal?: AbortSignal): Promise<Array<TeacherSubscriptionView>> {
    return this.read<Array<TeacherSubscriptionView>>("/api/v1/teacher/subscriptions", {"type":"array","items":{"$ref":"#/components/schemas/TeacherSubscriptionView"}}, signal);
  }
  getProfile(signal?: AbortSignal): Promise<ProfileRow> {
    return this.read<ProfileRow>("/api/v1/teacher/profile", {"$ref":"#/components/schemas/ProfileRow"}, signal);
  }
  getProfileSettings(signal?: AbortSignal): Promise<Settings> {
    return this.read<Settings>("/api/v1/teacher/profile/settings", {"$ref":"#/components/schemas/Settings"}, signal);
  }
  listNativeTasks(signal?: AbortSignal): Promise<Array<NativeTaskView>> {
    return this.read<Array<NativeTaskView>>("/api/v1/teacher/homework/native/tasks", {"type":"array","items":{"$ref":"#/components/schemas/NativeTaskView"}}, signal);
  }
  listNativeAssignments(signal?: AbortSignal): Promise<Array<NativeAssignmentView>> {
    return this.read<Array<NativeAssignmentView>>("/api/v1/teacher/homework/native/assignments", {"type":"array","items":{"$ref":"#/components/schemas/NativeAssignmentView"}}, signal);
  }
  listClassHomework(classId: string, signal?: AbortSignal): Promise<Array<NativeAssignmentView>> {
    if (!matches(classId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<NativeAssignmentView>>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}/homework`, {"type":"array","items":{"$ref":"#/components/schemas/NativeAssignmentView"}}, signal);
  }
  listGroupHomework(groupId: string, signal?: AbortSignal): Promise<Array<NativeAssignmentView>> {
    if (!matches(groupId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<NativeAssignmentView>>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/homework`, {"type":"array","items":{"$ref":"#/components/schemas/NativeAssignmentView"}}, signal);
  }
  listLessonHomework(lessonId: string, signal?: AbortSignal): Promise<Array<NativeAssignmentView>> {
    if (!matches(lessonId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<NativeAssignmentView>>(`/api/v1/teacher/lessons/${encodeURIComponent(lessonId)}/homework`, {"type":"array","items":{"$ref":"#/components/schemas/NativeAssignmentView"}}, signal);
  }
  getPupilHomework(membershipId: string, query: { page?: number; results?: boolean; month?: string; classId?: string; classKind?: string; } = {}, signal?: AbortSignal): Promise<StudentHomeworkPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.classId !== undefined) {
      if (!matches(query.classId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("classId", String(query.classId));
    }
    if (query.classKind !== undefined) {
      if (!matches(query.classKind, {"type":"string"})) throw new TasContractError();
      params.set("classKind", String(query.classKind));
    }
    const search = params.toString();
    return this.read<StudentHomeworkPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/homework` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/StudentHomeworkPage"}, signal);
  }
  listHomeworkCatalog(signal?: AbortSignal): Promise<Array<TeacherHomeworkCatalogView>> {
    return this.read<Array<TeacherHomeworkCatalogView>>("/api/v1/teacher/homework/catalog", {"type":"array","items":{"$ref":"#/components/schemas/TeacherHomeworkCatalogView"}}, signal);
  }
  listImportedHomeworkAssignments(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherHomeworkAssignmentView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherHomeworkAssignmentView>>(("/api/v1/teacher/homework/assignments" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherHomeworkAssignmentView"}}, signal);
  }
  listImportedHomeworkSubmissions(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherHomeworkSubmissionView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherHomeworkSubmissionView>>(("/api/v1/teacher/homework/submissions" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherHomeworkSubmissionView"}}, signal);
  }
  listHistoricalTests(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherTestResultView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherTestResultView>>(("/api/v1/teacher/tests/history" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherTestResultView"}}, signal);
  }
  listLiveTestAttempts(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherLiveTestAttemptView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherLiveTestAttemptView>>(("/api/v1/teacher/tests/attempts" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherLiveTestAttemptView"}}, signal);
  }
  listMockResults(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherMockResultView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherMockResultView>>(("/api/v1/teacher/mocks/results" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherMockResultView"}}, signal);
  }
  listMockTasks(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherMockTaskView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherMockTaskView>>(("/api/v1/teacher/mocks/tasks" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherMockTaskView"}}, signal);
  }
  listMockSessions(query: { membershipId?: string; } = {}, signal?: AbortSignal): Promise<Array<TeacherMockSessionView>> {
    const params = new URLSearchParams();
    if (query.membershipId !== undefined) {
      if (!matches(query.membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
      params.set("membershipId", String(query.membershipId));
    }
    const search = params.toString();
    return this.read<Array<TeacherMockSessionView>>(("/api/v1/teacher/mocks/sessions" + (search ? "?" + search : "")), {"type":"array","items":{"$ref":"#/components/schemas/TeacherMockSessionView"}}, signal);
  }
  listLibraryFolders(signal?: AbortSignal): Promise<Array<TeacherLibraryFolder>> {
    return this.read<Array<TeacherLibraryFolder>>("/api/v1/teacher/library-folders", {"type":"array","items":{"$ref":"#/components/schemas/TeacherLibraryFolder"}}, signal);
  }
  listMaterials(signal?: AbortSignal): Promise<Array<TeacherMaterialView>> {
    return this.read<Array<TeacherMaterialView>>("/api/v1/teacher/materials", {"type":"array","items":{"$ref":"#/components/schemas/TeacherMaterialView"}}, signal);
  }
  getMaterialPage(query: { pageSize: number; cursor?: string; }, signal?: AbortSignal): Promise<MaterialPageResult> {
    const params = new URLSearchParams();
    if (!matches(query.pageSize, {"type":"integer","format":"int32"})) throw new TasContractError();
    params.set("pageSize", String(query.pageSize));
    if (query.cursor !== undefined) {
      if (!matches(query.cursor, {"type":"string"})) throw new TasContractError();
      params.set("cursor", String(query.cursor));
    }
    const search = params.toString();
    return this.read<MaterialPageResult>(("/api/v1/teacher/materials" + (search ? "?" + search : "")), {"$ref":"#/components/schemas/MaterialPageResult"}, signal);
  }
  getMaterialCatalog(query: { pageSize: number; cursor?: string; folder?: string; kind?: string; }, signal?: AbortSignal): Promise<MaterialCatalogResult> {
    const params = new URLSearchParams();
    params.set("catalog", "true");
    if (!matches(query.pageSize, {"type":"integer","format":"int32"})) throw new TasContractError();
    params.set("pageSize", String(query.pageSize));
    if (query.cursor !== undefined) {
      if (!matches(query.cursor, {"type":"string"})) throw new TasContractError();
      params.set("cursor", String(query.cursor));
    }
    if (query.folder !== undefined) {
      if (!matches(query.folder, {"type":"string"})) throw new TasContractError();
      params.set("folder", String(query.folder));
    }
    if (query.kind !== undefined) {
      if (!matches(query.kind, {"type":"string"})) throw new TasContractError();
      params.set("kind", String(query.kind));
    }
    const search = params.toString();
    return this.read<MaterialCatalogResult>(("/api/v1/teacher/materials" + (search ? "?" + search : "")), {"$ref":"#/components/schemas/MaterialCatalogResult"}, signal);
  }
  getMixedLibrary(query: { pageSize: number; cursor?: string; }, signal?: AbortSignal): Promise<MixedLibraryResult> {
    const params = new URLSearchParams();
    params.set("catalog", "true");
    params.set("mixed", "true");
    params.set("folder", "");
    params.set("kind", "all");
    if (!matches(query.pageSize, {"type":"integer","format":"int32"})) throw new TasContractError();
    params.set("pageSize", String(query.pageSize));
    if (query.cursor !== undefined) {
      if (!matches(query.cursor, {"type":"string"})) throw new TasContractError();
      params.set("cursor", String(query.cursor));
    }
    const search = params.toString();
    return this.read<MixedLibraryResult>(("/api/v1/teacher/materials" + (search ? "?" + search : "")), {"$ref":"#/components/schemas/MixedLibraryResult"}, signal);
  }
  listClassMaterials(signal?: AbortSignal): Promise<Array<TeacherClassMaterialView>> {
    return this.read<Array<TeacherClassMaterialView>>("/api/v1/teacher/class-materials", {"type":"array","items":{"$ref":"#/components/schemas/TeacherClassMaterialView"}}, signal);
  }
  listLessonMaterials(signal?: AbortSignal): Promise<Array<TeacherLessonMaterialView>> {
    return this.read<Array<TeacherLessonMaterialView>>("/api/v1/teacher/lesson-materials", {"type":"array","items":{"$ref":"#/components/schemas/TeacherLessonMaterialView"}}, signal);
  }
  listClassTopics(signal?: AbortSignal): Promise<Array<TeacherClassTopicView>> {
    return this.read<Array<TeacherClassTopicView>>("/api/v1/teacher/class-topics", {"type":"array","items":{"$ref":"#/components/schemas/TeacherClassTopicView"}}, signal);
  }
  listTopicMaterials(signal?: AbortSignal): Promise<Array<TeacherTopicMaterialView>> {
    return this.read<Array<TeacherTopicMaterialView>>("/api/v1/teacher/topic-materials", {"type":"array","items":{"$ref":"#/components/schemas/TeacherTopicMaterialView"}}, signal);
  }
  listTopicTasks(signal?: AbortSignal): Promise<Array<TeacherTopicTaskView>> {
    return this.read<Array<TeacherTopicTaskView>>("/api/v1/teacher/topic-tasks", {"type":"array","items":{"$ref":"#/components/schemas/TeacherTopicTaskView"}}, signal);
  }
  listLessonTopics(signal?: AbortSignal): Promise<Array<TeacherLessonTopicSet>> {
    return this.read<Array<TeacherLessonTopicSet>>("/api/v1/teacher/lesson-topics", {"type":"array","items":{"$ref":"#/components/schemas/TeacherLessonTopicSet"}}, signal);
  }
  listRecordings(signal?: AbortSignal): Promise<Array<TeacherRecordingView>> {
    return this.read<Array<TeacherRecordingView>>("/api/v1/teacher/recordings", {"type":"array","items":{"$ref":"#/components/schemas/TeacherRecordingView"}}, signal);
  }
  listClassPrices(signal?: AbortSignal): Promise<Array<PriceRow>> {
    return this.read<Array<PriceRow>>("/api/v1/teacher/finance/class-prices", {"type":"array","items":{"$ref":"#/components/schemas/PriceRow"}}, signal);
  }
  listTuitionInvoices(signal?: AbortSignal): Promise<Array<Invoice>> {
    return this.read<Array<Invoice>>("/api/v1/teacher/tuition-invoices", {"type":"array","items":{"$ref":"#/components/schemas/Invoice"}}, signal);
  }
  getDashboardDebts(query: { day: string; }, signal?: AbortSignal): Promise<DashboardDebts> {
    const params = new URLSearchParams();
    params.set("summary", "dashboard");
    if (!matches(query.day, {"type":"string","format":"date"})) throw new TasContractError();
    params.set("day", String(query.day));
    const search = params.toString();
    return this.read<DashboardDebts>(("/api/v1/teacher/tuition-invoices" + (search ? "?" + search : "")), {"$ref":"#/components/schemas/DashboardDebts"}, signal);
  }
  listTuitionPayments(id: string, signal?: AbortSignal): Promise<Array<Payment>> {
    if (!matches(id, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<Payment>>(`/api/v1/teacher/tuition-invoices/${encodeURIComponent(id)}/payments`, {"type":"array","items":{"$ref":"#/components/schemas/Payment"}}, signal);
  }
  getPracticeResults(signal?: AbortSignal): Promise<PracticeFeed> {
    return this.read<PracticeFeed>("/api/v1/teacher/interactive-lessons/practice-results", {"$ref":"#/components/schemas/PracticeFeed"}, signal);
  }
  getWorkspaceAccess(signal?: AbortSignal): Promise<WorkspaceAccessView> {
    return this.read<WorkspaceAccessView>("/api/v1/teacher/workspace-access", {"$ref":"#/components/schemas/WorkspaceAccessView"}, signal);
  }
  getRecordingSource(id: string, signal?: AbortSignal): Promise<RecordingSourceView> {
    if (!matches(id, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<RecordingSourceView>(`/api/v1/teacher/recordings/${encodeURIComponent(id)}/source`, {"$ref":"#/components/schemas/RecordingSourceView"}, signal);
  }
  getPupilFeedback(membershipId: string, signal?: AbortSignal): Promise<FeedbackEditorView> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<FeedbackEditorView>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/feedback`, {"$ref":"#/components/schemas/FeedbackEditorView"}, signal);
  }
  getPupilHistoryImported(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryImportedPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "imported");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryImportedPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryImportedPage"}, signal);
  }
  getPupilHistoryTests(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryTestsPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "tests");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryTestsPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryTestsPage"}, signal);
  }
  getPupilHistoryLiveTests(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryLiveTestsPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "liveTests");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryLiveTestsPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryLiveTestsPage"}, signal);
  }
  getPupilHistoryMocks(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryMocksPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "mocks");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryMocksPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryMocksPage"}, signal);
  }
  getPupilHistoryMockTasks(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryMockTasksPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "mockTasks");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryMockTasksPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryMockTasksPage"}, signal);
  }
  getPupilHistoryMockSessions(membershipId: string, query: { page?: number; results?: boolean; month?: string; mockId?: string; mockDate?: string; } = {}, signal?: AbortSignal): Promise<HistoryMockSessionsPage> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const params = new URLSearchParams();
    params.set("source", "mockSessions");
    if (query.page !== undefined) {
      if (!matches(query.page, {"type":"integer","format":"int32"})) throw new TasContractError();
      params.set("page", String(query.page));
    }
    if (query.results !== undefined) {
      if (!matches(query.results, {"type":"boolean"})) throw new TasContractError();
      params.set("results", String(query.results));
    }
    if (query.month !== undefined) {
      if (!matches(query.month, {"type":"string"})) throw new TasContractError();
      params.set("month", String(query.month));
    }
    if (query.mockId !== undefined) {
      if (!matches(query.mockId, {"type":"string"})) throw new TasContractError();
      params.set("mockId", String(query.mockId));
    }
    if (query.mockDate !== undefined) {
      if (!matches(query.mockDate, {"type":"string","format":"date"})) throw new TasContractError();
      params.set("mockDate", String(query.mockDate));
    }
    const search = params.toString();
    return this.read<HistoryMockSessionsPage>((`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/history` + (search ? "?" + search : "")), {"$ref":"#/components/schemas/HistoryMockSessionsPage"}, signal);
  }
  listClassAnnouncements(kind: "individual" | "group", classId: string, signal?: AbortSignal): Promise<Array<ClassAnnouncementView>> {
    if (!matches(kind, {"type":"string","enum":["individual","group"]})) throw new TasContractError();
    if (!matches(classId, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<ClassAnnouncementView>>(`/api/v1/teacher/class-announcements/${encodeURIComponent(kind)}/${encodeURIComponent(classId)}`, {"type":"array","maxItems":50,"items":{"$ref":"#/components/schemas/ClassAnnouncementView"}}, signal);
  }
}

export class TasWriteClient extends TasTransport {
  async createScheduleRule(input: TeacherScheduleRuleCreateRequest, signal?: AbortSignal): Promise<TeacherScheduleRuleView> {
    const schema = {"$ref":"#/components/schemas/TeacherScheduleRuleCreateRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherScheduleRuleView>("/api/v1/teacher/schedule-rules", {"$ref":"#/components/schemas/TeacherScheduleRuleView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async createLesson(input: TeacherLessonWriteRequest, signal?: AbortSignal): Promise<TeacherLessonWriteResponse> {
    const schema = {"$ref":"#/components/schemas/TeacherLessonWriteRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherLessonWriteResponse>("/api/v1/teacher/lessons", {"$ref":"#/components/schemas/TeacherLessonWriteResponse"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async updateProfile(input: { displayName: string }, signal?: AbortSignal): Promise<ProfileRow> {
    const schema = {"type":"object","required":["displayName"],"properties":{"displayName":{"type":"string","description":"The server trims whitespace and requires 1–120 UTF-16 code units without control characters after trimming."}}};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<ProfileRow>("/api/v1/teacher/profile", {"$ref":"#/components/schemas/ProfileRow"}, signal, { method: "PATCH", json: JSON.stringify(body), success: [200] });
  }
  async createHomeworkTask(input: CreateNativeTaskRequest, signal?: AbortSignal): Promise<NativeTaskView> {
    const schema = {"$ref":"#/components/schemas/CreateNativeTaskRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<NativeTaskView>("/api/v1/teacher/homework/native/tasks", {"$ref":"#/components/schemas/NativeTaskView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async assignHomework(input: AssignNativeTaskRequest, signal?: AbortSignal): Promise<Array<string>> {
    const schema = {"$ref":"#/components/schemas/AssignNativeTaskRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<Array<string>>("/api/v1/teacher/homework/native/assignments", {"type":"array","items":{"type":"string","format":"uuid"}}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async createLibraryFolder(input: CreateLibraryFolderRequest, signal?: AbortSignal): Promise<LibraryFolderReceipt> {
    const schema = {"$ref":"#/components/schemas/CreateLibraryFolderRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<LibraryFolderReceipt>("/api/v1/teacher/library-folders", {"$ref":"#/components/schemas/LibraryFolderReceipt"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async attachExistingClassMaterial(input: AttachExistingClassMaterialRequest, signal?: AbortSignal): Promise<TeacherClassMaterialView> {
    const schema = {"$ref":"#/components/schemas/AttachExistingClassMaterialRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherClassMaterialView>("/api/v1/teacher/class-materials", {"$ref":"#/components/schemas/TeacherClassMaterialView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async attachLessonMaterial(input: TeacherLessonMaterialWriteRequest, signal?: AbortSignal): Promise<TeacherLessonMaterialView> {
    const schema = {"$ref":"#/components/schemas/TeacherLessonMaterialWriteRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherLessonMaterialView>("/api/v1/teacher/lesson-materials", {"$ref":"#/components/schemas/TeacherLessonMaterialView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async createClassTopic(input: TeacherClassTopicCreateRequest, signal?: AbortSignal): Promise<TeacherClassTopicView> {
    const schema = {"$ref":"#/components/schemas/TeacherClassTopicCreateRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherClassTopicView>("/api/v1/teacher/class-topics", {"$ref":"#/components/schemas/TeacherClassTopicView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async attachTopicMaterial(input: TeacherTopicMaterialRequest, signal?: AbortSignal): Promise<TeacherTopicMaterialView> {
    const schema = {"$ref":"#/components/schemas/TeacherTopicMaterialRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherTopicMaterialView>("/api/v1/teacher/topic-materials", {"$ref":"#/components/schemas/TeacherTopicMaterialView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async attachHomeworkTemplateToTopic(input: TeacherTopicTaskRequest, signal?: AbortSignal): Promise<TeacherTopicTaskView> {
    const schema = {"$ref":"#/components/schemas/TeacherTopicTaskRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherTopicTaskView>("/api/v1/teacher/topic-tasks", {"$ref":"#/components/schemas/TeacherTopicTaskView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async replaceLessonTopics(input: TeacherLessonTopicRequest, signal?: AbortSignal): Promise<TeacherLessonTopicSet> {
    const schema = {"$ref":"#/components/schemas/TeacherLessonTopicRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherLessonTopicSet>("/api/v1/teacher/lesson-topics", {"$ref":"#/components/schemas/TeacherLessonTopicSet"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async createTuitionInvoice(input: CreateInvoice, signal?: AbortSignal): Promise<Invoice> {
    const schema = {"$ref":"#/components/schemas/CreateInvoice"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<Invoice>("/api/v1/teacher/tuition-invoices", {"$ref":"#/components/schemas/Invoice"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async savePupilFeedbackDraft(membershipId: string, input: SaveFeedbackRequest, signal?: AbortSignal): Promise<FeedbackDraftView> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/SaveFeedbackRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<FeedbackDraftView>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/feedback`, {"$ref":"#/components/schemas/FeedbackDraftView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async correctLesson(lessonId: string, input: TeacherLessonCorrectionRequest, signal?: AbortSignal): Promise<TeacherLessonView> {
    if (!matches(lessonId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherLessonCorrectionRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherLessonView>(`/api/v1/teacher/lessons/${encodeURIComponent(lessonId)}/correct`, {"$ref":"#/components/schemas/TeacherLessonView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async saveLessonParticipantFeedback(lessonId: string, membershipId: string, input: TeacherLessonFeedbackRequest, signal?: AbortSignal): Promise<TeacherLessonView> {
    if (!matches(lessonId, { type: "string", format: "uuid" })) throw new TasContractError();
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherLessonFeedbackRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherLessonView>(`/api/v1/teacher/lessons/${encodeURIComponent(lessonId)}/participants/${encodeURIComponent(membershipId)}/result`, {"$ref":"#/components/schemas/TeacherLessonView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async assignContextHomework(input: AssignNativeTaskRequest, signal?: AbortSignal): Promise<Array<string>> {
    const schema = {"$ref":"#/components/schemas/AssignNativeTaskRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<Array<string>>("/api/v1/teacher/homework/native/context-assignments", {"type":"array","items":{"type":"string","format":"uuid"}}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async assignGroupHomework(input: AssignNativeTaskRequest, signal?: AbortSignal): Promise<Array<string>> {
    const schema = {"$ref":"#/components/schemas/AssignNativeTaskRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<Array<string>>("/api/v1/teacher/homework/native/group-assignments", {"type":"array","items":{"type":"string","format":"uuid"}}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async gradeHomework(input: GradeNativeAnswerRequest, signal?: AbortSignal): Promise<NativeGradeReceipt> {
    const schema = {"$ref":"#/components/schemas/GradeNativeAnswerRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<NativeGradeReceipt>("/api/v1/teacher/homework/native/grades", {"$ref":"#/components/schemas/NativeGradeReceipt"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
  async editStudent(membershipId: string, input: TeacherEditStudentRequest, signal?: AbortSignal): Promise<TeacherStudentView> {
    if (!matches(membershipId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherEditStudentRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherStudentView>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/edit`, {"$ref":"#/components/schemas/TeacherStudentView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async editIndividualClass(classId: string, input: TeacherUpdateClassRequest, signal?: AbortSignal): Promise<TeacherClassView> {
    if (!matches(classId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherUpdateClassRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherClassView>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}`, {"$ref":"#/components/schemas/TeacherClassView"}, signal, { method: "PATCH", json: JSON.stringify(body), success: [200] });
  }
  async editGroupClass(groupId: string, input: TeacherUpdateGroupRequest, signal?: AbortSignal): Promise<TeacherGroupClassView> {
    if (!matches(groupId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherUpdateGroupRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherGroupClassView>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}`, {"$ref":"#/components/schemas/TeacherGroupClassView"}, signal, { method: "PATCH", json: JSON.stringify(body), success: [200] });
  }
  async updateScheduleRule(ruleId: string, input: TeacherScheduleRuleUpdateRequest, signal?: AbortSignal): Promise<TeacherScheduleRuleView> {
    if (!matches(ruleId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherScheduleRuleUpdateRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherScheduleRuleView>(`/api/v1/teacher/schedule-rules/${encodeURIComponent(ruleId)}`, {"$ref":"#/components/schemas/TeacherScheduleRuleView"}, signal, { method: "PATCH", json: JSON.stringify(body), success: [200] });
  }
  async disableScheduleRule(ruleId: string, input: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<TeacherScheduleRuleView> {
    if (!matches(ruleId, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/TeacherClassRevisionRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherScheduleRuleView>(`/api/v1/teacher/schedule-rules/${encodeURIComponent(ruleId)}/disable`, {"$ref":"#/components/schemas/TeacherScheduleRuleView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async previewSchedulePeriod(input: TeacherPeriodPreviewRequest, signal?: AbortSignal): Promise<Array<TeacherPeriodCandidate>> {
    const schema = {"$ref":"#/components/schemas/TeacherPeriodPreviewRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<Array<TeacherPeriodCandidate>>("/api/v1/teacher/schedule-rules/period-preview", {"type":"array","items":{"$ref":"#/components/schemas/TeacherPeriodCandidate"}}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async saveSchedulePeriod(input: TeacherPeriodPlanRequest, signal?: AbortSignal): Promise<TeacherPeriodPlanResponse> {
    const schema = {"$ref":"#/components/schemas/TeacherPeriodPlanRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherPeriodPlanResponse>("/api/v1/teacher/schedule-rules/period-plan", {"$ref":"#/components/schemas/TeacherPeriodPlanResponse"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async applySchedule(input: TeacherScheduleApplyRequest, signal?: AbortSignal): Promise<TeacherScheduleApplyResponse> {
    const schema = {"$ref":"#/components/schemas/TeacherScheduleApplyRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherScheduleApplyResponse>("/api/v1/teacher/schedule-rules/apply", {"$ref":"#/components/schemas/TeacherScheduleApplyResponse"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async moveClassTopic(input: TeacherTopicMoveRequest, signal?: AbortSignal): Promise<TeacherClassTopicView> {
    const schema = {"$ref":"#/components/schemas/TeacherTopicMoveRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherClassTopicView>("/api/v1/teacher/class-topics/move", {"$ref":"#/components/schemas/TeacherClassTopicView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async setClassTopicCompletion(input: TeacherTopicCompletionRequest, signal?: AbortSignal): Promise<TeacherClassTopicView> {
    const schema = {"$ref":"#/components/schemas/TeacherTopicCompletionRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<TeacherClassTopicView>("/api/v1/teacher/class-topics/completion", {"$ref":"#/components/schemas/TeacherClassTopicView"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async renameLibraryFolder(id: string, input: RenameLibraryFolderRequest, signal?: AbortSignal): Promise<LibraryFolderReceipt> {
    if (!matches(id, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/RenameLibraryFolderRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<LibraryFolderReceipt>(`/api/v1/teacher/library-folders/${encodeURIComponent(id)}/rename`, {"$ref":"#/components/schemas/LibraryFolderReceipt"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
  async moveLibraryMaterial(id: string, input: MoveMaterialRequest, signal?: AbortSignal): Promise<MaterialMoveReceipt> {
    if (!matches(id, { type: "string", format: "uuid" })) throw new TasContractError();
    const schema = {"$ref":"#/components/schemas/MoveMaterialRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    return this.request<MaterialMoveReceipt>(`/api/v1/teacher/materials/${encodeURIComponent(id)}/move`, {"$ref":"#/components/schemas/MaterialMoveReceipt"}, signal, { method: "POST", json: JSON.stringify(body), success: [200] });
  }
}

export class TasStudentHomeworkClient extends TasTransport {
  listMyHomework(signal?: AbortSignal): Promise<Array<NativeAssignmentView>> {
    return this.request<Array<NativeAssignmentView>>("/api/v1/homework/native/assignments", {"type":"array","items":{"$ref":"#/components/schemas/NativeAssignmentView"}}, signal);
  }
  async submitHomework(input: SubmitNativeAnswerRequest, signal?: AbortSignal): Promise<NativeSubmissionReceipt> {
    const schema = {"$ref":"#/components/schemas/SubmitNativeAnswerRequest"};
    const body = requestBody(input, schema);
    if (!matches(body, schema)) throw new TypeError("Invalid TAS request body");
    const answerLength = typeof input.answer === "string" ? input.answer.trim().length : 0;
    if (answerLength > 10000 || (answerLength === 0 && input.attachmentIds?.length !== 1)) throw new TypeError("Invalid TAS homework answer");
    return this.request<NativeSubmissionReceipt>("/api/v1/homework/native/submissions", {"$ref":"#/components/schemas/NativeSubmissionReceipt"}, signal, { method: "POST", json: JSON.stringify(body), success: [200, 201] });
  }
}
