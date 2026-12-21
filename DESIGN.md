# Abaka AI Custom Annotation Platform | project scope and design spec

## The test

An admin can create a fourth project visually, from JSON or by switching between both modes while the app is running. No route, database migration, page, or project-specific conditional changes. A new interaction primitive, such as a polygon, does require a new editor and validator. This distinction is deliberate.

## Scope

Build one local application with three isolated queues and six items each:

| Project | Input | Worker output | Review focus |
| --- | --- | --- | --- |
| SAT page layout | Original SAT Practice Test 5 booklet, one page per task | Numbered problems with Question, Answer and optional Chart / graph regions | Complete regions paired with the right problem |
| Voice notes | Short conversations | Ordered speaker turns with start, end and transcript | Timing, speaker identity, transcription |
| Response quality | Prompt and model answer | Rubric rating, verdict and rationale | Factual accuracy, rubric fit, evidence |

All three use the same mock identity picker, project membership, item loading, assignment, validation, submission, review, history, and metrics. The project switcher is also the optional portal: it lists accessible projects and the current user's role in each. Start directly in Maya's SAT rework task. No marketing page or separate login gate.

### Raw booklet boundary

The image queue references the original, unmodified practice test, not a TestFit record, question-bank export, answer key, screenshot, cropped problem or typeset reconstruction. The setup step checks the booklet's digest before use. An image definition can opt into a single local PDF; in this mode the loader and admin import accept only a page of that document. Ordinary image definitions keep their own inputs and labeling rules. Audio and text fixtures are independent of this workflow.

One task can contain several multiple-choice problems on the same page. The worker selects or adds a numbered problem, then picks a class to draw a new region inside that group. Selecting a class never relabels an existing box. Change a box's class explicitly in the region list. Preserve both columns, neighbors and margins. Save rectangles relative to the entire page, not the viewport or a crop.

For each problem, use **Question** for the passage, equations and stem. If a figure interrupts the stem, draw separate Question boxes above and below it. Use one **Answer** around all printed alternatives and a separate **Chart / graph** for each supporting graph, diagram or table including axes, titles and units. Exclude the number bar, headers, footer and unrelated figures. A figure embedded in the choices belongs to the Answer. Do not invent a correct answer or an answer region for free-response questions; those questions are outside this demo. The validator enforces distinct positive problem numbers, class counts per problem and box bounds. The reviewer checks placement, coverage and whether a figure is needed.

The PDF setting `groupByProblem` stores the box field as `[{number, boxes}]`. Previously created raw PDFs requiring Question and Answer also support groups; show their original flat annotations as one group without rewriting history. Ordinary images and other PDFs keep a flat box array.

### Roles and lifecycle

**Admin** creates unassigned tasks from uploaded files or imported datasets, assigns work to a member, and sees progress and pass rate. **Worker** sees only their assignments, completes fields, and submits. **Reviewer** sees submitted tasks, inspects the same read-only renderer beside configured criteria, then passes or returns the task with a comment. Require a nonblank comment for either decision. A return preserves the worker, previous annotation, and feedback. Passing is terminal. History keeps every attempt and decision. Progress = passed / all tasks; pass rate = passes / all review decisions, including repeats. No decisions displays a dash.

`unassigned -> assigned -> submitted -> passed` or `submitted -> rework -> submitted`. Enforce role, membership, ownership, transitions and field constraints on the server, not only in buttons. Seed once, persist restarts, never regenerate completed tasks when opening a project.

**Save draft:** Only the assigned worker can save and reopen an incomplete annotation on an assigned or returned task. Save in SQLite without advancing the queue, changing status, recording an attempt or exposing the draft to reviewers, admins or exports. Validate structure on save and completeness on submission. Clear the draft in the same transaction as a successful submission.

**V2 authoring:** Admins create a project in a visual builder or a JSON editor. Both edit one unsaved definition. New project opens the visual form; Import project opens the JSON editor. Switching modes never writes to SQLite. Preserve incomplete entries and show errors without replacing malformed JSON. Creating a project requires the full schema, the creator as an admin, and a new ID.

**Source intake:** The builder and task manager share Upload files, Import dataset and Library. Generate one task per text file, image, recording or selected PDF page. Accept CSV, JSON, JSONL or an exported project dataset. Preview imported rows and allow removal, not free-form source, path or URL entry. The JSON editor edits settings, not task data. Loading a project file can stage its embedded dataset. Workers still create annotations in the editor. Cancel writes nothing; validation failures must not partially import a batch.

**Dataset versions:** Each new import saves the selected sources as v1 for the original project's admins. Standalone datasets belong to their creator. Publishing a complete replacement appends a version without changing existing tasks. Each batch pins a version, its selected rows and the resulting task range. Reuse creates unassigned tasks, never copies workflow state, and leaves problem grouping to the project. Project exports contain sources rather than database-specific version IDs.

**Immutable definitions:** Creation locks the definition immediately, even before a task is assigned. This includes instructions, fields, checks, roles and source configuration. Admins can still add and assign tasks. Duplicate project opens an independent draft with the current definition, a suggested new ID and an empty queue. In Items, admins can explicitly reuse source titles and inputs. Only Create project writes the copy. Never inherit task IDs, assignments, attempts or decisions. No in-place schema updates or version chains.

**Cut:** real authentication, object storage, model suggestions, concurrent assignment leases, production deployment, and optional demo recording. Spend the time on the definition-to-runtime path and a complete return loop. Include setup, a fourth-project recipe, a one-page architecture summary, and a short walkthrough. Do not publish or submit on the user's behalf.

## Interaction and visual design

- A desktop workbench, not a dashboard of feature cards. White 64px top bar: vermilion mark and Abaka AI wordmark with Custom Annotation Platform beneath, project switcher with modality and role, then project brief and mock identity picker. Consistent project and identity controls across roles.
- Worker and reviewer: 244px white queue rail on the left, one active item in the flexible workspace, action bar anchored below. Queue rows carry a thumbnail or modality glyph, title, ID and text status. Highlight selection in pale blue. Keep task switching cheap; warn before discarding edits. Show reviewer feedback above the editable surface. Distinguish empty, pending, read-only, saving, error and completed states.
- Image: spacious light gray stage with fitted artwork, compact select/draw and zoom toolbar, accessible labeled boxes with corner handles, a roughly 260px white inspector for class choice and object list. Use a distinct color per class, synchronized selection, delete and keyboard support. Never store pixel coordinates. Read-only review retains zoom and inspection.
- Audio: native local playback with time display and seek, timestamp capture, editable transcript rows and speaker choices. Keep playback usable in review. Text: readable source pane and a compact form with anchored ratings, choices, and rationale. Generic fields work in any project.
- Admin: quiet summary strip, filterable task table, per-row assignment, visible import action. Reviewer: decision and comment stay next to the work; a failed request never clears input. Project brief shows instructions, criteria and the running definition.
- Builder: keep project details, field settings, review criteria and team roles separate from a worker preview. Reuse runtime form controls. Changing modality must not silently discard configured media or sources. A project can start empty; existing item import still works after creation.
- Visual system: near-black ink `#181d27`, muted slate `#606b7e`, hairlines `#dfe3ea`, white panels, workspace `#f5f6f8`, cobalt `#2855dc` primary, pale blue `#eef3ff` selection, restrained amber for rework, green for passed. System sans, 14px body, 12px metadata, 20px semibold titles, 4px spacing grid, 7px control radius, 36px buttons, subtle shadows only on floating UI. Use Lucide icons with accessible names, visible focus, and text as well as color for state. No placeholder charts, gradients or decorative badges.
- Below 1050px collapse the queue into a task picker. Below 760px stack editor and inspector, wrap controls, keep the page scrollable and avoid horizontal overflow. Respect keyboard focus, label form elements, and make dialogs dismissible.

## Implementation contract

React + TypeScript and Vite build to static files. One Node process serves the app and JSON API using built-in SQLite. `shared/types.ts` is the wire contract; import it with `import type`. Fields define the output keys and constraints. The worker and reviewer share a field renderer. No UI logic branches on project ID. IDs are strings. Field values are keyed by field ID; coordinates are fractions of the source image or page and timestamps are seconds.

SQLite owns each project's validated definition. Source items live in separate task rows. Files in `projects/` bootstrap an empty database or supply missing definitions during a one-time V1 migration. Admins import a definition and its optional sources in one transaction under a new ID. The importing user must already administer a project and remain an admin of the new project. Export defaults to a reusable definition with empty `items`. Opting into sources adds only titles and source text or paths, never assignments, submissions or review decisions.

Uploaded text becomes task text. Keep uploaded media once in SQLite, in the same transaction as its project or tasks. Datasets can reference local assets or direct HTTPS media URLs. The API never fetches user-supplied URLs. An image project with `pdf` accepts only its configured document and an allowed `#page=N` fragment. PDF.js renders the page in the browser. The first build downloads the demo booklet from College Board or reads `SAT_TEST_PDF`, verifies the edition and caches it under `public/booklets/`. The ZIP omits the booklet. The other fixtures ship with the source.

| Method and path | Input | Response |
| --- | --- | --- |
| `GET /api/users` | none | `User[]` |
| `GET /api/projects` | `X-User-Id` header | `ProjectSummary[]` for that user |
| `GET /api/datasets` | admin | accessible dataset summaries |
| `GET /api/datasets/:datasetId/versions/:version` | authorized admin | version and source rows |
| `POST /api/datasets` | multipart `config`, `dataset`, optional `media`, and `datasetName` or latest `base` | `{datasetId, version}` |
| `POST /api/projects` | JSON settings alone, or multipart `project` settings with imported data or `library` selection | `{id}` for the newly created project |
| `GET /api/projects/:id/export` | admin, optional `?items=true` | project JSON with optional source items |
| `GET /api/projects/:id` | same header | `Workspace` with scoped tasks, ascending task number |
| `POST /api/projects/:id/items` | multipart `dataset` with optional `media`, or `library` JSON `{datasetId, version, indices?}` | `{ok:true}` |
| `GET /uploads/:file` | stored binary by content ID, with byte ranges | image, audio or PDF |
| `POST /api/projects/:id/tasks/:taskId/assign` | `{workerId}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/draft` | `{annotation}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/submit` | `{annotation}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/review` | `{decision: 'pass' or 'fail', comment}` | `{ok:true}` |

All writes use the same identity header. For imports, the browser sends selected rows as a `dataset` file and the referenced binary files as `media`. The server revalidates both before committing. Other writes use JSON. Failures return a suitable 4xx with `{error:string}`. On success refetch the scoped workspace. Server defaults to loopback, honors `PORT` and `DB_PATH`, and exposes no filesystem outside `dist/`. `projects/*.json` contains `ProjectDefinition` plus `items: SeedItem[]`. Each item without a `seed` starts unassigned. `seed` is a demo-only shortcut for replaying real assignment, submission and review states. Use 1 rework, 2 assigned, 1 submitted, 1 passed, 1 unassigned in each demo. Users: `maya`, `alex`, `jordan`, `sam`; keep Alex admin everywhere. Maya works on image and text, reviews audio; Jordan reviews image and text, works on audio. Sam is a second worker. Seed the first four tasks with the primary worker and the fifth with Sam.

## Acceptance checks

1. A clean install starts with one documented command. All media are usable without third-party credentials. Create a project visually and import another from JSON. Both appear immediately, survive restart and export without workflow history.
2. For each modality, import -> assign -> submit -> fail with comment -> same worker corrects -> resubmit -> pass. Verify stored output, reopened state, history and rates.
3. Reject unauthorized roles, cross-project task IDs, invalid controls, empty comments and attempts to reopen passed work. A different worker must not see another's tasks.
4. Confirm the production build, usable narrow layout, keyboard operation, and realistic demo defaults. Document limitations rather than implying production readiness.
5. Switch a draft from Visual to JSON and back. Preserve field order, settings, roles, review checks and items. Keep invalid JSON available for correction. Cancel without writes and reject duplicate project IDs without altering the original.
6. Duplicate an existing project with and without sources. Confirm changes to the copy leave the original definition and history intact, and reused sources create fresh unassigned tasks.
7. Draw two problems on a raw page, one with a figure and one without. Verify class clicks start a new box and do not change the selected one. Save with the second Answer missing, reload and confirm both groups return. Reject submission until the second Answer is present. Confirm review preserves the grouping and ordinary images stay flat.
8. Save incomplete work and resume it as the assigned worker after restart. Verify drafts are absent from review, admin, exports and history, and submitting a revision clears the draft without overwriting the previous attempt.
9. Upload media and text, import a dataset and reopen after restart. Confirm no manual source inputs remain, switching builder modes preserves staged data, and cancellation or an invalid row saves no tasks or orphaned media.
