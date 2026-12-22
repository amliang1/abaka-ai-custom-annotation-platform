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

The image queue references the original, unmodified practice test. Each task preserves the full page, including adjacent questions and figures. The setup step checks the booklet's digest before use. An image definition can opt into a single local PDF; in this mode the loader and admin import accept only a page of that document. Ordinary image definitions keep their own inputs and labeling rules. Audio and text fixtures are independent of this workflow.

One task can contain several multiple-choice problems on the same page. The worker selects or adds a numbered problem, then picks a class to draw a new region inside that group. Selecting a class never relabels an existing box. Change a box's class explicitly in the region list. Preserve both columns, neighbors and margins. Save rectangles relative to the entire page, not the viewport or a crop.

For each problem, use **Question** for the passage, equations and stem. If a figure interrupts the stem, draw separate Question boxes above and below it. Use one **Answer** around all printed alternatives and a separate **Chart / graph** for each supporting graph, diagram or table including axes, titles and units. Exclude the number bar, headers, footer and unrelated figures. A figure embedded in the choices belongs to the Answer. Do not invent a correct answer or an answer region for free-response questions; those questions are outside this demo. The validator enforces distinct positive problem numbers, class counts per problem and box bounds. The reviewer checks placement, coverage and whether a figure is needed.

The PDF setting `groupByProblem` stores the box field as `[{number, boxes}]`. Previously created raw PDFs requiring Question and Answer also support groups; show their original flat annotations as one group without rewriting history. Ordinary images and other PDFs keep a flat box array.

### Roles and lifecycle

**Admin** creates unassigned tasks from uploaded files or imported datasets, assigns work to a member, and sees progress and pass rate. **Worker** sees only their assignments, completes fields, and submits. **Reviewer** sees submitted tasks, inspects the same read-only renderer beside configured criteria, then passes or returns the task with a comment. Require a nonblank comment for either decision. A return preserves the worker, previous annotation, and feedback. Passing is terminal. History keeps every attempt and decision. Progress = passed / all tasks; pass rate = passes / all review decisions, including repeats. No decisions displays a dash.

`unassigned -> assigned -> submitted -> passed` or `submitted -> rework -> submitted`. Enforce role, membership, ownership, transitions and field constraints on the server, not only in buttons. Seed once, persist restarts, never regenerate completed tasks when opening a project.

**Review modes.** A missing `review.mode` means `simple`. The checklist is advisory and the original request format stays valid. In `structured` mode the reviewer marks each criterion Pass, Fail or N/A and can add a note. The [shared rule](shared/validation.ts) recommends rework for any failed check and a pass otherwise. Incomplete or entirely N/A rubrics have no recommendation and cannot be submitted. Both outcomes require a comment. An override in either direction also requires a separate explanation.

The [server schema](shared/projects.ts) validates the mode, number of marks and reason against the immutable project before storing a decision. Results follow the order of `review.checks`, so the submission needs no per-criterion IDs or duplicated labels. Changing the checklist requires a new project. Each attempt records the server's recommendation alongside the final decision, marks, notes and any override reason in the existing SQLite attempts JSON. Only final decisions count toward status and pass rate. Admins can inspect a task's submission history and see which tasks have an override. On rework the original worker can expand the feedback to see the same details.

The [rubric controls](src/Rubric.tsx) also run inside the builder's reviewer preview. Practice marks and reasons live only in that component. Changing the source, criteria or mode resets the preview. Project exports retain the configured mode and checks and exclude all decisions.

**Concurrent reviews.** Reviewers can inspect the same task without acquiring a lock. Each review identifies the submission the reviewer saw by its one-based attempt number. Attempts only append, so the task ID and attempt number identify a submission even if the task returns to `submitted` after rework. The server checks status, absence of a prior decision and `expectedAttempt === task.attempts.length` inside the same SQLite write transaction as the decision. An invalid or missing number gets HTTP 422. A stale or already decided review gets HTTP 409 without changing history or metrics. Seed reviews follow the project mode. The loader supplies their attempt number.

On conflict, keep the old annotation and review visible until the reviewer chooses **Refresh review queue**. Load the latest submission if it is still pending. Remount the editor for each new attempt and require a fresh comment and decision. Keep the most recent unsent review in the current view only, labeled with its original task and submission. Preserve the attempted decision, criterion results, notes and override reason for structured reviews. Never prefill a new submission from a stale review. Collapse it above unrelated work. Never retry automatically or store this reference in task history.

**Save draft:** Only the assigned worker can save and reopen an incomplete annotation on an assigned or returned task. Save in SQLite without advancing the queue, changing status, recording an attempt or exposing the draft to reviewers, admins or exports. Validate structure on save and completeness on submission. Clear the draft in the same transaction as a successful submission.

The browser includes `expected: {attempts, draft}` when saving or submitting. The server compares the number of prior attempts and the private draft revision inside the write transaction. A mismatch returns HTTP 409 and leaves the active editor untouched. No draft means revision zero. Older drafts without a revision start at one. Each save increments the revision, and submission resets it by clearing the draft. Legacy API requests without the optional precondition retain their original behavior.

**V2 authoring:** Admins create a project in a visual builder or a JSON editor. Both edit one unsaved definition. New project opens the visual form; Import project opens the JSON editor. Switching modes never writes to SQLite. Preserve incomplete entries and show errors without replacing malformed JSON. Creating a project requires the full schema, the creator as an admin, and a new ID.

**Interactive testing.** From either mode, **Test project** uses the current draft and only the selected source rows. Preview validation enforces the field definitions, modality, PDF configuration and item rules used for publication. It allows incomplete project metadata, review checks and team roles. It requires at least one source, while publication can start an empty queue.

The sandbox uses the same [annotation view](src/AnnotationView.tsx), [initial values and validation](shared/validation.ts) and browser form constraints as a worker. The JSON panel shows the annotation keyed by field ID. A successful test checks the annotation only. The server still enforces the full definition and membership rules at creation.

Each selected row has independent temporary state, even for identical sources. Changing rows preserves practice annotations. Reset clears the active example. Closing the test discards all practice state and returns to the same builder draft. New media use temporary browser URLs, while PDF page lookup keeps the original source reference. The sandbox releases those URLs and staged PDF resources on cleanup. It has no path to the write API.

**Source intake:** The builder and task manager share Upload files, Import dataset and Library. Generate one task per text file, image, recording or selected PDF page. Accept CSV, JSON, JSONL or an exported project dataset. Preview imported rows and allow removal, not free-form source, path or URL entry. The JSON editor edits settings, not task data. Loading a project file can stage its embedded dataset. Workers still create annotations in the editor. Cancel writes nothing; validation failures must not partially import a batch.

**Dataset versions:** Each new import saves the selected sources as v1 for the original project's admins. Standalone datasets belong to their creator. Publishing a complete replacement appends a version without changing existing tasks. Each batch pins a version, its selected rows and the resulting task range. Reuse creates unassigned tasks, never copies workflow state, and leaves problem grouping to the project. Project exports contain sources rather than database-specific version IDs.

**Duplicate handling.** Ignore titles and compare the exact source text, media URL or local path. Uploaded files use content-addressed paths. The server maps bundled media to equivalent upload paths for the admin preview and for import checks. A PDF match requires the same document and page. Check the destination project across all task states, then keep the first selected occurrence in the incoming batch. New projects and standalone dataset versions check only the incoming rows. **Include duplicates** applies to one batch and respects manual exclusions.

The preview and server share the [row selection logic](shared/duplicates.ts). The server repeats the check after acquiring the SQLite write transaction so a second admin cannot import a duplicate from a stale preview by accident. A filtered library import pins the original zero-based row indices. If no new rows remain, create no tasks, media, versions or pins. An intentional repeat gets its own unassigned task and independent history. No uniqueness constraint is needed on task sources.

**Approved results.** A project admin can preview and download all passed tasks in that project, independently of table filters and library ownership. The [exporter](server/annotations.ts) reads only the latest attempt for each passed task and explicitly selects the fields in [ApprovedAnnotation](shared/types.ts). Preserve the source and final annotation. Include the decision, recommendation, override flag, mode, attempt and timestamp. Exclude drafts, prior attempts, identities, review prose and criterion results. Media remain references.

Resolve the dataset pin for each one-based task number. Subtract the pin's first task number to get its offset. Use that offset to look up the original zero-based index for a filtered batch, or use it directly for a full version. This preserves gaps, repeats and old versions without loading unselected source rows or granting access to the library.

Passing is terminal. The download snapshots ordered task numbers and reads each final attempt by its indexed project and task number. The server streams the result without holding a SQLite cursor across network writes. The browser collects a Blob before saving and can cancel the transfer. For very large downloads, replace the Blob with a streaming file destination. The preview and download use the same record projection. The browser sends the preview count as `expectedCount`. If a new task has passed, the server returns HTTP 409 before sending file headers and the dialog refreshes for confirmation. Reopening or deleting passed tasks in a future workflow would require a stronger version check.

**Immutable definitions:** Creation locks the definition immediately, even before a task is assigned. This includes instructions, fields, checks, roles and source configuration. Admins can still add and assign tasks. Duplicate project opens an independent draft with the current definition, a suggested new ID and an empty queue. In Items, admins can explicitly reuse source titles and inputs. Only Create project writes the copy. Never inherit task IDs, assignments, attempts or decisions. No in-place schema updates or version chains.

**Scope limits**

This demo focuses on creating a project from its definition and completing a review and rework cycle. Production authentication, object storage, model suggestions, assignment leases and hosted deployment are outside the scope of the take-home.

## Interaction and visual design

- A desktop workbench, not a dashboard of feature cards. White 64px top bar: vermilion mark and Abaka AI wordmark with Custom Annotation Platform beneath, project switcher with modality and role, then project brief and mock identity picker. Consistent project and identity controls across roles.
- Worker and reviewer: 244px white queue rail on the left, one active item in the flexible workspace, action bar anchored below. Queue rows carry a thumbnail or modality glyph, title, ID and text status. Highlight selection in pale blue. Keep task switching cheap; warn before discarding edits. Show reviewer feedback above the editable surface. Distinguish empty, pending, read-only, saving, error and completed states.
- Image: spacious light gray stage with fitted artwork, compact select/draw and zoom toolbar, accessible labeled boxes with corner handles, a roughly 260px white inspector for class choice and object list. Use a distinct color per class, synchronized selection, delete and keyboard support. Never store pixel coordinates. Read-only review retains zoom and inspection.
- Audio: native local playback with time display and seek, timestamp capture, editable transcript rows and speaker choices. Keep playback usable in review. Text: readable source pane and a compact form with anchored ratings, choices, and rationale. Generic fields work in any project.
- Admin: quiet summary strip, filterable task table, per-row assignment, visible import action. Reviewer: decision and comment stay next to the work; a failed request never clears input. Project brief shows instructions, criteria and the running definition.
- Builder: keep project details, field settings, review criteria and team roles separate from a worker preview. Reuse runtime form controls. Changing modality must not silently discard configured media or sources. A project can start empty; existing item import still works after creation.
- Visual system: near-black ink `#181d27`, muted slate `#606b7e`, hairlines `#dfe3ea`, white panels, workspace `#f5f6f8`, cobalt `#2855dc` primary, pale blue `#eef3ff` selection, restrained amber for rework, green for passed. System sans, 14px body, 12px metadata, 20px semibold titles, 4px spacing grid, 7px control radius, 36px buttons, subtle shadows only on floating UI. Use Lucide icons with accessible names, visible focus, and text as well as color for state. No placeholder charts, gradients or decorative badges.
- Collapse the queue into a task picker at 1050px, or at 1310px for the wider structured review panel. Below 760px stack editor and inspector, wrap controls, keep the page scrollable and avoid horizontal overflow. Respect keyboard focus, label form elements, and make dialogs dismissible.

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
| `GET /api/projects/:id/annotations/preview` | project admin | approved count and first record, or `{count:0, first:null}` |
| `GET /api/projects/:id/annotations/export` | project admin, optional `format=json` (default) or `format=jsonl`, optional `expectedCount` | attachment in task order, empty array or zero-byte JSONL when none have passed |
| `GET /api/projects/:id` | same header | `Workspace` with scoped tasks, ascending task number |
| `POST /api/projects/:id/items` | multipart `dataset` with optional `media`, or `library` JSON `{datasetId, version, indices?}` | `{ok:true, created:number, skipped:number}` |
| `GET /uploads/:file` | stored binary by content ID, with byte ranges | image, audio or PDF |
| `POST /api/projects/:id/tasks/:taskId/assign` | `{workerId}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/draft` | `{annotation, expected?}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/submit` | `{annotation, expected?}` | `{ok:true}` |
| `POST /api/projects/:id/tasks/:taskId/review` | `{expectedAttempt, decision, comment, results?, overrideReason?}` | `{ok:true}` |

The review endpoint requires a positive integer `expectedAttempt`, a `pass` or `fail` decision and a nonblank comment. Structured reviews also require an ordered array of `{mark, note?}` entries using `pass`, `fail` or `na`. Send `overrideReason` only when the chosen decision differs from the suggestion. Simple reviews reject both structured fields. Neither mode accepts a client-supplied recommendation.

All writes use the same identity header. For imports, the browser sends selected rows as a `dataset` file and the referenced binary files as `media`. The server revalidates both before committing. Other writes use JSON. Failures return a suitable 4xx with `{error:string}`. On success refetch the scoped workspace. Server defaults to loopback, honors `PORT` and `DB_PATH`, and exposes no filesystem outside `dist/`. `projects/*.json` contains `ProjectDefinition` plus `items: SeedItem[]`. Each item without a `seed` starts unassigned. `seed` is a demo-only shortcut for replaying real assignment, submission and review states. Use 1 rework, 2 assigned, 1 submitted, 1 passed, 1 unassigned in each demo. Users: `maya`, `alex`, `jordan`, `sam`; keep Alex admin everywhere. Maya works on image and text, reviews audio; Jordan reviews image and text, works on audio. Sam is a second worker. Seed the first four tasks with the primary worker and the fifth with Sam.

Multipart project creation, task import and dataset publication accept an optional `includeDuplicates` field. Only the literal `true` enables the override. Omission or `false` retains automatic skipping. The task import response counts rows submitted to the server. The UI adds duplicates already skipped in the preview to the reported total and excludes manually unchecked rows.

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
10. Open a submission in two reviewer tabs. Return it, revise it as the original worker, and resubmit. Reject both stale pass and stale return decisions. Refresh the outdated tab, confirm the corrected annotation and separate unsent comment, then accept a new decision. Two simultaneous decisions on the same attempt must produce exactly one success.
11. Import a mix of existing, new and repeated sources. Deselect the first copy to promote the next. Verify the default count and original library row indices. Reimport in two tabs and confirm only one new task per source. Use **Include duplicates** for one batch, verify independent histories and confirm the next batch defaults to skipping. Repeat with a renamed file and two pages from the same PDF.
12. Test a staged item from Visual and JSON before finishing the team. Check incomplete and valid output for text, ordinary images, a grouped PDF page and audio. Switch items, reset one, close and reopen the test. Verify the draft survives, practice work disappears, and no media or database writes occur. Create the project and compare a real worker submission with the sandbox JSON.
13. In the Ticket triage builder, try a failing mark and override. Confirm practice data stays out of the JSON and SQLite. After creation, reject incomplete or all-N/A results and blank explanations. Try both override directions, inspect the worker feedback and admin history, and confirm final decisions drive metrics. Repeat a stale review with notes and confirm the new attempt opens blank.
14. Download JSON and JSONL from each project. Compare the records to the preview, final approvals and original pinned rows, including filtered imports and intentional repeats. Reject other roles. Check a second-attempt override for the corrected annotation and the absence of private review details. Approve another task between preview and download, then confirm the refreshed count before retrying.
15. Select a region and Tab to a different box or the Add problem button. Arrows and Delete must leave the annotations unchanged. Select the focused region with Enter, then move and resize it. Repeat across two problems with the same box index and check that number entry edits only the problem number.
16. Preview a speaker turn at half speed and capture a new end time. Playback must stop at that boundary. Removing the playing turn stops its preview. Removing an earlier turn keeps the preview attached to the same speech. Seek on the waveform and confirm full-recording playback is independent of turn edits.
