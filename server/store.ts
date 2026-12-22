import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { originalIndices, selectRows } from '../shared/duplicates.ts'
import type { ReviewRequest } from '../shared/projects.ts'
import { draftRevision, recommendReview } from '../shared/validation.ts'
import type { Annotation, Item, ProjectDefinition, ProjectFile, Role, SeedItem, Task } from '../shared/types.ts'
import { datasetStore, type Sources } from './datasets.ts'
import { approvedAnnotations } from './annotations.ts'
import type { readImport, readPublication, Upload } from './imports.ts'
import { check } from './errors.ts'
import { loadSeeds } from './projects.ts'
import { bundledMedia } from './bundledMedia.ts'

export function assign(task: Task, workerId: string) {
  check(task.status === 'unassigned', 409, 'Only unassigned tasks can be assigned.')
  task.workerId = workerId
  task.status = 'assigned'
}

type EditVersion = { attempts: number; draft: number }

function checkEditable(task: Task, userId: string, expected?: EditVersion) {
  check(task.workerId === userId, 403, 'This task is not assigned to you.')
  if (expected) {
    check(expected.attempts === task.attempts.length && expected.draft === draftRevision(task), 409,
      'A newer draft or submission exists. Your changes are still here. Refresh to load the latest work.')
  }
  check(task.status === 'assigned' || task.status === 'rework', 409, 'This task is not open for editing.')
}

export function saveDraft(task: Task, userId: string, annotation: Annotation, expected?: EditVersion) {
  checkEditable(task, userId, expected)
  task.draft = { annotation, savedAt: new Date().toISOString(), revision: draftRevision(task) + 1 }
}

export function submit(task: Task, userId: string, annotation: Annotation, expected?: EditVersion) {
  checkEditable(task, userId, expected)
  task.attempts.push({ annotation, submittedAt: new Date().toISOString(), review: null })
  delete task.draft
  task.status = 'submitted'
}

export function review(task: Task, reviewerId: string, { expectedAttempt, ...input }: ReviewRequest) {
  const attempt = task.attempts.at(-1)
  check(task.status === 'submitted' && attempt?.review === null, 409, 'This task is no longer awaiting review.')
  // A returned task can be submitted again while the first review is still open in another tab.
  check(task.attempts.length === expectedAttempt, 409, 'The submission has changed. Inspect the latest version before deciding.')
  attempt.review = { ...input, reviewerId, reviewedAt: new Date().toISOString() }
  if (input.results) attempt.review.recommendation = recommendReview(input.results)
  task.status = input.decision === 'pass' ? 'passed' : 'rework'
}

function decode(row: Record<string, SQLOutputValue>): Task {
  const { attempts, draft, ...task } = row as Omit<Task, 'attempts' | 'draft'> & { attempts: string; draft?: string | null }
  return { ...task, attempts: JSON.parse(attempts), draft: draft ? JSON.parse(draft) : undefined }
}

function decodeProject(row: Record<string, SQLOutputValue>): ProjectDefinition {
  return JSON.parse(row.definition as string)
}

export function openStore() {
  const path = process.env.DB_PATH ?? 'data/relay.sqlite'
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      definition TEXT NOT NULL CHECK (json_valid(definition) AND json_extract(definition, '$.id') = id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS uploads (
      path TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL,
      pages INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL REFERENCES projects(id),
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      source TEXT NOT NULL,
      workerId TEXT,
      status TEXT NOT NULL,
      attempts TEXT NOT NULL CHECK (json_valid(attempts)),
      UNIQUE (projectId, number)
    ) STRICT;
  `)

  function write<Result>(operation: () => Result) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function insert(projectId: string, items: SeedItem[], reviewerId?: string) {
    const last = db.prepare('SELECT max(number) AS last FROM tasks WHERE projectId = ?').get(projectId)
    let number = Number(last?.last ?? 0)
    const insertTask = db.prepare(`INSERT INTO tasks (id, projectId, number, title, source, workerId, status, attempts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const { title, source, seed } of items) {
      const task: Task = {
        id: randomUUID(), number: ++number, title, source, workerId: null, status: 'unassigned', attempts: [],
      }
      if (seed && reviewerId) {
        assign(task, seed.workerId)
        if (seed.annotation) submit(task, seed.workerId, seed.annotation)
        if (seed.review) review(task, reviewerId, { ...seed.review, expectedAttempt: task.attempts.length })
      }
      insertTask.run(task.id, projectId, task.number, title, source, task.workerId, task.status, JSON.stringify(task.attempts))
    }
    return number - items.length + 1
  }

  function createProject({ items, ...project }: ProjectFile) {
    const created = db.prepare('INSERT INTO projects (id, definition) VALUES (?, ?) ON CONFLICT(id) DO NOTHING')
      .run(project.id, JSON.stringify(project))
    check(created.changes, 409, 'This project ID already exists. Choose a new ID to create a separate project.')
    const reviewer = Object.keys(project.members).find(id => project.members[id] === 'reviewer')
    return insert(project.id, items, reviewer)
  }

  function saveUploads(file: Sources, uploads: Upload[], retained: Item[]) {
    if (file.modality === 'text') return
    const paths = new Set(file.pdf ? [file.pdf.file] : file.items.map(item => item.source))
    const needed = new Set(file.pdf && (!file.items.length || retained.length) ? [file.pdf.file] : retained.map(item => item.source))
    const save = db.prepare('INSERT INTO uploads (path, mime, bytes, pages) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO NOTHING')
    for (const upload of uploads) {
      check(paths.has(upload.path), 422, 'An uploaded file is not referenced by this import.')
      if (!needed.has(upload.path)) continue
      save.run(upload.path, upload.mime, upload.bytes, upload.pages ?? null)
    }
    const lookup = db.prepare('SELECT mime, pages FROM uploads WHERE path = ?')
    for (const path of needed) {
      if (!path.startsWith('/uploads/')) continue
      const media = lookup.get(path)
      check(media, 422, 'This dataset references missing media. Upload the original files to this database first.')
      if (file.pdf) {
        check(media.mime === 'application/pdf' && file.pdf.pages.every(page => page <= Number(media.pages)), 422, 'Page outside the uploaded PDF.')
      } else {
        check(String(media.mime).startsWith(`${file.modality}/`), 422, `Expected ${file.modality} media.`)
      }
    }
  }

  function sources(projectId: string) {
    return db.prepare('SELECT title, source FROM tasks WHERE projectId = ? ORDER BY number').all(projectId) as unknown as Item[]
  }

  const datasets = write(() => {
    if (!db.prepare('PRAGMA table_info(tasks)').all().some(column => column.name === 'draft')) {
      db.exec('ALTER TABLE tasks ADD COLUMN draft TEXT CHECK (draft IS NULL OR json_valid(draft))')
    }
    const columns = db.prepare('PRAGMA table_info(projects)').all()
    if (!columns.some(column => column.name === 'definition')) {
      const seeds = loadSeeds()
      db.exec('ALTER TABLE projects ADD COLUMN definition TEXT CHECK (definition IS NULL OR json_valid(definition))')
      const backfill = db.prepare('UPDATE projects SET definition = ? WHERE id = ?')
      for (const row of db.prepare('SELECT id FROM projects').all()) {
        const file = seeds.get(String(row.id))
        if (!file) throw new Error(`Restore the v1 definition for ${row.id} in projects/ before migrating.`)
        const { items, ...project } = file
        backfill.run(JSON.stringify(project), project.id)
      }
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS immutable_project_definition
      BEFORE UPDATE OF id, definition ON projects
      WHEN NEW.id IS NOT OLD.id OR NEW.definition IS NOT OLD.definition
      BEGIN
        SELECT RAISE(ABORT, 'Project definitions are immutable. Duplicate the project instead.');
      END;
    `)
    if (!db.prepare('SELECT 1 FROM projects LIMIT 1').get()) {
      for (const project of loadSeeds().values()) createProject(project)
    }
    const library = datasetStore(db)
    const unlinked = db.prepare(`SELECT definition FROM projects
      WHERE EXISTS (SELECT 1 FROM tasks WHERE projectId = projects.id)
      AND NOT EXISTS (SELECT 1 FROM dataset_pins WHERE projectId = projects.id)`).all()
    for (const project of unlinked.map(decodeProject)) library.pin(project, 1, sources(project.id))
    return library
  })

  const select = (includeDraft: boolean) => `SELECT id, number, title, source, workerId, status, attempts${includeDraft ? ', draft' : ''} FROM tasks WHERE projectId = ?`
  return {
    projects() {
      return db.prepare('SELECT definition FROM projects ORDER BY rowid').all().map(decodeProject)
    },
    project(projectId: string) {
      const row = db.prepare('SELECT definition FROM projects WHERE id = ?').get(projectId)
      return row && decodeProject(row)
    },
    listDatasets: datasets.list,
    dataset: datasets.get,
    pins: datasets.pins,
    approved(project: ProjectDefinition, userId: string) {
      return approvedAnnotations(db, project, datasets.pins(project.id, userId))
    },
    publishDataset(userId: string, input: Awaited<ReturnType<typeof readPublication>>) {
      return write(() => {
        const { file, uploads, includeDuplicates } = input
        const { items } = selectRows(file, file.items, { includeDuplicates, mediaAliases: bundledMedia })
        saveUploads(file, uploads, items)
        const version = { ...file, items }
        return input.base ? datasets.publish(userId, input.base, version) : datasets.create(input.name, [userId], version)
      })
    },
    importSources(userId: string, input: Awaited<ReturnType<typeof readImport>>, action: 'create' | 'append') {
      return write(() => {
        const { file, uploads, library, name, includeDuplicates } = input
        const rows = library ? datasets.select(userId, library, file) : file.items
        // Read current sources after BEGIN IMMEDIATE so concurrent imports cannot both win.
        const existing = action === 'append' && !includeDuplicates ? sources(file.id) : []
        const { items, indices } = selectRows(file, rows, { existing, includeDuplicates, mediaAliases: bundledMedia })
        const pin = library && { ...library, indices: originalIndices(indices, rows.length, library.indices) }
        saveUploads({ ...file, items: rows }, uploads, items)
        const firstTask = action === 'create' ? createProject({ ...file, items }) : insert(file.id, items)
        datasets.pin(file, firstTask, items, pin, name)
        return { created: items.length, skipped: rows.length - items.length }
      })
    },
    mediaInfo(path: string) {
      return db.prepare('SELECT mime, length(bytes) AS size FROM uploads WHERE path = ?').get(path)
    },
    mediaBytes(path: string, start: number, length: number) {
      return db.prepare('SELECT substr(bytes, ?, ?) AS chunk FROM uploads WHERE path = ?').get(start + 1, length, path)!.chunk as Uint8Array
    },
    sources,
    tasks(projectId: string, role: Role, userId: string): Task[] {
      const scope = { admin: '', worker: ' AND workerId = ?', reviewer: " AND status = 'submitted'" }[role]
      const params = role === 'worker' ? [projectId, userId] : [projectId]
      return db.prepare(`${select(role === 'worker')}${scope} ORDER BY number`).all(...params).map(decode)
    },
    update(projectId: string, taskId: string, change: (task: Task) => void) {
      write(() => {
        const row = db.prepare(`${select(true)} AND id = ?`).get(projectId, taskId)
        check(row, 404, 'Task not found in this project.')
        const task = decode(row)
        change(task)
        db.prepare('UPDATE tasks SET workerId = ?, status = ?, attempts = ?, draft = ? WHERE projectId = ? AND id = ?')
          .run(task.workerId, task.status, JSON.stringify(task.attempts), task.draft ? JSON.stringify(task.draft) : null, projectId, taskId)
      })
    },
  }
}
