import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import type { Annotation, Decision, Item, ProjectDefinition, ProjectFile, Role, SeedItem, Task } from '../shared/types.ts'
import { check } from './errors.ts'

export function assign(task: Task, workerId: string) {
  check(task.status === 'unassigned', 409, 'Only unassigned tasks can be assigned.')
  task.workerId = workerId
  task.status = 'assigned'
}

export function submit(task: Task, userId: string, annotation: Annotation) {
  check(task.workerId === userId, 403, 'This task is not assigned to you.')
  check(task.status === 'assigned' || task.status === 'rework', 409, 'This task is not open for submission.')
  task.attempts.push({ annotation, submittedAt: new Date().toISOString(), review: null })
  task.status = 'submitted'
}

export function review(task: Task, reviewerId: string, decision: Decision, comment: string) {
  const attempt = task.attempts.at(-1)
  check(task.status === 'submitted' && attempt?.review === null, 409, 'This task is not awaiting review.')
  attempt.review = { reviewerId, decision, comment, reviewedAt: new Date().toISOString() }
  task.status = decision === 'pass' ? 'passed' : 'rework'
}

function decode(row: Record<string, SQLOutputValue>): Task {
  const { attempts, ...task } = row as Omit<Task, 'attempts'> & { attempts: string }
  return { ...task, attempts: JSON.parse(attempts) }
}

export function openStore(files: Map<string, ProjectFile>) {
  const path = process.env.DB_PATH ?? 'data/relay.sqlite'
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY) STRICT;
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

  function write(operation: () => void) {
    db.exec('BEGIN IMMEDIATE')
    try {
      operation()
      db.exec('COMMIT')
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
        if (seed.review) review(task, reviewerId, seed.review.decision, seed.review.comment)
      }
      insertTask.run(task.id, projectId, task.number, title, source, task.workerId, task.status, JSON.stringify(task.attempts))
    }
  }

  const projects = new Map<string, ProjectDefinition>()
  write(() => {
    for (const { items, ...project } of files.values()) {
      projects.set(project.id, project)
      const created = db.prepare('INSERT INTO projects (id) VALUES (?) ON CONFLICT DO NOTHING').run(project.id)
      if (created.changes) {
        const reviewer = Object.keys(project.members).find(id => project.members[id] === 'reviewer')
        insert(project.id, items, reviewer)
      }
    }
  })

  const select = 'SELECT id, number, title, source, workerId, status, attempts FROM tasks WHERE projectId = ?'
  return {
    projects,
    tasks(projectId: string, role: Role, userId: string): Task[] {
      const scope = { admin: '', worker: ' AND workerId = ?', reviewer: " AND status = 'submitted'" }[role]
      const params = role === 'worker' ? [projectId, userId] : [projectId]
      return db.prepare(`${select}${scope} ORDER BY number`).all(...params).map(decode)
    },
    importItems(projectId: string, items: Item[]) {
      write(() => insert(projectId, items))
    },
    update(projectId: string, taskId: string, change: (task: Task) => void) {
      write(() => {
        const row = db.prepare(`${select} AND id = ?`).get(projectId, taskId)
        check(row, 404, 'Task not found in this project.')
        const task = decode(row)
        change(task)
        db.prepare('UPDATE tasks SET workerId = ?, status = ?, attempts = ? WHERE projectId = ? AND id = ?')
          .run(task.workerId, task.status, JSON.stringify(task.attempts), projectId, taskId)
      })
    },
  }
}
