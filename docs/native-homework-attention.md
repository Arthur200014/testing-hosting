# Native homework: in-cabinet attention, no separate delivery service

The current teacher home already provides a review queue and deadline/late status; the current student Today view already provides task priority, overdue count, and latest visible grade. Do not invent another event table, claim push/email delivery, or duplicate the whole existing dashboard. The new isolated helper and optional continuation panel are not mounted yet: they are a proposed additive integration after the current native homework acceptance freeze.

## Authoritative projection

Use the existing authorized native assignment read lists and their real timestamps:

- Pending with deadline passed → **Просрочено** (does not claim whether late submission is permitted; policy lives in the work detail).
- Pending deadline within 24 hours → due soon; if assigned within 24 hours, also show that fact.
- Otherwise pending assigned in the last 24 hours → recent assignment (not an unread marker).
- Submitted, no visible score/grade time: teacher → **На проверку**, student → **Сдано · итог пока недоступен**. The student's reveal policy may hide a completed grade; never infer that teacher has not reviewed it.
- Visible score (including 0) or grade time from the previous 7 days → result available.

One status per assignment. Sort by role and actionable urgency. Count only loaded rows, never claim complete inventory (current student list capped at 100, teacher list at 300). Duplicate or malformed IDs/timestamps do not create synthetic events. Nothing is written and no new permissions/endpoint requested. New unseen work appears on the cabinet's existing refresh, not a notification push.

## Minimal integration proposal, after core acceptance

1. **Student** `student/works.tsx`: compute `projectNativeHomeworkAttention('student',items.filter(row=>!acceptedIds.has(row.id)),Date.now())` from the existing authorized assignment list on successful read. `assignedAt` already exists in the server NativeAssignmentView, make it an optional field on StudentAssignment type. Exclude local authoritative accepted-but-stale receipts to avoid showing an already submitted task as late. Mount the compact panel only on the list (not workspace/draft), call `openWork(item.id,item.history)`, pass existing `dateLabel`, busy and stale read status. Prefer substituting a small section of priority/latest-result presentation to avoid duplicate controls; don't remove existing metrics or history. Keep students' hidden results masked.
2. **Teacher** `teacher/home-data.ts` and `home-route.tsx`: derive on already authorized raw native assignments, not fallback rows without openability. Supply pupil name only from the scoped roster map. Use the existing assignmentAction callback for the corresponding HomeAssignment. Rather than duplicate current "На проверку" and deadline sections, enrich their attention contents from the new selector, or use compact panel only where useful. Preserve direct assignment destinations and current teacher role restrictions.
3. No changes to the existing reminder API: `TeacherReminderEndpoints` supports scheduled lesson and overdue invoice reminders only. A durable unread/dismiss history for homework would require a separately agreed recipient-only backend contract and testing. This patch is a read-model surface, not a delivery inbox.
4. Actual UI acceptance: test a newly assigned task, nearest deadline -> overdue transition, submitted but result hidden, teacher pending review, grade 0 and result reveal, repeat/reopen, stale/error state, keyboard focus and five narrow/wide sizes. Existing authorized refresh path only; no automatic polling or external notification requests. Verify imports do not exceed approved role asset caps.

The direct pure selector tests were also exercised locally using Node 24 native TypeScript stripping and the same deadline module, all 4 passed; the exact repository esbuild test invocation remains a CI check.

Run the pure selector test with `node --test platform/frontend/src/cabinet/shared/homework/homework-attention.test.mjs` after frontend dependencies installation. No fixture or live data required. Rendered contrast/motion/UX still needs browser verification when the panel is actually integrated.
