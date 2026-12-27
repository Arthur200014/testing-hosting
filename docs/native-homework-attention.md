# Native homework: complementary Today status

Mounted only within the existing student Today summary/latest result cards. The teacher dashboard already has a scoped review queue, deadline/late status, direct assignment actions, and a complete homework journal; adding a second inbox would overload it. No reminder API, external notification service, unread storage or polling introduced.

The existing authenticated assignment list is projected by `projectNativeHomeworkAttention`. The current priority label shows its actual deadline/recent status; at most one other recently assigned work links to its existing card; at most one submitted work with a hidden/unavailable result links from the existing result section. The student's reveal policy may hide a completed grade, so the wording says the result is unavailable, rather than alleging the teacher has not checked it. Zero scores remain visible. Confirmed local submission receipts awaiting a fresh GET are excluded from the projection. Refresh uses the existing read path only, retaining the existing stale-data warning.

Recent assignment means the actual server assignment timestamp was less than 24 hours ago, not an unread marker. Deadline status uses the shared native homework deadline rule and does not infer a late-submit policy. Graded status uses visible server fields. The selector receives at most the already loaded 100 student assignments; the UI has no extra list or card.

## Verification

- `node --test platform/frontend/src/cabinet/shared/homework/homework-attention.test.mjs`: pure projector, hidden/zero grade, deadline boundary, deduplication, recent age and full bounded list.
- `node platform/frontend/src/cabinet/student/homework-attention-browser.mjs` with frontend dependencies and Playwright installed: exact StudentWorksRoute, synthetic authenticated read-only adapter, one summary and result card, direct keyboard/pointer focus, priority/recent/hidden result/zero grade, refresh changes statuses, no POST, no horizontal overflow at 320/375/390/768/1440. Use installed Chromium via CHROMIUM_PATH if necessary.
- Rebuild exact role assets and run typecheck and schema5 admission after merge. Existing native homework E2E and theme audit remain the authority for actual backend and visual rendering.

The optional standalone attention panel in draft #634 is deliberately not mounted: these complementary labels/actions reuse the actual dashboard instead.
