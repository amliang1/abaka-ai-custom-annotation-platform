import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { originalIndices, selectRows } from '../shared/duplicates.ts'
import { parseProject } from '../shared/projects.ts'
import { startAdminApi } from './server.mjs'

const projectPath = '/projects/response-quality'
const itemsPath = projectPath + '/items'
const config = { modality: 'text' }
const row = (source, title = source) => ({ title, source })
const versionPath = ref => `/datasets/${ref.datasetId}/versions/${ref.version}`

test('the preview promotes the next copy and the override preserves manual exclusions', () => {
  const rows = [row('A'), row('B'), row('A'), row('A')]
  const options = { existing: [row('B')], excluded: new Set([0]) }
  const preview = selectRows(config, rows, options)
  assert.deepEqual(preview.indices, [2])
  assert.deepEqual([...preview.duplicates], [[1, 'project'], [3, 2]])
  const repeat = selectRows(config, rows, { ...options, includeDuplicates: true })
  assert.deepEqual(repeat.indices, [1, 2, 3])
  assert.deepEqual(originalIndices(repeat.indices, rows.length, [4, 5, 8, 10]), [5, 8, 10])
})

test('a project file cannot mask an invalid source row behind a duplicate', () => {
  const draft = JSON.parse(readFileSync('examples/ticket-triage.json', 'utf8'))
  draft.items = [row('A'), row('A', '  ')]
  assert.throws(() => parseProject(draft, 'draft'), error => error.issues[0].path.join('.') === 'items.1.title')
})

test('new projects keep the first title for identical sources and preserve case and whitespace', async t => {
  const { api } = await startAdminApi(t)
  const project = { ...(await api(projectPath)).project, id: 'exact-text' }
  const dataset = [row('Sample', 'First'), row('Sample', 'Again'), row('sample'), row('Sample ', 'Space')]
  assert.deepEqual(await api('/projects', { project, dataset }), { id: project.id })
  const { tasks, datasets } = await api('/projects/' + project.id)
  const expected = [dataset[0], dataset[2], dataset[3]]
  assert.deepEqual(tasks.map(({ title, source }) => ({ title, source })), expected)
  assert.deepEqual((await api(versionPath(datasets[0]))).items, expected)
})

test('an all-skipped import leaves every task status, pin and dataset intact unless explicitly repeated', async t => {
  const { api } = await startAdminApi(t)
  const before = await api(projectPath)
  const library = await api('/datasets')
  const dataset = before.tasks.map(task => row(task.source, 'Renamed'))
  await api(itemsPath, { dataset, includeDuplicates: 'yes' }, 422)
  await api(itemsPath, { dataset: [row('New'), row('New', ' ')] }, 422)
  assert.deepEqual(await api(itemsPath, { dataset }), { ok: true, created: 0, skipped: dataset.length })
  assert.deepEqual(await api(projectPath), before)
  assert.deepEqual(await api('/datasets'), library)
  const result = await api(itemsPath, { dataset: [dataset[0], dataset[0]], includeDuplicates: 'true' })
  assert.deepEqual(result, { ok: true, created: 2, skipped: 0 })
  const after = await api(projectPath)
  assert.deepEqual(after.tasks.slice(0, before.tasks.length), before.tasks)
  assert.equal(after.tasks.length, before.tasks.length + 2)
  assert.ok(after.tasks.slice(-2).every(task => task.status === 'unassigned' && !task.attempts.length))
})

test('simultaneous imports of one source create a single task, pin and library entry', async t => {
  const { api } = await startAdminApi(t)
  const before = await api(projectPath)
  const library = await api('/datasets')
  const add = () => api(itemsPath, { dataset: [row('Concurrent import')] })
  const results = await Promise.all([add(), add()])
  assert.deepEqual(results.toSorted((a, b) => a.created - b.created), [
    { ok: true, created: 0, skipped: 1 }, { ok: true, created: 1, skipped: 0 },
  ])
  const after = await api(projectPath)
  assert.equal(after.tasks.length, before.tasks.length + 1)
  assert.equal(after.datasets.length, before.datasets.length + 1)
  assert.equal((await api('/datasets')).length, library.length + 1)
})

test('each library version filters within itself and can explicitly retain repeated rows', async t => {
  const { api } = await startAdminApi(t)
  const dataset = [row('A'), row('A', 'Second'), row('B')]
  const first = await api('/datasets', { config, dataset, datasetName: 'First' })
  const second = await api('/datasets', { config, dataset, base: first })
  const third = await api('/datasets', { config, dataset, base: second, includeDuplicates: 'true' })
  assert.deepEqual((await api(versionPath(first))).items, [dataset[0], dataset[2]])
  assert.deepEqual((await api(versionPath(second))).items, [dataset[0], dataset[2]])
  assert.deepEqual((await api(versionPath(third))).items, dataset)
})

test('filtered library selections pin original indices and can be reused in another project', async t => {
  const { api } = await startAdminApi(t)
  const { project, tasks } = await api(projectPath)
  const dataset = [row('A'), row(tasks[0].source), row('A', 'Selected'), row('A', 'Repeat'), row('B')]
  const ref = await api('/datasets', { config, dataset, datasetName: 'Mixed', includeDuplicates: 'true' })
  const library = await api('/datasets')
  const selection = { ...ref, indices: [1, 2, 3, 4] }
  assert.deepEqual(await api(itemsPath, { library: selection }), { ok: true, created: 2, skipped: 2 })
  const updated = await api(projectPath)
  assert.deepEqual(updated.tasks.slice(-2).map(task => task.title), ['Selected', 'B'])
  const pin = updated.datasets.at(-1)
  assert.deepEqual(pin.indices, [2, 4])
  assert.equal(pin.datasetId, ref.datasetId)
  assert.equal(pin.firstTask, tasks.length + 1)
  assert.equal(pin.count, 2)
  assert.deepEqual(await api(itemsPath, { library: selection }), { ok: true, created: 0, skipped: 4 })
  assert.deepEqual(await api(projectPath), updated)
  const repeat = await api(itemsPath, { library: selection, includeDuplicates: 'true' })
  assert.deepEqual(repeat, { ok: true, created: 4, skipped: 0 })
  assert.deepEqual((await api(projectPath)).datasets.at(-1).indices, selection.indices)
  await api('/projects', { project: { ...project, id: 'reuse' }, library: ref })
  const copy = await api('/projects/reuse')
  assert.deepEqual(copy.datasets[0].indices, [0, 1, 4])
  assert.deepEqual(copy.tasks.map(task => task.source), ['A', tasks[0].source, 'B'])
  assert.deepEqual(await api('/datasets'), library)
})
