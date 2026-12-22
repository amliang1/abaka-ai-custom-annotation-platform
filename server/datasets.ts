import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { maxItems, sourceType } from '../shared/imports.ts'
import { projectPage, sameDocument } from '../shared/duplicates.ts'
import { itemSchema } from '../shared/projects.ts'
import type { DatasetPin, DatasetRef, DatasetSelection, DatasetSummary, DatasetVersion, Item, ProjectDefinition, SourceConfig } from '../shared/types.ts'
import { check } from './errors.ts'
import { bundledMedia } from './bundledMedia.ts'

export type Sources = SourceConfig & { items: Item[] }

function summary(row: Record<string, SQLOutputValue>): DatasetSummary {
  return {
    datasetId: String(row.datasetId), version: Number(row.version), name: String(row.name),
    modality: row.modality as DatasetSummary['modality'], pdf: row.pdf ? JSON.parse(String(row.pdf)) : undefined,
    count: Number(row.count), createdAt: String(row.createdAt),
  }
}

export function datasetStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS datasets (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, modality TEXT NOT NULL,
      admins TEXT NOT NULL CHECK (json_type(admins) = 'array')
    ) STRICT;
    CREATE TABLE IF NOT EXISTS dataset_versions (
      datasetId TEXT NOT NULL REFERENCES datasets(id), version INTEGER NOT NULL CHECK (version > 0),
      pdf TEXT CHECK (pdf IS NULL OR json_valid(pdf)),
      items TEXT NOT NULL CHECK (json_type(items) = 'array' AND json_array_length(items) > 0),
      createdAt TEXT NOT NULL, PRIMARY KEY (datasetId, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS dataset_pins (
      projectId TEXT NOT NULL REFERENCES projects(id), firstTask INTEGER NOT NULL,
      count INTEGER NOT NULL CHECK (count > 0), datasetId TEXT NOT NULL, version INTEGER NOT NULL,
      indices TEXT CHECK (indices IS NULL OR json_array_length(indices) = count),
      PRIMARY KEY (projectId, firstTask), FOREIGN KEY (datasetId, version) REFERENCES dataset_versions(datasetId, version)
    ) STRICT;
  `)
  for (const table of ['datasets', 'dataset_versions', 'dataset_pins']) {
    for (const action of ['UPDATE', 'DELETE']) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS immutable_${table}_${action} BEFORE ${action} ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Dataset versions and project pins are immutable.'); END;`)
    }
  }

  const access = 'EXISTS (SELECT 1 FROM json_each(datasets.admins) WHERE value = ?)'
  const fields = 'datasetId, version, name, modality, pdf, json_array_length(items) AS count, createdAt'
  const versions = `FROM dataset_versions JOIN datasets ON datasets.id = datasetId WHERE ${access}`

  function list(userId: string) {
    return db.prepare(`SELECT ${fields} ${versions} ORDER BY createdAt DESC, dataset_versions.rowid DESC`).all(userId).map(summary)
  }

  function get(userId: string, ref: DatasetRef): DatasetVersion {
    const row = db.prepare(`SELECT ${fields}, items ${versions} AND datasetId = ? AND version = ?`).get(userId, ref.datasetId, ref.version)
    check(row, 404, 'Dataset version not found or not available to you.')
    return { ...summary(row), items: JSON.parse(String(row.items)) }
  }

  function save(ref: DatasetRef, { pdf, items }: Sources) {
    const document = pdf ? JSON.stringify({ file: pdf.file, pages: pdf.pages }) : null
    const rows = items.map(({ title, source }) => ({ title, source }))
    db.prepare('INSERT INTO dataset_versions (datasetId, version, pdf, items, createdAt) VALUES (?, ?, ?, ?, ?)')
      .run(ref.datasetId, ref.version, document, JSON.stringify(rows), new Date().toISOString())
    return ref
  }

  function create(name: string, admins: string[], sources: Sources) {
    const datasetId = randomUUID()
    db.prepare('INSERT INTO datasets (id, name, modality, admins) VALUES (?, ?, ?, ?)')
      .run(datasetId, name, sources.modality, JSON.stringify(admins))
    return save({ datasetId, version: 1 }, sources)
  }

  function publish(userId: string, base: DatasetRef, sources: Sources) {
    const latest = db.prepare(`SELECT ${fields} ${versions} AND datasetId = ? ORDER BY version DESC LIMIT 1`).get(userId, base.datasetId)
    check(latest, 404, 'Dataset not found or not available to you.')
    check(latest.version === base.version, 409, 'A newer version is available. Reopen the library before publishing.')
    check(sourceType(summary(latest)) === sourceType(sources), 422, 'New versions must keep the dataset source type.')
    return save({ datasetId: base.datasetId, version: base.version + 1 }, sources)
  }

  function select(userId: string, ref: DatasetSelection, project: ProjectDefinition) {
    const dataset = get(userId, ref)
    check(sourceType(dataset) === sourceType(project) && (!project.pdf || (dataset.pdf &&
      sameDocument(project.pdf.file, dataset.pdf.file, bundledMedia))), 422, 'Choose a matching source type and PDF document.')
    const rows = ref.indices ? ref.indices.map(index => dataset.items[index]) : dataset.items
    check(rows.length <= maxItems, 422, `Select at most ${maxItems} items at a time.`)
    const schema = itemSchema(project)
    return rows.map(row => {
      check(row, 422, 'Selected row outside the dataset.')
      return schema.parse(project.pdf ? projectPage(row, project.pdf.file) : row)
    })
  }

  function pin(project: ProjectDefinition, firstTask: number, items: Item[], ref?: DatasetSelection, name?: string) {
    if (!items.length) return
    const admins = Object.keys(project.members).filter(id => project.members[id] === 'admin')
    const fallback = firstTask === 1 ? project.name : `${project.name} · ${items[0].title}`
    const { datasetId, version } = ref ?? create(name ?? fallback, admins, { ...project, items })
    db.prepare('INSERT INTO dataset_pins (projectId, firstTask, count, datasetId, version, indices) VALUES (?, ?, ?, ?, ?, ?)')
      .run(project.id, firstTask, items.length, datasetId, version, ref?.indices ? JSON.stringify(ref.indices) : null)
  }

  function pins(projectId: string, userId: string): DatasetPin[] {
    const rows = db.prepare(`SELECT name, datasetId, version, firstTask, count, indices, ${access} AS canReuse
      FROM dataset_pins JOIN datasets ON datasets.id = datasetId WHERE projectId = ? ORDER BY firstTask`).all(userId, projectId)
    return rows.map(row => ({
      datasetId: String(row.datasetId), version: Number(row.version), name: String(row.name), count: Number(row.count),
      firstTask: Number(row.firstTask), canReuse: !!row.canReuse, indices: row.indices ? JSON.parse(String(row.indices)) : undefined,
    }))
  }

  return { list, get, create, publish, select, pin, pins }
}
