# Abaka AI Custom Annotation Platform

Each project definition drives an annotation queue, a worker editor and a reviewer view. Admins can build a project visually, edit the same draft as JSON, or import and export definitions without restarting the app. SQLite stores the definitions and work. The three demo projects each start with six items: original SAT booklet pages, synthesized conversations or written prompt/answer pairs.

## Run locally

Use Node.js **24.12+** and npm. From the extracted project directory, run:

```sh
npm run demo
```

This installs the locked dependencies, type-checks the source, prepares the practice booklet, builds the UI and starts the server at **http://127.0.0.1:3000**. The first install requires network access. No credentials, Docker, Python or separate database service are required. Stop with Ctrl+C.

The ZIP does not include the exam. On the first build, [the setup script](scripts/prepare-sat.ts) downloads [SAT Practice Test 5](https://satsuite.collegeboard.org/media/pdf/sat-practice-test-5-digital.pdf) from College Board, verifies its SHA-256 digest and caches it in `public/booklets/`. To use a local copy instead, run `SAT_TEST_PDF=/path/to/sat-practice-test-5-digital.pdf npm run demo` in a POSIX shell. The edition must match because the rectangles refer to fixed positions on its pages. Once built, the demo runs locally without a network connection.

After installation, `npm start` rebuilds and starts; `npm run serve` restarts the server without rebuilding. `npm run build` checks types and creates `dist/`. To use a different port or a fresh database without deleting existing work, run `PORT=3100 DB_PATH=data/walkthrough.sqlite npm start` in a POSIX shell.

After installation, run `npm test` to check project previews, annotation validation, duplicate imports, dataset versioning, access rules, structured reviews, concurrent decisions and approved exports. The tests use in-memory SQLite databases and leave the demo queue untouched.

## Walk through the three projects

The header has two pickers. The **project name** lists accessible projects and your role in each. **Your name** switches the mock identity. **Project brief** shows the instructions, review criteria and loaded definition without its seed items. Open a second tab for a different role and use Refresh workspace to pick up other people's changes.

| Project definition | Worker | Reviewer | What to demonstrate on task #001 |
| --- | --- | --- | --- |
| [SAT 5 · Page layout](projects/sat-layout.json) | Maya Chen | Jordan Lee | On PDF page 45, open Problem 9 and select its green graph box. Drag its bottom-right handle left to just past the x-axis label. Leave the other regions intact. |
| [Voice notes](projects/voice-notes.json) | Jordan Lee | Maya Chen | Play the first turn. Change “green folder” to “blue folder.” Seek on the waveform or capture a timestamp beside a field. |
| [Response quality](projects/response-quality.json) | Maya Chen | Jordan Lee | Explain that 10:45 to 11:20 is 35 minutes, so the trip takes 95 minutes, not 85. |

Alex Morgan administers every demo. Sam Rivera is a second worker. A fresh database opens Maya's **Q8–9 · Math module 2** rework task. The first task in each project includes feedback and a prior submission. Tasks #002 and #003 are assigned, #004 awaits review, #005 has passed, and #006 is unassigned. These are real persisted tasks, not hard-coded UI states.

**Labeling the raw booklet.** One task covers one original PDF page. Start with the first printed multiple-choice problem, then choose **Add problem** for each additional one. Edit the problem number to match the booklet, skipping free-response problems. Select a group to focus its regions. If a box belongs elsewhere, select it and use its **Problem** dropdown. Choose **Full page** to see both columns, **Select** to pan by dragging the background or **Focus boxes** to see all labeled regions.

- **Question:** cover the stem and equations, excluding the number bar. If a table interrupts the text, box the two text blocks separately, as in #004.
- **Answer:** use one box for all printed choices A–D. This is layout annotation, not an answer key.
- **Chart / graph:** give each supporting graph, diagram or table its own box. Include axes, units and captions. Ignore figures belonging to other questions. A question without a figure needs no such box.

**Full lifecycle, repeatable in each project:**

1. As Alex, choose **Add items → Import dataset → Download example**. Upload the downloaded JSON. The SAT and audio examples already appear in their queues, so check **Include duplicates** to create a fresh task for the same source. Choose **Create 1 task**. Alternatively, start with #006.
2. Use **Assign worker** on the new row. Switch to that worker and select the task. Draw boxes, enter at least two nonoverlapping speaker turns, or fill the three rubric controls. Submit for review.
3. Switch to the reviewer, find the same task number, inspect the read-only work and enter a comment. Choose **Return for rework**. The review queue now excludes that task.
4. Switch back to the original worker. Select the returned task, correct the preserved annotation and resubmit. As the reviewer, use **History** to compare the submitted JSON, add a comment and choose **Pass**.
5. As Alex, check progress and pass rate. Progress counts completed tasks out of all tasks. Pass rate counts passes out of **all review decisions**, so a return followed by a pass contributes one pass and two decisions. A dash means no decisions yet.
6. Choose **Export annotations** in Task management. Open **Preview first record**, then download the approved work as JSON or JSONL. On a fresh demo, the only approved task in each project is #005.

**Try a review conflict.** Open **Response quality** task #004 as Jordan in two tabs. Return it in the first tab. As Maya, revise the rationale and resubmit. Try to pass the original submission with a comment in the second tab. The server rejects the outdated decision. Choose **Refresh review queue** to inspect the new submission. The old comment stays in that tab as a private reference, separate from the empty review field. For structured reviews the reference also keeps the marks, notes, suggested and attempted decisions, and any override reason. If someone already decided the task, it leaves the queue. Switching projects or users, or reloading the page, clears the reference.

**Save draft** (⌘S or Ctrl+S) saves incomplete work to SQLite without submitting, changing status or adding a history entry. Only the assigned worker sees the draft. Reopening the project resumes the latest saved draft; look for **Draft** in the queue to find others. Edits after saving are not autosaved. A successful submission clears the draft. This also works on returned tasks.

If the same task is open in two worker tabs, a newer draft or submission blocks a stale save or submission. Unsaved edits stay visible in the older tab. Preserve any changes you want to keep before choosing **Refresh workspace**. Canceling the confirmation keeps those edits on screen.

**Drawing boxes.** Click a class or press its number key, then drag on the canvas to draw a new box. This never relabels a selected box. To relabel, use its **Class** dropdown. **B** enters draw mode, **V** selects, and **Enter** on the drawing canvas creates a centered box. To select an existing region by keyboard, Tab to its box or row and press Enter. With focus on the canvas or the selected region, arrows move it, Shift+arrows resize it and Delete removes it. **0** fits the image.

## Export approved annotations

As a project admin, open **Task management → Export annotations**. The count covers the whole project, even if the task table has a filter. Choose **JSON** for a readable array or **JSONL** for one record per line. The download button becomes available after the first pass. If another task passes while the dialog is open, the app refreshes the preview and asks you to confirm the new set by clicking Download again.

Each record in `<project-id>-approved.json` or `.jsonl` contains the final accepted annotation keyed by field ID. It preserves grouped PDF regions, ordinary image boxes and audio turns. Text is included verbatim. Media references retain their path or URL and any PDF page number. Media bytes stay in the original storage.

- `projectId` and `taskId` identify the work. Records are ordered by the one-based `taskNumber`.
- `dataset.id`, `dataset.version` and the zero-based `dataset.rowIndex` identify the source in the pinned dataset version. Two tasks can point to the same row.
- `review` includes the mode, decision, recommendation, override flag, one-based attempt number and time of approval. A simple review has a null recommendation.

Drafts, prior attempts, worker and reviewer identities, review comments, individual marks, notes and override reasons stay out of the file. The source and annotation themselves may contain sensitive text. **Export project** in the project picker downloads a reusable definition separately.

## Add source data

Admins use **Items** in the builder or **Add items** in an existing project. All new sources come from uploaded files or imported datasets, not manual entry. Workers still draw, transcribe and complete rubrics in the annotation editor.

- **Upload files**: choose or drop UTF-8 TXT/MD files, PNG/JPG/JPEG/WebP images, or WAV/MP3/OGG/FLAC/M4A recordings in the corresponding project. Each file becomes a task titled with its filename.
- **Import dataset**: choose a UTF-8 CSV with headers, a JSON array, a project JSON file with `items`, or JSONL with one object per line. Each row has `title` and `source`. For text projects `source` is the text itself. For ordinary image/audio projects it is a local media path or a direct HTTPS media URL. The server does not fetch remote URLs.
- **Library**: select a compatible dataset version and choose rows. The project pins that version and creates fresh unassigned tasks without copying drafts, annotations or review history.

Saving a new upload or import adds the selected rows to the library as version 1 for that project's admins. To prepare a dataset independently, open **Dataset library → New dataset** in the header. Only its creator can access it in the library. Choose **New version** to upload a complete replacement. Existing tasks stay on their original version.

**Duplicate imports.** The preview skips sources already in the destination project and keeps the first selected copy of each new source. The row labels show which ones match. Uncheck the first copy to keep a later one instead. To assign the same input twice, check **Include duplicates** and leave only the desired rows selected. The override resets for the next import. An all-duplicate batch creates nothing by default.

Titles and filenames do not affect matching. Text must match exactly, including case and whitespace. Uploaded media match by file contents, PDF pages by document and page number, and external media by exact URL. Separate projects can reuse the same sources freely. A new library version checks only its own rows, so it can retain sources from earlier versions.

For an original booklet, choose **Image → Use pages from one PDF** in Details, then upload the PDF in **Items**. Choose the pages that should become tasks. A new upload allows all pages in the document; deselecting pages only changes the initial queue. In an existing PDF project, upload the same document or import a dataset of allowed pages. For example, a JSON file containing `[{"title":"Q1–3 · Math module 1","page":34}]` imports page 34 of the configured SAT booklet. Use the PDF index, not the printed page number. Full `source` references such as `/booklets/sat-practice-test-5-digital.pdf#page=34` also work. The SAT project does not accept preprocessed question records, cropped images or answer keys.

Check the selected rows before creating tasks. Nothing uploads to the server until confirmation. An invalid batch creates no partial tasks or media. The limit is 5,000 rows, 2 MiB per dataset and for the selected rows as JSON, and 32 MiB of media per request. SQLite stores the text as task content and each distinct uploaded media file once, even when several tasks use it.

## Create project four

Switch to **Alex Morgan** and open the project picker in the header. **New project** starts in Visual mode. **Import project** opens the same builder in JSON mode.

**Try both modes with the example:**

1. Choose **Import project → Load JSON file** and select [ticket-triage.json](examples/ticket-triage.json). This stages the two source items separately from the editable settings.
2. Switch to **Visual → Fields** and change the Destination label to `Destination team`. Switch back to **JSON** to see the updated label and unchanged field ID, `team`.
3. Choose **Test project**. On **Duplicate receipt**, select **Billing** and click **Validate annotation**. The editor asks for a supporting phrase. Enter `billed twice` and validate again. **Annotation JSON** shows `{"evidence":"billed twice","team":"Billing"}`. The display label changed and the output key stayed `team`.
4. Choose **Back to builder → Visual → Review**. Ticket triage uses **Structured** review. In the reviewer preview, mark the first check **Pass** and the second **Fail**. The suggestion changes to **Return for rework**. Try **Override and pass** to see the reason field. Practice reviews stay in the browser.
5. Choose **Create project**. Both tickets start unassigned with empty histories. Assign the first to Maya. As Maya, choose **Billing**, enter `duplicate charge` and submit. As Jordan, mark the first check **Pass** and the second **Fail**. Use the note icon on the second check to ask for the exact quote. Add a decision comment and return the task.
6. As Maya, open **Review details** and replace the paraphrase with `billed twice`. Resubmit. As Jordan, mark both checks **Pass**, comment and pass the task. As Alex, open the submission count to see both attempts.
7. As Alex, choose **Export annotations → Preview first record**. Verify that `annotation` contains `{"team":"Billing","evidence":"billed twice"}` and `review.attempt` is 2. The original paraphrase stays in the task's history.

**Build a project from scratch:**

1. Choose **New project**. In **Details**, name it `Inbox priority`, keep **Text** selected and enter `Flag messages that need an answer today.`
2. In **Fields**, choose **Add choice**. Set the label to `Urgent?`, the ID to `urgent` and keep the Yes/No options. In **Review**, add `Does the message include a same-day deadline?` as a review check.
3. In **Team**, set Maya to Worker and Jordan to Reviewer. In **Items**, upload a `.txt` file containing `Please reply by 5 pm today.` Choose **Create project**. The new queue contains one unassigned task. Skip **Items** to start with an empty queue instead.

**Choose a review mode.** In **Visual → Review**, add the checks and select the mode. Every decision needs an overall comment.

- **Simple** is the default when `review.mode` is missing or set to `"simple"`. The checklist guides the reviewer, who chooses **Pass** or **Return for rework**. The three seeded projects use this mode.
- **Structured** sets `review.mode` to `"structured"`. Mark every criterion **Pass**, **Fail** or **N/A** and optionally add a note beside it. At least one criterion must apply. Any **Fail** suggests rework. Otherwise the suggestion is **Pass**.
- To choose the opposite outcome, check **Override** and enter a separate reason. The reviewer explicitly submits the final decision. Changing marks in a way that changes the suggestion clears the override. Workers and admins can see the marks, notes, suggestion, final decision and reason in task history. Only the final decision affects the task and its metrics.

**Test before creating.** The builder previews fields and sources. In **Review**, try the structured controls without creating tasks. Changing the criteria or preview source, switching modes or leaving the Review tab clears the practice marks. From Visual or JSON, choose **Test project** to try the worker editor on any selected item. You need valid fields and at least one source. You can finish the project name, ID, instructions, team and review checks later.

- Choose **Source** to switch examples, draw regions, transcribe a clip or complete the form. Each row keeps its own practice annotation until you leave the test. **Reset item** clears only the current example.
- Open **Annotation JSON** at any time to inspect the current values. **Validate annotation** runs the worker submission checks and opens the output on success. Use **Copy JSON** to copy the annotation.
- **Back to builder** keeps the draft settings and staged files and discards all test annotations. Testing creates no tasks, uploads, datasets or submissions. New files stay in the browser. Existing media paths and HTTPS URLs load as they would for a worker.

Switching modes never saves the draft. If JSON is malformed or has an unsupported structure, the editor keeps the text for correction. **Create project** validates and saves the definition and items together.

**Change a definition.** Saved definitions are immutable, including fields, roles, instructions and review checks. You can still add items, assign work and review submissions. To change the setup, open the project as an admin and choose **Duplicate project** in the project picker. Edit the proposed name, ID or other settings in Visual or JSON. The copy starts empty. To reuse the original inputs, choose **Items → Import dataset → Import original dataset** before adding any other items. **Create project** saves the copy with fresh unassigned tasks. Cancel to leave the database untouched.

**Export a project.** Choose **Export project** in the project picker. The JSON includes instructions, member roles, fields, review mode, criteria and any PDF configuration. Check **Include source items** to include current item titles and source text or media paths. This definition file excludes media bytes, assignments, attempts and review history. When importing into the same database, change `id` in the import dialog before creating the copy. Existing IDs are rejected.

To build your own definition, use a unique URL-safe `id`, a `name`, `instructions`, a `modality`, `members` with all three roles from [the user list](shared/users.ts), `review.checks` and `fields`. Include the importing user as an admin. Each field requires a unique `id` and a `label`; `help` is optional. Field IDs are the exact output keys. The JSON editor changes settings only. Load a project file to include its optional `items`, or import them separately in **Items**. Project files and settings are limited to 2 MiB each.

| Field | Settings | Stored value |
| --- | --- | --- |
| `choice` | `options` | One listed string |
| `rating` | `max` (positive integer), `low`, `high` | Integer from 1 to `max` |
| `text` | `minLength`, optional `placeholder` | String meeting the trimmed length constraint |
| `boxes` | `classes`, `min`, optional `requiredClasses` and `uniqueClasses` | Array of `{x, y, width, height, label}` or, for grouped PDFs, `[{number, boxes}]` containing those rectangles. Coordinates are fractions of the full image or page from the upper left. |
| `turns` | `speakers`, `min` | Array of `{start, end, speaker, text}` in seconds, ordered and nonoverlapping |

Image projects use exactly one `boxes` field, audio projects exactly one `turns` field, and text projects use form fields only. Any project can include choice, rating and text fields. A new class, speaker, rubric or combination needs only configuration. A genuinely new input primitive, such as polygons, needs a type, a runtime schema, validation and a renderer.

**Grouped PDFs.** Enable **Group regions by problem (test pages)** in the builder or set `pdf.groupByProblem` to `true`. Each group needs a distinct positive problem number. The minimum, required classes and uniqueness rules apply separately to each group at submission. Older PDF definitions requiring Question and Answer without this setting also support grouping. Their original flat submissions open as a single group without rewriting history. Set the option to `false` to keep a flat list in a new definition.

**How the examples were created.** SAT page layout uses six original PDF pages, with a local `pdf.file` and a `pdf.pages` allowlist. Each problem needs at least one Question and exactly one Answer. Reviewers check page coverage, figure selection and placement. The ordinary [Street scenes example](examples/street-scenes.json) omits `pdf` and uses a flat list of objects. Voice notes pairs six bundled, synthesized WAVs with a two-speaker turns field. Response quality uses six written prompt/answer pairs, a five-point rating, a verdict and a rationale.

Uploaded files need no rebuild. Exported `/uploads/` paths refer to media in the same database, not embedded copies. Move the database with those sources or upload the same files in the destination. Bundled fixtures under `public/` are copied during the build.

Each item is `{title, source}`. An empty database loads `projects/*.json` once, replaying the demo `seed` blocks through the normal assignment, submission and review logic. User imports discard those blocks and start with unassigned tasks. After setup, SQLite is authoritative: changing or adding files does not change the running projects, even after a restart. To migrate a V1 database, keep the original definitions in `projects/` for the first V2 start. The migration fills in the missing definitions without recreating tasks. Missing definitions abort the migration without changing the database.

## Code map and limits

- [Project builder](src/builder/ProjectBuilder.tsx) and [HTTP entry point](server/index.ts) share the [project schema](shared/projects.ts). The server checks user roles and validates every creation request independently.
- [Seed loader](server/projects.ts) reads the demo definitions. [The store](server/store.ts) scopes queries by membership, persists attempt history and wraps mutations in SQLite transactions. [Annotation validation](shared/validation.ts) runs on both client and server.
- [Annotation view](src/AnnotationView.tsx) renders the fields. [Workbench](src/Workbench.tsx) shares the queue, history and submission flow. [Admin](src/Admin.tsx) handles import, assignment and derived metrics.
- [Rubric](src/Rubric.tsx) provides the same controls for builder practice and live reviews. [Review panel](src/ReviewPanel.tsx) sends decisions for the current attempt. [Task history](src/TaskHistory.tsx) shows previous decisions across roles.
- [Export annotations](src/ExportAnnotations.tsx) previews the first approval. The [server exporter](server/annotations.ts) resolves each task's dataset row and streams the approved records.
- [One-page overview](Abaka-AI-overview.pdf) explains the design and scaling trade-offs. [Design spec](DESIGN.md) records the project scope and acceptance checks.

This is a single-process local demo. The user picker and `X-User-Id` header simulate identity; do not expose them as production authentication. The browser checks clip duration when metadata is available; the server checks turn ordering and shape, not media contents. The bundled clips were synthesized with eSpeak NG. [The optional script](scripts/generate-audio.py) documents their source and can regenerate them; changing voices or versions can change timing.
