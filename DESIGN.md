# Relay | project scope and design spec

## The test

An operator can add a fourth annotation project by dropping a JSON definition in `projects/` and restarting. No route, database migration, page, or project-specific conditional changes. A new interaction primitive, such as a polygon, does require a new editor and validator. This distinction is deliberate.

## Scope

Build one local application with three isolated queues and six items each:

| Project | Input | Worker output | Review focus |
| --- | --- | --- | --- |
| SAT page layout | Original SAT Practice Test 5 booklet, one target question per full PDF page view | Question, Answer and, when present, Chart / graph boxes | Complete regions for the named question, no adjacent items |
| Voice notes | Short conversations | Ordered speaker turns with start, end and transcript | Timing, speaker identity, transcription |
| Response quality | Prompt and model answer | Rubric rating, verdict and rationale | Factual accuracy, rubric fit, evidence |

All three use the same mock identity picker, project membership, item loading, assignment, validation, submission, review, history, and metrics. The project switcher is also the optional portal: it lists accessible projects and the current user's role in each. Start directly in Maya's SAT rework task. No marketing page or separate login gate.

### Raw booklet boundary

The image queue references the original, unmodified practice test, not a TestFit record, question-bank export, answer key, screenshot, cropped problem or typeset reconstruction. The setup step checks the booklet's digest before use. An image definition can opt into a single local PDF; in this mode the loader and admin import accept only a page of that document. Ordinary image definitions keep their own inputs and labeling rules. Audio and text fixtures are independent of this workflow.

One task identifies one numbered multiple-choice question, even when several questions share a page. Preserve both columns, neighbors and margins. Open at the labeled area or fit the page width if blank, with a full-page view one click away. Save rectangles relative to the entire page, not the viewport or a crop.

Use **Question** for the passage, equations and stem. If a figure interrupts the stem, draw separate Question boxes above and below it. Use one **Answer** around all printed alternatives and a separate **Chart / graph** for each supporting graph, diagram or table including axes, titles and units. Exclude the number bar, headers, footer and unrelated figures. A figure embedded in the choices belongs to the Answer. Do not invent a correct answer or an answer region for free-response questions; those questions are outside this demo. The validator enforces class counts and bounds. The reviewer checks placement and whether a figure is needed.

### Roles and lifecycle

**Admin** imports one or more titled items (text or media references), creating unassigned tasks, assigns work to a member, and sees progress and pass rate. **Worker** sees only their assignments, completes fields, and submits. **Reviewer** sees submitted tasks, inspects the same read-only renderer beside configured criteria, then passes or returns the task with a comment. Require a nonblank comment for either decision. A return preserves the worker, previous annotation, and feedback. Passing is terminal. History keeps every attempt and decision. Progress = passed / all tasks; pass rate = passes / all review decisions, including repeats. No decisions displays a dash.

`unassigned -> assigned -> submitted -> passed` or `submitted -> rework -> submitted`. Enforce role, membership, ownership, transitions and field constraints on the server, not only in buttons. Seed once, persist restarts, never regenerate completed tasks when opening a project.

**Cut:** visual schema builder, real authentication, object storage, model suggestions, concurrent assignment leases, production deployment, and optional demo recording. Spend the time on the definition-to-runtime path and a complete return loop. Include setup, a fourth-project recipe, a one-page architecture summary, and a short walkthrough. Do not publish or submit on the user's behalf.

## Interaction and visual design

- A desktop workbench, not a dashboard of feature cards. White 64px top bar: custom vermilion Relay mark and wordmark, project switcher with modality and role, then project brief and mock identity picker. Consistent project and identity controls across roles.
- Worker and reviewer: 244px white queue rail on the left, one active item in the flexible workspace, action bar anchored below. Queue rows carry a thumbnail or modality glyph, title, ID and text status. Highlight selection in pale blue. Keep task switching cheap; warn before discarding edits. Show reviewer feedback above the editable surface. Distinguish empty, pending, read-only, saving, error and completed states.
- Image: spacious light gray stage with fitted artwork, compact select/draw and zoom toolbar, accessible labeled boxes with corner handles, a roughly 260px white inspector for class choice and object list. Use a distinct color per class, synchronized selection, delete and keyboard support. Never store pixel coordinates. Read-only review retains zoom and inspection.
- Audio: native local playback with time display and seek, timestamp capture, editable transcript rows and speaker choices. Keep playback usable in review. Text: readable source pane and a compact form with anchored ratings, choices, and rationale. Generic fields work in any project.
- Admin: quiet summary strip, filterable task table, per-row assignment, visible import action. Reviewer: decision and comment stay next to the work; a failed request never clears input. Project brief shows instructions, criteria and the running definition.
- Visual system: near-black ink `#181d27`, muted slate `#606b7e`, hairlines `#dfe3ea`, white panels, workspace `#f5f6f8`, cobalt `#2855dc` primary, pale blue `#eef3ff` selection, restrained amber for rework, green for passed. System sans, 14px body, 12px metadata, 20px semibold titles, 4px spacing grid, 7px control radius, 36px buttons, subtle shadows only on floating UI. Use Lucide icons with accessible names, visible focus, and text as well as color for state. No placeholder charts, gradients or decorative badges.
- Below 1050px collapse the queue into a task picker. Below 760px stack editor and inspector, wrap controls, keep the page scrollable and avoid horizontal overflow. Respect keyboard focus, label form elements, and make dialogs dismissible.

## Implementation contract

React + TypeScript and Vite build to static files. One Node process serves the app and JSON API using built-in SQLite. `shared/types.ts` is the wire contract; import it with `import type`. Project files are discovered at startup; fields define the output keys and constraints. The worker and reviewer share a field renderer. No UI logic branches on project ID. IDs are strings. Field values are keyed by field ID; coordinates are fractions of the source image or page and timestamps are seconds.

Sources are literal text, local `/...` paths or direct HTTPS media URLs. The API does not fetch user-supplied URLs. An image project with `pdf` accepts only its configured local file and a `#page=N` fragment from the page allowlist. PDF.js renders the page in the browser. The first build downloads the demo booklet from College Board or reads `SAT_TEST_PDF`, verifies the edition and caches it under `public/booklets/`. The ZIP omits the booklet. The other fixtures ship with the source.

| Method and path | Input | Response |
| --- | --- | --- |
| `GET /api/users` | none | `User[]` |
| `GET /api/projects` | `X-User-Id` header | `ProjectSummary[]` for that user |
| `GET /api/projects/:id` | same header | `Workspace` with scoped tasks, ascending task number |
| `POST /api/projects/:id/items` | `{items: [{title, source}]}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/assign` | `{workerId}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/submit` | `{annotation}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/review` | `{decision: 'pass' or 'fail', comment}` | `{ok:true}` |

All writes use JSON and the same identity header. Failures return a suitable 4xx with `{error:string}`. On success refetch the scoped workspace. Server defaults to loopback, honors `PORT` and `DB_PATH`, and exposes no filesystem outside `dist/`. `projects/*.json` contains `ProjectDefinition` plus `items: SeedItem[]`. Each item without a `seed` starts unassigned. `seed` is a demo-only shortcut for replaying real assignment, submission and review states. Use 1 rework, 2 assigned, 1 submitted, 1 passed, 1 unassigned in each demo. Users: `maya`, `alex`, `jordan`, `sam`; keep Alex admin everywhere. Maya works on image and text, reviews audio; Jordan reviews image and text, works on audio. Sam is a second worker. Seed the first four tasks with the primary worker and the fifth with Sam.

## Acceptance checks

1. A clean install starts with one documented command. All media are usable without third-party credentials. A new JSON-only instance appears after restart.
2. For each modality, import -> assign -> submit -> fail with comment -> same worker corrects -> resubmit -> pass. Verify stored output, reopened state, history and rates.
3. Reject unauthorized roles, cross-project task IDs, invalid controls, empty comments and attempts to reopen passed work. A different worker must not see another's tasks.
4. Confirm the production build, usable narrow layout, keyboard operation, and realistic demo defaults. Document limitations rather than implying production readiness.
