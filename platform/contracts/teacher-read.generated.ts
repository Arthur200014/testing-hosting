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
  studentMembershipId: string;
  studentName: string;
  programId: string;
  programName: string;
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

export class TasApiError extends Error {
  constructor(public readonly status: number) { super("TAS API request failed (" + status + ")"); this.name = "TasApiError"; }
}
export class TasContractError extends Error {
  constructor() { super("Incompatible TAS API response"); this.name = "TasContractError"; }
}
type Schema = { type?: string; format?: string; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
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
      "programName": {
        "type": "string"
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
  }
};
function matches(value: unknown, schema: Schema): boolean {
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value, target); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value, s));
  switch (schema.type) {
    case "null": return value === null;
    case "string": return typeof value === "string" && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value));
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "array": return Array.isArray(value) && !!schema.items && value.every(v => matches(v, schema.items!));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string, unknown>;
      return (schema.required ?? []).every(k => Object.hasOwn(row,k)) &&
        Object.entries(schema.properties ?? {}).every(([k,s]) => !Object.hasOwn(row,k) || matches(row[k],s));
    }
    default: return false;
  }
}
export interface TasReadClientOptions {
  /** Trusted configured origin, not user-provided or returned by an API. */
  origin: string;
  getToken: () => string | null;
  fetch?: typeof globalThis.fetch;
}
export class TasReadClient {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url = new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin = url.origin;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  private async read<T>(path: string, schema: Schema, signal?: AbortSignal): Promise<T> {
    const token = this.options.getToken();
    if (!token) throw new TasApiError(401);
    const response = await this.fetcher(new URL(path,this.origin), { method: "GET", headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store", credentials: "omit", redirect: "error", signal });
    if (!response.ok) throw new TasApiError(response.status);
    let value: unknown;
    try { value = await response.json(); } catch { throw new TasContractError(); }
    if (!matches(value,schema)) throw new TasContractError();
    return value as T;
  }
  listPrograms(signal?: AbortSignal): Promise<Array<ProgramLookup>> {
    return this.read<Array<ProgramLookup>>("/api/v1/teacher/programs", {"type":"array","items":{"$ref":"#/components/schemas/ProgramLookup"}}, signal);
  }
  listStudents(signal?: AbortSignal): Promise<Array<TeacherStudentView>> {
    return this.read<Array<TeacherStudentView>>("/api/v1/teacher/students", {"type":"array","items":{"$ref":"#/components/schemas/TeacherStudentView"}}, signal);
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
  listTuitionPayments(id: string, signal?: AbortSignal): Promise<Array<Payment>> {
    if (!matches(id, { type: "string", format: "uuid" })) throw new TasContractError();
    return this.read<Array<Payment>>(`/api/v1/teacher/tuition-invoices/${encodeURIComponent(id)}/payments`, {"type":"array","items":{"$ref":"#/components/schemas/Payment"}}, signal);
  }
  getPracticeResults(signal?: AbortSignal): Promise<PracticeFeed> {
    return this.read<PracticeFeed>("/api/v1/teacher/interactive-lessons/practice-results", {"$ref":"#/components/schemas/PracticeFeed"}, signal);
  }
}
