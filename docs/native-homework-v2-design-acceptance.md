# Native homework v2 — targeted design acceptance

Scope: teacher homework queue, two-step native task selection & assignment, student assignment list/player/results, teacher journal/review. Only synthetic cases in a disposable browser and database; no production writes. Baseline: TAS approved 2026-12-24 appearance, preserved 12 themes, existing sidebar, typography and components. The v2 approved HTML is the layout reference, not a standalone runtime or a source for hard-coded sample data.

## How to run

Import `auditHomeworkScreen(page,{label,artifactDir,root})` from `platform/frontend/native-homework-design-audit.mjs` into the native homework integration browser scenario after each real route becomes visible. `root` is a single screen selector or Locator; label names the stage; artifactDir is a runner artifact path. Repeat for queue, quick/advanced bank, settings, student player, results, journal and review. Screenshots at 320, 375, 390, 768 and 1440 px, JSON findings and 44px target advisories. Uses real Chromium (not a physical phone/Safari). Do not run against production or personal data.

On the queue and student list, run `auditHomeworkThemes(page,{label,artifactDir,root})`. For modal screens pass paired `open/close` callbacks; each theme is exercised through the existing Appearance dialog, the original restored. If the screen has unsaved changes, do not switch themes through destructive navigation; check preservation separately. Screenshots and machine-readable contrast pairs (normal text ≥4.5:1; focus/non-text ≥3:1) are retained. The test only asserts the palette roles and observed layout, not every composited pixel. Glass/marble imagery and readability on their actual surfaces require reviewing images. No uninspected screenshot is evidence of visual parity.

## Acceptance matrix (30 design rules)

| Rules | Surface | Required evidence |
|---|---|---|
| 1,3,5,8,11,20,22,23,29,30 | All screens | Calm task content, theme-backed surfaces, strong contrast and focus; no gradient/noise/decoration behind math. Glass belongs to chrome, not to problem statements. Actual 12 themes screenshot + token checks, manual rendered review. |
| 2,7,10,19,24 | Forms/player/journal | Existing icon set, named controls, legible Cyrillic/numerals and formulas, consistent radii and 44px frequent controls. Compact but readable metadata. |
| 4,6,13,16,25 | Queue & journal | One primary action, readable stage/status text independent of color, stable group/list hierarchy, no arbitrary cards or animation. |
| 9,15,21 | Constructor and submission | Short literal labels, empty/error/loading state with clear next action, disabled/busy idempotent submission with real receipt. |
| 12,18 | All | Actual synthetic seeded work, no fake production students or analytics. Verify saved assignment, submitted answers and rubric/version. |
| 14,17,26 | N/A | No terminal, pricing or offer on these routes; do not introduce them. |
| 27 | Student draft/review | Explain draft/attachments, do not disclose rubric or other students' answers; respect existing data policy. |
| 28 | Interactions | Keyboard, touch, accessible labels, visible focus, focus return, no hover-only actions. |

## Acceptance matrix (19 UI/UX principles)

| No. | Application / test |
|---|---|
| 1 Exaggeration | Restrained, textual confirmation for real save/submit. |
| 2 Origin awareness | Popover anchor; drawer/dialog Escape returns focus to trigger. |
| 3 Staggering | N/A daily work: no delayed cascades. |
| 4 Squash/stretch | Optional short press scale; stable hitbox. |
| 5 Rubber banding | N/A unless actual drag; no faux overscroll. |
| 6 Door threshold | Explicit back to bank/settings and list; progress preserves draft. |
| 7 Anticipation | Instant pressed/busy indicators; no anticipatory delay. |
| 8 Fitts | 44×44 preferred frequent targets; hard min 24px, manual exceptions only. |
| 9 Slow in/out | Real overlay easing; no layout transitions. |
| 10 Hick | Quick selection first, advanced option, grouped policies; no obligatory extraneous step. |
| 11 Follow through | N/A unless moving a real object; no blocking decorative effects. |
| 12 Arcs | N/A routine navigation. |
| 13 Von Restorff | Distinct assign/submit/approve primary actions plus textual status. |
| 14 Timing | Repeat workflow immediate; transitions under approved TAS thresholds. |
| 15 Interruptibility | Rapid A→B→A, Escape and repeated opens converge to intended state. |
| 16 Secondary action | Receipt marker complements result, never blocks it. |
| 17 Solid drawing | No width overflow at five sizes; math/figures proportional; explicit local table scroll allowed. |
| 18 Frequency | Keyboard, filtering, next/previous: no animation wait. |
| 19 Peak/end | Real result receipt, next action, retry error handling and correct return. |

## Manual review / additional scenario gates

- Actual v2 two-stage teacher flow: bank quick vs advanced, linked OGE 1–5 unit not split, change quantity or filters without discarding pins; no stale results.
- Deadline presets, custom time, timer, late submission, attempt policy and solution visibility; preserve state on back and browser refresh. Setting not supported by server must not pretend to work.
- Player reading: large prompt, proper math and original figures, number/choice/match/table controls, previous/next, optional handwritten/attachment work; no answer key before submitting.
- Student submits partial answers. Same deadline status and durable receipt after reload. Result shows first-part points; second-part only approved by teacher.
- Journal wide table contained in local scrollport on a phone, named actions and meaningful status; manual score and feedback only where authorized.
- Screenshot actual 12 appearance themes (including materials and relevant typography settings where changed), verify no hard-coded light backgrounds on dark themes. Preserve appearance across route and modal; no animations interfere with work. No claim of live visual parity without viewed screenshots.
- Use Impeccable workflow and Emil rules; evidence of upstream invocation if available. If absent, report not run, not PASS.

No independent production or integration branch merges are performed by this audit.
