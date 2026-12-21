# Relay

Relay turns a JSON project definition into an annotation queue, a worker editor and a reviewer view. The three projects share one application and SQLite database. Each starts with six items: original SAT booklet pages, synthesized conversations or written prompt/answer pairs.

## Run locally

Use Node.js **24.12+** and npm. From the extracted project directory, run:

```sh
npm run demo
```

This installs the locked dependencies, type-checks the source, prepares the practice booklet, builds the UI and starts the server at **http://127.0.0.1:3000**. The first install requires network access. No credentials, Docker, Python or separate database service are required. Stop with Ctrl+C.

The ZIP does not include the exam. On the first build, [the setup script](scripts/prepare-sat.ts) downloads [SAT Practice Test 5](https://satsuite.collegeboard.org/media/pdf/sat-practice-test-5-digital.pdf) from College Board, verifies its SHA-256 digest and caches it in `public/booklets/`. To use a local copy instead, run `SAT_TEST_PDF=/path/to/sat-practice-test-5-digital.pdf npm run demo` in a POSIX shell. The edition must match because the rectangles refer to fixed positions on its pages. Once built, the demo runs locally without a network connection.

After installation, `npm start` rebuilds and starts; `npm run serve` restarts the server without rebuilding. `npm run build` checks types and creates `dist/`. To use a different port or a fresh database without deleting existing work, run `PORT=3100 DB_PATH=data/walkthrough.sqlite npm start` in a POSIX shell.

## Walk through the three projects

The header has two pickers. The **project name** lists accessible projects and your role in each. **Your name** switches the mock identity. **Project brief** shows the instructions, review criteria and loaded definition without its seed items. Open a second tab for a different role and use Refresh workspace to pick up other people's changes.

| Project definition | Worker | Reviewer | What to demonstrate on task #001 |
| --- | --- | --- | --- |
| [SAT 5 · Page layout](projects/sat-layout.json) | Maya Chen | Jordan Lee | On PDF page 45, select the green graph box for Q9. Drag its bottom-right handle left to just past the x-axis label. Keep the two text boxes intact. |
| [Voice notes](projects/voice-notes.json) | Jordan Lee | Maya Chen | Play the first turn. Change “green folder” to “blue folder.” Seek on the waveform or capture a timestamp beside a field. |
| [Response quality](projects/response-quality.json) | Maya Chen | Jordan Lee | Explain that 10:45 to 11:20 is 35 minutes, so the trip takes 95 minutes, not 85. |

Alex Morgan administers every demo. Sam Rivera is a second worker. The app initially opens Maya's **Q9 · Math module 2** rework task. The first task in each project includes feedback and a prior submission. Tasks #002 and #003 are assigned, #004 awaits review, #005 has passed, and #006 is unassigned. These are real persisted tasks, not hard-coded UI states.

**Labeling the raw booklet.** Each SAT task names one multiple-choice question on an unmodified PDF page. The viewer opens near existing boxes or fits a blank page to the available width. Choose **Full page** to see both columns. Use **Select** and drag the background to pan. **Focus boxes** returns to the labeled area. All coordinates refer to the full page, regardless of zoom.

- **Question:** cover the stem and equations, excluding the number bar. If a table interrupts the text, box the two text blocks separately, as in #004.
- **Answer:** use one box for all printed choices A–D. This is layout annotation, not an answer key.
- **Chart / graph:** give each supporting graph, diagram or table its own box. Include axes, units and captions. Ignore figures belonging to other questions. A question without a figure needs no such box.

**Full lifecycle, repeatable in each project:**

1. As Alex, choose **Add items**. For SAT, enter `Q2 · Math module 1` and choose **PDF page 34** (printed page 32). For audio, use `/audio/meeting-receipts.wav`; for text, paste a prompt and response. Each item creates an unassigned task. Alternatively, start with #006.
2. Use **Assign worker** on the new row. Switch to that worker and select the task. Draw boxes, enter at least two nonoverlapping speaker turns, or fill the three rubric controls. Submit for review.
3. Switch to the reviewer, find the same task number, inspect the read-only work and enter a comment. Choose **Return for rework**. The review queue now excludes that task.
4. Switch back to the original worker. Select the returned task, correct the preserved annotation and resubmit. As the reviewer, use **History** to compare the submitted JSON, add a comment and choose **Pass**.
5. As Alex, check progress and pass rate. Progress counts completed tasks out of all tasks. Pass rate counts passes out of **all review decisions**, so a return followed by a pass contributes one pass and two decisions. A dash means no decisions yet.

In the image editor, **B** enters draw mode, **V** selects, number keys choose a class, and **Enter** on the drawing canvas creates a centered box. Arrows move a selected box, Shift+arrows resize it, Delete removes it, and **0** fits the image. Selecting a class while a box is selected relabels it. Work is saved on submission, not on each edit.

**JSON batch** accepts an array of titled sources. For example, the SAT equivalent of the single import is `[{"title":"Q2 · Math module 1","source":"/booklets/sat-practice-test-5-digital.pdf#page=34"}]`. Both import modes restrict SAT sources to the configured booklet and its allowed PDF page indices. They do not accept processed TestFit records, cropped images or answer keys.

## Create project four

Stop the server, then, after the first build:

```sh
cp examples/ticket-triage.json projects/ticket-triage.json
npm run serve
```

Switch to Alex and choose **Ticket triage**. Assign one of the two support tickets to Maya. Her editor asks for a destination and supporting phrase; Jordan reviews against two routing checks. The saved annotation for the first ticket can be `{"team":"Billing","evidence":"billed twice"}`. No application files, routes or database tables change.

To build your own definition, use a unique URL-safe `id`, a `name`, `instructions`, a `modality`, `members` with all three roles from [the user list](shared/users.ts), `review.checks`, `fields` and `items` (which can be empty). Use the ID as the filename. The loader reports invalid definitions at startup. Each field requires a unique `id` and a `label`; `help` is optional. Field IDs are also the exact output keys.

| Field | Settings | Stored value |
| --- | --- | --- |
| `choice` | `options` | One listed string |
| `rating` | `max`, `low`, `high` | Integer from 1 to `max` |
| `text` | `minLength`, optional `placeholder` | String meeting the trimmed length constraint |
| `boxes` | `classes`, `min`, optional `requiredClasses` and `uniqueClasses` | Array of `{x, y, width, height, label}` in fractions of the full image or page, measured from the upper left |
| `turns` | `speakers`, `min` | Array of `{start, end, speaker, text}` in seconds, ordered and nonoverlapping |

Image projects use exactly one `boxes` field, audio projects exactly one `turns` field, and text projects use form fields only. Any project can include choice, rating and text fields. A new class, speaker, rubric or combination needs only configuration. A genuinely new input primitive, such as polygons, needs a type, a runtime schema, validation and a renderer.

**How the examples were created.** SAT page layout pairs six question numbers with original PDF pages, using an optional `pdf` object with a local `file` and a `pages` allowlist. Its `boxes` field requires Question and Answer, and limits Answer to one box. Reviewers check the target, figure selection and placement. The ordinary [Street scenes example](examples/street-scenes.json) omits `pdf` and uses its own SVGs and classes. Voice notes pairs six bundled, synthesized WAVs with a two-speaker turns field. Response quality uses six written prompt/answer pairs, a five-point rating, a verdict and a rationale.

Place definitions in `projects/` and local assets in `public/`. New local assets require a rebuild; definition-only changes require just a restart. For ordinary image or audio projects, remote references must point directly to browser-playable HTTPS media. The API never downloads imported URLs.

Each item is `{title, source}`. The optional `seed` block in the demos replays assignment, submission and review through the same state transitions used by the API. Startup seeds each project ID only once in `data/relay.sqlite`. Editing `items` does **not** reset work. Import new items through the admin view. Use a new project ID for breaking field or membership changes; the demo has no migration engine.

## Code map and limits

- [Definitions](server/projects.ts) are validated before [the store](server/store.ts) seeds anything. The store scopes queries by membership, persists attempt history and wraps mutations in SQLite transactions.
- [HTTP entry point](server/index.ts) handles user selection, role checks and JSON requests. [Validation](server/validation.ts) checks annotation shape and constraints on both client and server.
- [Annotation view](src/AnnotationView.tsx) renders the fields. [Workbench](src/Workbench.tsx) shares the queue, history and submission flow. [Admin](src/Admin.tsx) handles import, assignment and derived metrics.
- [One-page overview](Relay-overview.pdf) explains the design and scaling trade-offs. [Design spec](DESIGN.md) records the original scope and acceptance checks.

This is a single-process local demo. The user picker and `X-User-Id` header simulate identity; do not expose them as production authentication. The browser checks clip duration when metadata is available; the server checks turn ordering and shape, not media contents. The bundled clips were synthesized with eSpeak NG. [The optional script](scripts/generate-audio.py) documents their source and can regenerate them; changing voices or versions can change timing.
