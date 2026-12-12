// Generated from teacher-write.openapi.json by generate-write-client.mjs. Do not edit.
import { TasApiError, TasContractError } from './teacher-read.generated';
import type { TasReadClientOptions, FeedbackDraftView, FeedbackInput, FeedbackNativeWork, FeedbackReportData, Invoice, NativeTaskView, Payment, PriceRow, ProfileRow, TeacherClassMaterialView, TeacherClassTopicView, TeacherClassView, TeacherGroupClassView, TeacherGroupMemberView, TeacherHomeworkAssignmentView, TeacherHomeworkCatalogView, TeacherLessonMaterialView, TeacherLessonParticipantView, TeacherLessonTopicSet, TeacherLessonView, TeacherLiveTestAttemptView, TeacherMockResultView, TeacherScheduleRuleView, TeacherStudentView, TeacherSubscriptionView, TeacherTestResultView, TeacherTopicMaterialView, TeacherTopicTaskView } from './teacher-read.generated';

export interface TeacherStudentProfile {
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

export interface TeacherStudentProfileInput {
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

export interface TeacherCreateStudentRequest {
  requestId: string;
  programId: string;
  studentName?: string | null;
  profile?: TeacherStudentProfileInput | null;
}

export interface TeacherEditStudentRequest {
  studentName?: string | null;
  profile?: TeacherStudentProfileInput | null;
  expectedStudentName?: string | null;
  expectedProfile?: TeacherStudentProfileInput | null;
}

export interface TeacherCreateStudentResponse {
  membershipId: string;
  studentId: string;
  studentName: string;
  programId: string;
  inviteCode: string;
  profile: TeacherStudentProfile;
}

export interface TeacherArchiveStudentResponse {
  membershipId: string;
  isActive: boolean;
}

export interface TeacherCreateClassRequest {
  requestId: string;
  studentMembershipId: string;
  title?: string | null;
  description?: string | null;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
  coverStyle?: string | null;
}

export interface TeacherUpdateClassRequest {
  expectedRevision: number;
  title?: string | null;
  description?: string | null;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
  coverStyle?: string | null;
}

export interface TeacherClassRevisionRequest {
  expectedRevision: number;
}

export interface TeacherCreateGroupRequest {
  requestId: string;
  title?: string | null;
  memberIds?: Array<string> | null;
  description?: string | null;
  coverStyle?: string | null;
  capacity?: number;
  autoApproveInvites?: boolean;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
}

export interface TeacherUpdateGroupRequest {
  expectedRevision: number;
  title?: string | null;
  memberIds?: Array<string> | null;
  description?: string | null;
  coverStyle?: string | null;
  capacity?: number;
  autoApproveInvites?: boolean;
  durationMinutes?: number | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
  allowLessonChat?: boolean;
  allowPrivateMessages?: boolean;
}

export interface ClassInviteIssueResponse {
  code: string;
  expiresAt: string;
  revision: number;
}

export interface ClassInviteStateResponse {
  status: string;
  revision: number;
  acceptedAt: string | null;
}

export interface GroupInviteIssueResponse {
  code: string;
  expiresAt: string;
  revision: number;
}

export interface GroupInviteRevokeResponse {
  status: string;
  revision: number;
}

export interface TeacherScheduleRuleCreateRequest {
  requestId: string;
  classId: string;
  classKind?: string | null;
  daysMask: number;
  startMinute: number;
  durationMinutes: number;
  timeZoneId?: string | null;
  isActive?: boolean;
}

export interface TeacherScheduleRuleUpdateRequest {
  expectedRevision: number;
  daysMask: number;
  startMinute: number;
  durationMinutes: number;
  timeZoneId?: string | null;
  isActive: boolean;
}

export interface TeacherPeriodPreviewRequest {
  classId: string;
  classKind?: string | null;
  from: string;
  to?: string;
  count?: number | null;
}

export interface TeacherPeriodCandidate {
  ruleId: string;
  lessonAt: string;
  durationMinutes: number;
  timeZoneId: string;
  existingLessonIds: Array<string>;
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

export interface TeacherLessonParticipantRequest {
  membershipId: string;
  durationMinutes: number;
  taskNumbers?: string | null;
  topicComment?: string | null;
  attendanceStatus?: string | null;
}

export interface TeacherLessonWriteRequest {
  requestId: string;
  lessonAt?: string | null;
  participants?: Array<TeacherLessonParticipantRequest> | null;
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
  expectedRevision?: string | null;
  lessonAt?: string | null;
  participants?: Array<TeacherLessonParticipantRequest> | null;
  complete?: boolean;
}

export interface TeacherLessonFeedbackRequest {
  expectedRevision?: string | null;
  reaction?: string | null;
  feedback?: string | null;
}

export interface TeacherLessonHomeworkRequest {
  lesson?: TeacherLessonWriteRequest | null;
  catalogItemId?: string | null;
  deadlineHours?: number | null;
  nativeTaskId?: string | null;
}

export interface TeacherCreateHomeworkCatalogRequest {
  requestId: string;
  programId: string;
  taskNumber: number;
  name?: string | null;
  url?: string | null;
}

export interface TeacherAssignHomeworkRequest {
  requestId: string;
  catalogItemId: string;
  assignedAt?: string | null;
  deadlineHours: number;
  membershipIds?: Array<string> | null;
}

export interface TeacherAssignHomeworkResponse {
  requestId: string;
  homeworkId: string;
  assignmentIds: Array<string>;
}

export interface TeacherLessonHomeworkResponse {
  lesson: TeacherLessonWriteResponse;
  homework: TeacherAssignHomeworkResponse | null;
  nativeAssignmentIds: Array<string> | null;
}

export interface CreateNativeTaskRequest {
  requestId: string;
  programId: string;
  title?: string | null;
  prompt?: string | null;
}

export interface AssignNativeTaskRequest {
  requestId: string;
  taskId: string;
  membershipIds?: Array<string> | null;
  deadlineHours: number;
  groupClassId?: string | null;
  individualClassId?: string | null;
  lessonId?: string | null;
}

export interface GradeNativeAnswerRequest {
  requestId: string;
  assignmentId: string;
  scorePercent: number;
  feedback?: string | null;
}

export interface NativeGradeReceipt {
  id: string;
  scorePercent: number | null;
  teacherFeedback: string | null;
  gradedAt: string | null;
}

export interface TeacherClassMaterialWriteRequest {
  requestId: string;
  classId: string;
  classKind: string;
  materialId?: string | null;
  title?: string | null;
  url?: string | null;
}

export interface TeacherLessonMaterialWriteRequest {
  requestId: string;
  lessonId: string;
  materialId: string;
}

export interface CreateLibraryFolderRequest {
  requestId: string;
  title?: string | null;
}

export interface RenameLibraryFolderRequest {
  requestId: string;
  expectedRevision: number;
  title?: string | null;
}

export interface MoveMaterialRequest {
  requestId: string;
  expectedRevision: number;
  folderId?: string | null;
}

export interface RenameMaterialRequest {
  requestId: string;
  expectedRevision: number;
  title?: string | null;
}

export interface UnlinkMaterialRequest {
  requestId: string;
  linkKind?: string | null;
  linkId: string;
}

export interface DeleteMaterialRequest {
  requestId: string;
  expectedRevision: number;
}

export interface IdRevisionReceipt {
  id: string;
  revision: number;
}

export interface MaterialRevisionReceipt {
  materialId: string;
  revision: number;
}

export interface TeacherClassTopicCreateRequest {
  requestId: string;
  classId: string;
  classKind: string;
  title?: string | null;
  plan?: string | null;
}

export interface TeacherTopicMaterialRequest {
  requestId: string;
  topicId: string;
  materialId: string;
}

export interface TeacherTopicTaskRequest {
  requestId: string;
  topicId: string;
  taskId: string;
}

export interface TeacherTopicCompletionRequest {
  topicId: string;
  completed?: boolean | null;
  expectedRevision?: number | null;
}

export interface TeacherTopicMoveRequest {
  topicId: string;
  direction: string;
  expectedOrder?: Array<string> | null;
}

export interface TeacherLessonTopicRequest {
  lessonId: string;
  expectedRevision?: number | null;
  topicIds?: Array<string> | null;
}

export interface RecordingWriteRequest {
  requestId: string;
  lessonId: string;
  title?: string | null;
  sourceUrl?: string | null;
  expectedRevision?: number;
  accessUntil?: string | null;
  isAvailable?: boolean;
}

export interface CreateInvoice {
  requestId: string;
  membershipId: string;
  description?: string | null;
  amount: number;
  dueOn?: string | null;
}

export interface RecordPayment {
  requestId: string;
  amount: number;
  receivedOn: string;
  note?: string | null;
}

export interface PriceWrite {
  expectedRevision: number;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  priceBasis?: string | null;
}

export interface TeacherSubscriptionWriteRequest {
  packageSize: number;
  resetAt?: string | null;
  lessonPrice?: number | null;
  baseLessonCount?: number | null;
  expectedUpdatedAt?: string | null;
}

export interface UpdateProfileRequest {
  displayName?: string | null;
}

export interface PasswordRequest {
  currentPassword?: string | null;
  newPassword?: string | null;
}

export interface RemindersRequest {
  lessonReminders?: boolean | null;
  overdueInvoiceReminders?: boolean | null;
}

export interface PaymentDetailsRequest {
  recipient?: string | null;
  bank?: string | null;
  url?: string | null;
}

export interface SaveFeedbackRequest {
  requestId: string;
  expectedRevision: number;
  generatedAt: string;
  title?: string | null;
  body?: string | null;
}

export interface InviteRequest {
  email?: string | null;
}

export interface WorkspaceInviteReceipt {
  id: string;
  email: string;
  expiresAt: string;
  code: string;
}

type Schema = { "x-tas-clr-type"?: string; type?: string; format?: string; const?: string; enum?: readonly string[]; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
const schemas: Readonly<Record<string, Schema>> = {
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
    "required": [
      "grade",
      "groupId",
      "targetScore",
      "targetGrade",
      "initialScore",
      "initialPrimaryScore",
      "initialGrade",
      "parentName",
      "notes"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherStudentProfile"
  },
  "TeacherStudentProfileInput": {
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
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherStudentProfile"
  },
  "TeacherCreateStudentRequest": {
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
      "profile": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherStudentProfileInput"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "programId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherCreateStudentRequest"
  },
  "TeacherEditStudentRequest": {
    "type": "object",
    "properties": {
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
      "profile": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherStudentProfileInput"
          },
          {
            "type": "null"
          }
        ]
      },
      "expectedStudentName": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "expectedProfile": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherStudentProfileInput"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherEditStudentRequest"
  },
  "TeacherCreateStudentResponse": {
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
      "inviteCode": {
        "type": "string"
      },
      "profile": {
        "$ref": "#/components/schemas/TeacherStudentProfile"
      }
    },
    "required": [
      "membershipId",
      "studentId",
      "studentName",
      "programId",
      "inviteCode",
      "profile"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherCreateStudentResponse"
  },
  "TeacherArchiveStudentResponse": {
    "type": "object",
    "properties": {
      "membershipId": {
        "type": "string",
        "format": "uuid"
      },
      "isActive": {
        "type": "boolean"
      }
    },
    "required": [
      "membershipId",
      "isActive"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Students.TeacherArchiveStudentResponse"
  },
  "TeacherCreateClassRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "studentMembershipId": {
        "type": "string",
        "format": "uuid"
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
      "coverStyle": {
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
      "studentMembershipId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherCreateClassRequest"
  },
  "TeacherUpdateClassRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      "coverStyle": {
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
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherUpdateClassRequest"
  },
  "TeacherClassRevisionRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherClassRevisionRequest"
  },
  "TeacherCreateGroupRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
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
      "memberIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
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
      "coverStyle": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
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
      }
    },
    "required": [
      "requestId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherCreateGroupRequest"
  },
  "TeacherUpdateGroupRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      "memberIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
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
      "coverStyle": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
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
      }
    },
    "required": [
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherUpdateGroupRequest"
  },
  "ClassInviteIssueResponse": {
    "type": "object",
    "properties": {
      "code": {
        "type": "string"
      },
      "expiresAt": {
        "type": "string",
        "format": "date-time"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "code",
      "expiresAt",
      "revision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.ClassInviteIssueResponse"
  },
  "ClassInviteStateResponse": {
    "type": "object",
    "properties": {
      "status": {
        "type": "string"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      },
      "acceptedAt": {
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
      "status",
      "revision",
      "acceptedAt"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.ClassInviteStateResponse"
  },
  "GroupInviteIssueResponse": {
    "type": "object",
    "properties": {
      "code": {
        "type": "string"
      },
      "expiresAt": {
        "type": "string",
        "format": "date-time"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "code",
      "expiresAt",
      "revision"
    ]
  },
  "GroupInviteRevokeResponse": {
    "type": "object",
    "properties": {
      "status": {
        "type": "string"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "status",
      "revision"
    ]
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
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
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
      "isActive": {
        "type": "boolean"
      }
    },
    "required": [
      "requestId",
      "classId",
      "daysMask",
      "startMinute",
      "durationMinutes"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherScheduleRuleCreateRequest"
  },
  "TeacherScheduleRuleUpdateRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      "isActive": {
        "type": "boolean"
      }
    },
    "required": [
      "expectedRevision",
      "daysMask",
      "startMinute",
      "durationMinutes",
      "isActive"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherScheduleRuleUpdateRequest"
  },
  "TeacherPeriodPreviewRequest": {
    "type": "object",
    "properties": {
      "classId": {
        "type": "string",
        "format": "uuid"
      },
      "classKind": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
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
            "format": "int32"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "classId",
      "from"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherPeriodPreviewRequest"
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
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherPeriodCandidate"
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
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherPeriodPlanRequest"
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
        "format": "int32"
      }
    },
    "required": [
      "createdLessonIds",
      "skippedCount"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherPeriodPlanResponse"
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
      "durationMinutes"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonParticipantRequest"
  },
  "TeacherLessonWriteRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "lessonAt": {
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
      "participants": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/TeacherLessonParticipantRequest"
            }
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
      "requestId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonWriteRequest"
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
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonWriteResponse"
  },
  "TeacherLessonCorrectionRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "lessonAt": {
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
      "participants": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/TeacherLessonParticipantRequest"
            }
          },
          {
            "type": "null"
          }
        ]
      },
      "complete": {
        "type": "boolean"
      }
    },
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonCorrectionRequest"
  },
  "TeacherLessonFeedbackRequest": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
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
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonFeedbackRequest"
  },
  "TeacherLessonHomeworkRequest": {
    "type": "object",
    "properties": {
      "lesson": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherLessonWriteRequest"
          },
          {
            "type": "null"
          }
        ]
      },
      "catalogItemId": {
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
      "deadlineHours": {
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
      "nativeTaskId": {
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
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonHomeworkRequest"
  },
  "TeacherCreateHomeworkCatalogRequest": {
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
      "taskNumber": {
        "type": "integer",
        "format": "int32"
      },
      "name": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "url": {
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
      "programId",
      "taskNumber"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.TeacherCreateHomeworkCatalogRequest"
  },
  "TeacherAssignHomeworkRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "catalogItemId": {
        "type": "string",
        "format": "uuid"
      },
      "assignedAt": {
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
      "deadlineHours": {
        "type": "integer",
        "format": "int32"
      },
      "membershipIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "requestId",
      "catalogItemId",
      "deadlineHours"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.TeacherAssignHomeworkRequest"
  },
  "TeacherAssignHomeworkResponse": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "homeworkId": {
        "type": "string"
      },
      "assignmentIds": {
        "type": "array",
        "items": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "required": [
      "requestId",
      "homeworkId",
      "assignmentIds"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.TeacherAssignHomeworkResponse"
  },
  "TeacherLessonHomeworkResponse": {
    "type": "object",
    "properties": {
      "lesson": {
        "$ref": "#/components/schemas/TeacherLessonWriteResponse"
      },
      "homework": {
        "anyOf": [
          {
            "$ref": "#/components/schemas/TeacherAssignHomeworkResponse"
          },
          {
            "type": "null"
          }
        ]
      },
      "nativeAssignmentIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "lesson",
      "homework",
      "nativeAssignmentIds"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonHomeworkResponse"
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
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "prompt": {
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
      "programId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.CreateNativeTaskRequest"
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
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ]
      },
      "deadlineHours": {
        "type": "integer",
        "format": "int32"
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
      }
    },
    "required": [
      "requestId",
      "taskId",
      "deadlineHours"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.AssignNativeTaskRequest"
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
        "format": "int32"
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
      "requestId",
      "assignmentId",
      "scorePercent"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Homework.GradeNativeAnswerRequest"
  },
  "NativeGradeReceipt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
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
      }
    },
    "required": [
      "id",
      "scorePercent",
      "teacherFeedback",
      "gradedAt"
    ]
  },
  "TeacherClassMaterialWriteRequest": {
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
        "type": "string"
      },
      "materialId": {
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
      "url": {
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
      "classId",
      "classKind"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherClassMaterialWriteRequest"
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
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonMaterialWriteRequest"
  },
  "CreateLibraryFolderRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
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
      }
    },
    "required": [
      "requestId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.CreateLibraryFolderRequest"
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
        "format": "int32"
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
      }
    },
    "required": [
      "requestId",
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.RenameLibraryFolderRequest"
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
      }
    },
    "required": [
      "requestId",
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.MoveMaterialRequest"
  },
  "RenameMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      }
    },
    "required": [
      "requestId",
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.RenameMaterialRequest"
  },
  "UnlinkMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "linkKind": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "linkId": {
        "type": "string",
        "format": "uuid"
      }
    },
    "required": [
      "requestId",
      "linkId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.UnlinkMaterialRequest"
  },
  "DeleteMaterialRequest": {
    "type": "object",
    "properties": {
      "requestId": {
        "type": "string",
        "format": "uuid"
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "requestId",
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.DeleteMaterialRequest"
  },
  "IdRevisionReceipt": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "id",
      "revision"
    ]
  },
  "MaterialRevisionReceipt": {
    "type": "object",
    "properties": {
      "materialId": {
        "type": "string",
        "format": "uuid"
      },
      "revision": {
        "type": "integer",
        "format": "int32"
      }
    },
    "required": [
      "materialId",
      "revision"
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
        "type": "string"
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
      "plan": {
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
      "classId",
      "classKind"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherClassTopicCreateRequest"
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
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherTopicMaterialRequest"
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
        "format": "uuid"
      }
    },
    "required": [
      "requestId",
      "topicId",
      "taskId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherTopicTaskRequest"
  },
  "TeacherTopicCompletionRequest": {
    "type": "object",
    "properties": {
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "completed": {
        "anyOf": [
          {
            "type": "boolean"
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
      }
    },
    "required": [
      "topicId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherTopicCompletionRequest"
  },
  "TeacherTopicMoveRequest": {
    "type": "object",
    "properties": {
      "topicId": {
        "type": "string",
        "format": "uuid"
      },
      "direction": {
        "type": "string"
      },
      "expectedOrder": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "topicId",
      "direction"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Classes.TeacherTopicMoveRequest"
  },
  "TeacherLessonTopicRequest": {
    "type": "object",
    "properties": {
      "lessonId": {
        "type": "string",
        "format": "uuid"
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
      "topicIds": {
        "anyOf": [
          {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "lessonId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.TeacherLessonTopicRequest"
  },
  "RecordingWriteRequest": {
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
      "sourceUrl": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      "isAvailable": {
        "type": "boolean"
      }
    },
    "required": [
      "requestId",
      "lessonId"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Lessons.RecordingWriteRequest"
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
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "amount": {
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
      }
    },
    "required": [
      "requestId",
      "membershipId",
      "amount"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Billing.TuitionLedgerEndpoints+CreateInvoice"
  },
  "RecordPayment": {
    "type": "object",
    "properties": {
      "requestId": {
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
      }
    },
    "required": [
      "requestId",
      "amount",
      "receivedOn"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Billing.TuitionLedgerEndpoints+RecordPayment"
  },
  "PriceWrite": {
    "type": "object",
    "properties": {
      "expectedRevision": {
        "type": "integer",
        "format": "int32"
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
      }
    },
    "required": [
      "expectedRevision"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Billing.ClassPriceEndpoints+PriceWrite"
  },
  "TeacherSubscriptionWriteRequest": {
    "type": "object",
    "properties": {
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
      },
      "expectedUpdatedAt": {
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
      "packageSize"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Subscriptions.TeacherSubscriptionWriteRequest"
  },
  "UpdateProfileRequest": {
    "type": "object",
    "properties": {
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
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.IdentityAccess.TeacherProfileEndpoints+UpdateRequest"
  },
  "PasswordRequest": {
    "type": "object",
    "properties": {
      "currentPassword": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "newPassword": {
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
    "x-tas-clr-type": "TestingHosting.Platform.IdentityAccess.TeacherProfileEndpoints+PasswordRequest"
  },
  "RemindersRequest": {
    "type": "object",
    "properties": {
      "lessonReminders": {
        "anyOf": [
          {
            "type": "boolean"
          },
          {
            "type": "null"
          }
        ]
      },
      "overdueInvoiceReminders": {
        "anyOf": [
          {
            "type": "boolean"
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [],
    "x-tas-clr-type": "TestingHosting.Platform.IdentityAccess.TeacherWorkspaceSettingsEndpoints+RemindersRequest"
  },
  "PaymentDetailsRequest": {
    "type": "object",
    "properties": {
      "recipient": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "bank": {
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "url": {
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
    "x-tas-clr-type": "TestingHosting.Platform.IdentityAccess.TeacherWorkspaceSettingsEndpoints+PaymentDetailsRequest"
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
        "format": "int32"
      },
      "generatedAt": {
        "type": "string",
        "format": "date-time"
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
      "body": {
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
      "expectedRevision",
      "generatedAt"
    ],
    "x-tas-clr-type": "TestingHosting.Platform.Students.SaveFeedbackRequest"
  },
  "InviteRequest": {
    "type": "object",
    "properties": {
      "email": {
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
    "x-tas-clr-type": "TestingHosting.Platform.IdentityAccess.WorkspaceAccessEndpoints+InviteRequest"
  },
  "WorkspaceInviteReceipt": {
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
      },
      "code": {
        "type": "string"
      }
    },
    "required": [
      "id",
      "email",
      "expiresAt",
      "code"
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
  }
};
function matches(value: unknown, schema: Schema, strict = false): boolean {
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value,target,strict); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value,s,strict));
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.some(v => v === value)) return false;
  switch (schema.type) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value));
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "string": return typeof value === "string" && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "array": return Array.isArray(value) && !!schema.items && value.every(v => matches(v,schema.items!,strict));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string,unknown>, props=schema.properties ?? {};
      return (schema.required ?? []).every(k => Object.hasOwn(row,k) && row[k] !== undefined) &&
        (!strict || Object.keys(row).every(k => Object.hasOwn(props,k))) &&
        Object.entries(props).every(([k,s]) => !Object.hasOwn(row,k) || (row[k] === undefined && !(schema.required ?? []).includes(k)) || matches(row[k],s,strict));
    }
    default: return false;
  }
}
export class TasWriteClient {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url=new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin=url.origin; this.fetcher=options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  private async write<T>(path:string,method:string,body:unknown,request:Schema|null,responses:Readonly<Record<string,Schema|null>>,signal?:AbortSignal):Promise<T> {
    if(request ? !matches(body,request,true) : body!==undefined) throw new TasContractError();
    const token=this.options.getToken(); if(!token) throw new TasApiError(401);
    const headers:Record<string,string>={Authorization:"Bearer "+token,Accept:"application/json"};
    if(request)headers["Content-Type"]="application/json";
    const response=await this.fetcher(new URL(path,this.origin),{method,headers,body:request?JSON.stringify(body):undefined,cache:"no-store",credentials:"omit",redirect:"error",signal});
    if(!response.ok) throw new TasApiError(response.status);
    if(!Object.hasOwn(responses,String(response.status))) throw new TasContractError();
    const schema=responses[String(response.status)];
    let value:unknown=null;
    if(schema){try{value=await response.json();}catch{throw new TasContractError();}if(!matches(value,schema))throw new TasContractError();}
    return {status:response.status,body:value} as T;
  }
  createStudent(body: TeacherCreateStudentRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherCreateStudentResponse } | { status: 201; body: TeacherCreateStudentResponse }> {
    return this.write<{ status: 200; body: TeacherCreateStudentResponse } | { status: 201; body: TeacherCreateStudentResponse }>("/api/v1/teacher/students", "POST", body, {"$ref":"#/components/schemas/TeacherCreateStudentRequest"}, {"200":{"$ref":"#/components/schemas/TeacherCreateStudentResponse"},"201":{"$ref":"#/components/schemas/TeacherCreateStudentResponse"}}, signal);
  }
  editStudent(membershipId: string, body: TeacherEditStudentRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherStudentView }> {
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherStudentView }>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/edit`, "POST", body, {"$ref":"#/components/schemas/TeacherEditStudentRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherStudentView"}}, signal);
  }
  archiveStudent(membershipId: string, signal?: AbortSignal): Promise<{ status: 200; body: TeacherArchiveStudentResponse }> {
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherArchiveStudentResponse }>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/archive`, "POST", undefined, null, {"200":{"$ref":"#/components/schemas/TeacherArchiveStudentResponse"}}, signal);
  }
  createClass(body: TeacherCreateClassRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassView } | { status: 201; body: TeacherClassView }> {
    return this.write<{ status: 200; body: TeacherClassView } | { status: 201; body: TeacherClassView }>("/api/v1/teacher/classes", "POST", body, {"$ref":"#/components/schemas/TeacherCreateClassRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassView"}}, signal);
  }
  updateClass(classId: string, body: TeacherUpdateClassRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassView }> {
    if (!matches(classId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherClassView }>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}`, "PATCH", body, {"$ref":"#/components/schemas/TeacherUpdateClassRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassView"}}, signal);
  }
  archiveClass(classId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassView }> {
    if (!matches(classId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherClassView }>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}/archive`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassView"}}, signal);
  }
  restoreClass(classId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassView }> {
    if (!matches(classId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherClassView }>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}/restore`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassView"}}, signal);
  }
  issueClassInvitation(classId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: ClassInviteIssueResponse }> {
    if (!matches(classId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: ClassInviteIssueResponse }>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}/invitation`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"#/components/schemas/ClassInviteIssueResponse"}}, signal);
  }
  revokeClassInvitation(classId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: ClassInviteStateResponse }> {
    if (!matches(classId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: ClassInviteStateResponse }>(`/api/v1/teacher/classes/${encodeURIComponent(classId)}/invitation/revoke`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"#/components/schemas/ClassInviteStateResponse"}}, signal);
  }
  createGroup(body: TeacherCreateGroupRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherGroupClassView } | { status: 201; body: TeacherGroupClassView }> {
    return this.write<{ status: 200; body: TeacherGroupClassView } | { status: 201; body: TeacherGroupClassView }>("/api/v1/teacher/groups", "POST", body, {"$ref":"#/components/schemas/TeacherCreateGroupRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  updateGroup(groupId: string, body: TeacherUpdateGroupRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherGroupClassView }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherGroupClassView }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}`, "PATCH", body, {"$ref":"#/components/schemas/TeacherUpdateGroupRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  archiveGroup(groupId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherGroupClassView }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherGroupClassView }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/archive`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  restoreGroup(groupId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherGroupClassView }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherGroupClassView }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/restore`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  issueGroupInvitation(groupId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: GroupInviteIssueResponse }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: GroupInviteIssueResponse }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/invitation`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"#/components/schemas/GroupInviteIssueResponse"}}, signal);
  }
  revokeGroupInvitation(groupId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: GroupInviteRevokeResponse }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: GroupInviteRevokeResponse }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/invitation/revoke`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"#/components/schemas/GroupInviteRevokeResponse"}}, signal);
  }
  approveGroupMember(groupId: string, membershipId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherGroupClassView }> {
    if (!matches(groupId, {"type":"string","format":"uuid"})) throw new TasContractError();
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherGroupClassView }>(`/api/v1/teacher/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(membershipId)}/approve`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherGroupClassView"}}, signal);
  }
  createScheduleRule(body: TeacherScheduleRuleCreateRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherScheduleRuleView } | { status: 201; body: TeacherScheduleRuleView }> {
    return this.write<{ status: 200; body: TeacherScheduleRuleView } | { status: 201; body: TeacherScheduleRuleView }>("/api/v1/teacher/schedule-rules", "POST", body, {"$ref":"#/components/schemas/TeacherScheduleRuleCreateRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherScheduleRuleView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherScheduleRuleView"}}, signal);
  }
  updateScheduleRule(ruleId: string, body: TeacherScheduleRuleUpdateRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherScheduleRuleView }> {
    if (!matches(ruleId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherScheduleRuleView }>(`/api/v1/teacher/schedule-rules/${encodeURIComponent(ruleId)}`, "PATCH", body, {"$ref":"#/components/schemas/TeacherScheduleRuleUpdateRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherScheduleRuleView"}}, signal);
  }
  disableScheduleRule(ruleId: string, body: TeacherClassRevisionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherScheduleRuleView }> {
    if (!matches(ruleId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherScheduleRuleView }>(`/api/v1/teacher/schedule-rules/${encodeURIComponent(ruleId)}/disable`, "POST", body, {"$ref":"#/components/schemas/TeacherClassRevisionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherScheduleRuleView"}}, signal);
  }
  previewPeriod(body: TeacherPeriodPreviewRequest, signal?: AbortSignal): Promise<{ status: 200; body: Array<TeacherPeriodCandidate> }> {
    return this.write<{ status: 200; body: Array<TeacherPeriodCandidate> }>("/api/v1/teacher/schedule-rules/period-preview", "POST", body, {"$ref":"#/components/schemas/TeacherPeriodPreviewRequest"}, {"200":{"type":"array","items":{"$ref":"#/components/schemas/TeacherPeriodCandidate"}}}, signal);
  }
  planPeriod(body: TeacherPeriodPlanRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherPeriodPlanResponse }> {
    return this.write<{ status: 200; body: TeacherPeriodPlanResponse }>("/api/v1/teacher/schedule-rules/period-plan", "POST", body, {"$ref":"#/components/schemas/TeacherPeriodPlanRequest"}, {"200":{"$ref":"#/components/schemas/TeacherPeriodPlanResponse"}}, signal);
  }
  createLesson(body: TeacherLessonWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonWriteResponse } | { status: 201; body: TeacherLessonWriteResponse }> {
    return this.write<{ status: 200; body: TeacherLessonWriteResponse } | { status: 201; body: TeacherLessonWriteResponse }>("/api/v1/teacher/lessons", "POST", body, {"$ref":"#/components/schemas/TeacherLessonWriteRequest"}, {"200":{"$ref":"#/components/schemas/TeacherLessonWriteResponse"},"201":{"$ref":"#/components/schemas/TeacherLessonWriteResponse"}}, signal);
  }
  correctLesson(lessonId: string, body: TeacherLessonCorrectionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonView }> {
    if (!matches(lessonId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherLessonView }>(`/api/v1/teacher/lessons/${encodeURIComponent(lessonId)}/correct`, "POST", body, {"$ref":"#/components/schemas/TeacherLessonCorrectionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherLessonView"}}, signal);
  }
  updateLessonParticipantFeedback(lessonId: string, membershipId: string, body: TeacherLessonFeedbackRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonView }> {
    if (!matches(lessonId, {"type":"string","format":"uuid"})) throw new TasContractError();
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherLessonView }>(`/api/v1/teacher/lessons/${encodeURIComponent(lessonId)}/participants/${encodeURIComponent(membershipId)}/result`, "POST", body, {"$ref":"#/components/schemas/TeacherLessonFeedbackRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherLessonView"}}, signal);
  }
  createLessonWithHomework(body: TeacherLessonHomeworkRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonHomeworkResponse } | { status: 201; body: TeacherLessonHomeworkResponse }> {
    return this.write<{ status: 200; body: TeacherLessonHomeworkResponse } | { status: 201; body: TeacherLessonHomeworkResponse }>("/api/v1/teacher/lessons-with-homework", "POST", body, {"$ref":"#/components/schemas/TeacherLessonHomeworkRequest"}, {"200":{"$ref":"#/components/schemas/TeacherLessonHomeworkResponse"},"201":{"$ref":"#/components/schemas/TeacherLessonHomeworkResponse"}}, signal);
  }
  createNativeTask(body: CreateNativeTaskRequest, signal?: AbortSignal): Promise<{ status: 200; body: NativeTaskView } | { status: 201; body: NativeTaskView }> {
    return this.write<{ status: 200; body: NativeTaskView } | { status: 201; body: NativeTaskView }>("/api/v1/teacher/homework/native/tasks", "POST", body, {"$ref":"#/components/schemas/CreateNativeTaskRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/NativeTaskView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/NativeTaskView"}}, signal);
  }
  assignNativeTask(body: AssignNativeTaskRequest, signal?: AbortSignal): Promise<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }> {
    return this.write<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }>("/api/v1/teacher/homework/native/assignments", "POST", body, {"$ref":"#/components/schemas/AssignNativeTaskRequest"}, {"200":{"type":"array","items":{"type":"string","format":"uuid"}},"201":{"type":"array","items":{"type":"string","format":"uuid"}}}, signal);
  }
  assignNativeTaskInContext(body: AssignNativeTaskRequest, signal?: AbortSignal): Promise<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }> {
    return this.write<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }>("/api/v1/teacher/homework/native/context-assignments", "POST", body, {"$ref":"#/components/schemas/AssignNativeTaskRequest"}, {"200":{"type":"array","items":{"type":"string","format":"uuid"}},"201":{"type":"array","items":{"type":"string","format":"uuid"}}}, signal);
  }
  assignNativeTaskToGroup(body: AssignNativeTaskRequest, signal?: AbortSignal): Promise<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }> {
    return this.write<{ status: 200; body: Array<string> } | { status: 201; body: Array<string> }>("/api/v1/teacher/homework/native/group-assignments", "POST", body, {"$ref":"#/components/schemas/AssignNativeTaskRequest"}, {"200":{"type":"array","items":{"type":"string","format":"uuid"}},"201":{"type":"array","items":{"type":"string","format":"uuid"}}}, signal);
  }
  gradeNativeAnswer(body: GradeNativeAnswerRequest, signal?: AbortSignal): Promise<{ status: 200; body: NativeGradeReceipt } | { status: 201; body: NativeGradeReceipt }> {
    return this.write<{ status: 200; body: NativeGradeReceipt } | { status: 201; body: NativeGradeReceipt }>("/api/v1/teacher/homework/native/grades", "POST", body, {"$ref":"#/components/schemas/GradeNativeAnswerRequest"}, {"200":{"$ref":"#/components/schemas/NativeGradeReceipt"},"201":{"$ref":"#/components/schemas/NativeGradeReceipt"}}, signal);
  }
  createHomeworkCatalogItem(body: TeacherCreateHomeworkCatalogRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherHomeworkCatalogView } | { status: 201; body: TeacherHomeworkCatalogView }> {
    return this.write<{ status: 200; body: TeacherHomeworkCatalogView } | { status: 201; body: TeacherHomeworkCatalogView }>("/api/v1/teacher/homework/catalog", "POST", body, {"$ref":"#/components/schemas/TeacherCreateHomeworkCatalogRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherHomeworkCatalogView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherHomeworkCatalogView"}}, signal);
  }
  assignImportedHomework(body: TeacherAssignHomeworkRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherAssignHomeworkResponse } | { status: 201; body: TeacherAssignHomeworkResponse }> {
    return this.write<{ status: 200; body: TeacherAssignHomeworkResponse } | { status: 201; body: TeacherAssignHomeworkResponse }>("/api/v1/teacher/homework/assignments", "POST", body, {"$ref":"#/components/schemas/TeacherAssignHomeworkRequest"}, {"200":{"$ref":"#/components/schemas/TeacherAssignHomeworkResponse"},"201":{"$ref":"#/components/schemas/TeacherAssignHomeworkResponse"}}, signal);
  }
  attachClassMaterial(body: TeacherClassMaterialWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassMaterialView } | { status: 201; body: TeacherClassMaterialView }> {
    return this.write<{ status: 200; body: TeacherClassMaterialView } | { status: 201; body: TeacherClassMaterialView }>("/api/v1/teacher/class-materials", "POST", body, {"$ref":"#/components/schemas/TeacherClassMaterialWriteRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassMaterialView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassMaterialView"}}, signal);
  }
  attachLessonMaterial(body: TeacherLessonMaterialWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonMaterialView } | { status: 201; body: TeacherLessonMaterialView }> {
    return this.write<{ status: 200; body: TeacherLessonMaterialView } | { status: 201; body: TeacherLessonMaterialView }>("/api/v1/teacher/lesson-materials", "POST", body, {"$ref":"#/components/schemas/TeacherLessonMaterialWriteRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherLessonMaterialView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherLessonMaterialView"}}, signal);
  }
  createLibraryFolder(body: CreateLibraryFolderRequest, signal?: AbortSignal): Promise<{ status: 200; body: IdRevisionReceipt }> {
    return this.write<{ status: 200; body: IdRevisionReceipt }>("/api/v1/teacher/library-folders", "POST", body, {"$ref":"#/components/schemas/CreateLibraryFolderRequest"}, {"200":{"$ref":"#/components/schemas/IdRevisionReceipt"}}, signal);
  }
  renameLibraryFolder(id: string, body: RenameLibraryFolderRequest, signal?: AbortSignal): Promise<{ status: 200; body: IdRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: IdRevisionReceipt }>(`/api/v1/teacher/library-folders/${encodeURIComponent(id)}/rename`, "POST", body, {"$ref":"#/components/schemas/RenameLibraryFolderRequest"}, {"200":{"$ref":"#/components/schemas/IdRevisionReceipt"}}, signal);
  }
  moveMaterial(id: string, body: MoveMaterialRequest, signal?: AbortSignal): Promise<{ status: 200; body: MaterialRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: MaterialRevisionReceipt }>(`/api/v1/teacher/materials/${encodeURIComponent(id)}/move`, "POST", body, {"$ref":"#/components/schemas/MoveMaterialRequest"}, {"200":{"$ref":"#/components/schemas/MaterialRevisionReceipt"}}, signal);
  }
  renameMaterial(id: string, body: RenameMaterialRequest, signal?: AbortSignal): Promise<{ status: 200; body: MaterialRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: MaterialRevisionReceipt }>(`/api/v1/teacher/materials/${encodeURIComponent(id)}/rename`, "POST", body, {"$ref":"#/components/schemas/RenameMaterialRequest"}, {"200":{"$ref":"#/components/schemas/MaterialRevisionReceipt"}}, signal);
  }
  unlinkMaterial(id: string, body: UnlinkMaterialRequest, signal?: AbortSignal): Promise<{ status: 200; body: MaterialRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: MaterialRevisionReceipt }>(`/api/v1/teacher/materials/${encodeURIComponent(id)}/unlink`, "POST", body, {"$ref":"#/components/schemas/UnlinkMaterialRequest"}, {"200":{"$ref":"#/components/schemas/MaterialRevisionReceipt"}}, signal);
  }
  deleteMaterial(id: string, body: DeleteMaterialRequest, signal?: AbortSignal): Promise<{ status: 200; body: MaterialRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: MaterialRevisionReceipt }>(`/api/v1/teacher/materials/${encodeURIComponent(id)}/delete`, "POST", body, {"$ref":"#/components/schemas/DeleteMaterialRequest"}, {"200":{"$ref":"#/components/schemas/MaterialRevisionReceipt"}}, signal);
  }
  createClassTopic(body: TeacherClassTopicCreateRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassTopicView } | { status: 201; body: TeacherClassTopicView }> {
    return this.write<{ status: 200; body: TeacherClassTopicView } | { status: 201; body: TeacherClassTopicView }>("/api/v1/teacher/class-topics", "POST", body, {"$ref":"#/components/schemas/TeacherClassTopicCreateRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassTopicView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassTopicView"}}, signal);
  }
  attachTopicMaterial(body: TeacherTopicMaterialRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherTopicMaterialView } | { status: 201; body: TeacherTopicMaterialView }> {
    return this.write<{ status: 200; body: TeacherTopicMaterialView } | { status: 201; body: TeacherTopicMaterialView }>("/api/v1/teacher/topic-materials", "POST", body, {"$ref":"#/components/schemas/TeacherTopicMaterialRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherTopicMaterialView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherTopicMaterialView"}}, signal);
  }
  attachTopicTask(body: TeacherTopicTaskRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherTopicTaskView } | { status: 201; body: TeacherTopicTaskView }> {
    return this.write<{ status: 200; body: TeacherTopicTaskView } | { status: 201; body: TeacherTopicTaskView }>("/api/v1/teacher/topic-tasks", "POST", body, {"$ref":"#/components/schemas/TeacherTopicTaskRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherTopicTaskView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherTopicTaskView"}}, signal);
  }
  completeClassTopic(body: TeacherTopicCompletionRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassTopicView }> {
    return this.write<{ status: 200; body: TeacherClassTopicView }>("/api/v1/teacher/class-topics/completion", "POST", body, {"$ref":"#/components/schemas/TeacherTopicCompletionRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassTopicView"}}, signal);
  }
  moveClassTopic(body: TeacherTopicMoveRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherClassTopicView }> {
    return this.write<{ status: 200; body: TeacherClassTopicView }>("/api/v1/teacher/class-topics/move", "POST", body, {"$ref":"#/components/schemas/TeacherTopicMoveRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherClassTopicView"}}, signal);
  }
  setLessonTopics(body: TeacherLessonTopicRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherLessonTopicSet }> {
    return this.write<{ status: 200; body: TeacherLessonTopicSet }>("/api/v1/teacher/lesson-topics", "POST", body, {"$ref":"#/components/schemas/TeacherLessonTopicRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherLessonTopicSet"}}, signal);
  }
  createRecording(body: RecordingWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: IdRevisionReceipt }> {
    return this.write<{ status: 200; body: IdRevisionReceipt }>("/api/v1/teacher/recordings", "POST", body, {"$ref":"#/components/schemas/RecordingWriteRequest"}, {"200":{"$ref":"#/components/schemas/IdRevisionReceipt"}}, signal);
  }
  editRecording(id: string, body: RecordingWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: IdRevisionReceipt }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: IdRevisionReceipt }>(`/api/v1/teacher/recordings/${encodeURIComponent(id)}/edit`, "POST", body, {"$ref":"#/components/schemas/RecordingWriteRequest"}, {"200":{"$ref":"#/components/schemas/IdRevisionReceipt"}}, signal);
  }
  createTuitionInvoice(body: CreateInvoice, signal?: AbortSignal): Promise<{ status: 200; body: Invoice } | { status: 201; body: Invoice }> {
    return this.write<{ status: 200; body: Invoice } | { status: 201; body: Invoice }>("/api/v1/teacher/tuition-invoices", "POST", body, {"$ref":"#/components/schemas/CreateInvoice"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/Invoice"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/Invoice"}}, signal);
  }
  recordTuitionPayment(id: string, body: RecordPayment, signal?: AbortSignal): Promise<{ status: 200; body: Payment } | { status: 201; body: Payment }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: Payment } | { status: 201; body: Payment }>(`/api/v1/teacher/tuition-invoices/${encodeURIComponent(id)}/payments`, "POST", body, {"$ref":"#/components/schemas/RecordPayment"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/Payment"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/Payment"}}, signal);
  }
  cancelTuitionInvoice(id: string, signal?: AbortSignal): Promise<{ status: 200; body: Invoice }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: Invoice }>(`/api/v1/teacher/tuition-invoices/${encodeURIComponent(id)}/cancel`, "POST", undefined, null, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/Invoice"}}, signal);
  }
  updateClassPrice(kind: "individual" | "group", id: string, body: PriceWrite, signal?: AbortSignal): Promise<{ status: 200; body: PriceRow }> {
    if (!matches(kind, {"type":"string","enum":["individual","group"]})) throw new TasContractError();
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: PriceRow }>(`/api/v1/teacher/finance/class-prices/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, "PATCH", body, {"$ref":"#/components/schemas/PriceWrite"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/PriceRow"}}, signal);
  }
  writeSubscription(membershipId: string, body: TeacherSubscriptionWriteRequest, signal?: AbortSignal): Promise<{ status: 200; body: TeacherSubscriptionView } | { status: 201; body: TeacherSubscriptionView }> {
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: TeacherSubscriptionView } | { status: 201; body: TeacherSubscriptionView }>(`/api/v1/teacher/subscriptions/${encodeURIComponent(membershipId)}`, "POST", body, {"$ref":"#/components/schemas/TeacherSubscriptionWriteRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherSubscriptionView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/TeacherSubscriptionView"}}, signal);
  }
  updateProfile(body: UpdateProfileRequest, signal?: AbortSignal): Promise<{ status: 200; body: ProfileRow }> {
    return this.write<{ status: 200; body: ProfileRow }>("/api/v1/teacher/profile", "PATCH", body, {"$ref":"#/components/schemas/UpdateProfileRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/ProfileRow"}}, signal);
  }
  saveReminders(body: RemindersRequest, signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    return this.write<{ status: 204; body: null }>("/api/v1/teacher/profile/settings/reminders", "PATCH", body, {"$ref":"#/components/schemas/RemindersRequest"}, {"204":null}, signal);
  }
  savePaymentDetails(body: PaymentDetailsRequest, signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    return this.write<{ status: 204; body: null }>("/api/v1/teacher/profile/settings/payment-details", "PATCH", body, {"$ref":"#/components/schemas/PaymentDetailsRequest"}, {"204":null}, signal);
  }
  clearPaymentDetails(signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    return this.write<{ status: 204; body: null }>("/api/v1/teacher/profile/settings/payment-details/clear", "POST", undefined, null, {"204":null}, signal);
  }
  changeTeacherPassword(body: PasswordRequest, signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    return this.write<{ status: 204; body: null }>("/api/v1/teacher/profile/password", "POST", body, {"$ref":"#/components/schemas/PasswordRequest"}, {"204":null}, signal);
  }
  savePupilFeedback(membershipId: string, body: SaveFeedbackRequest, signal?: AbortSignal): Promise<{ status: 200; body: FeedbackDraftView } | { status: 201; body: FeedbackDraftView }> {
    if (!matches(membershipId, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 200; body: FeedbackDraftView } | { status: 201; body: FeedbackDraftView }>(`/api/v1/teacher/students/${encodeURIComponent(membershipId)}/feedback`, "POST", body, {"$ref":"#/components/schemas/SaveFeedbackRequest"}, {"200":{"$ref":"teacher-read.openapi.json#/components/schemas/FeedbackDraftView"},"201":{"$ref":"teacher-read.openapi.json#/components/schemas/FeedbackDraftView"}}, signal);
  }
  inviteWorkspaceTeacher(body: InviteRequest, signal?: AbortSignal): Promise<{ status: 201; body: WorkspaceInviteReceipt }> {
    return this.write<{ status: 201; body: WorkspaceInviteReceipt }>("/api/v1/teacher/workspace-access/invitations", "POST", body, {"$ref":"#/components/schemas/InviteRequest"}, {"201":{"$ref":"#/components/schemas/WorkspaceInviteReceipt"}}, signal);
  }
  revokeWorkspaceInvitation(id: string, signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 204; body: null }>(`/api/v1/teacher/workspace-access/invitations/${encodeURIComponent(id)}/revoke`, "POST", undefined, null, {"204":null}, signal);
  }
  revokeWorkspaceMember(id: string, signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    if (!matches(id, {"type":"string","format":"uuid"})) throw new TasContractError();
    return this.write<{ status: 204; body: null }>(`/api/v1/teacher/workspace-access/members/${encodeURIComponent(id)}/revoke`, "POST", undefined, null, {"204":null}, signal);
  }
  logoutTeacher(signal?: AbortSignal): Promise<{ status: 204; body: null }> {
    return this.write<{ status: 204; body: null }>("/api/v1/teacher-sessions/logout", "POST", undefined, null, {"204":null}, signal);
  }
}
