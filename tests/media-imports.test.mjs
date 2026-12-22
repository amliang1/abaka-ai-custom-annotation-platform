import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mediaPath } from '../shared/imports.ts'
import { startAdminApi } from './server.mjs'

test('external media use exact URLs and the override does not bypass source validation', async t => {
  const { api } = await startAdminApi(t)
  const path = '/projects/voice-notes'
  const source = 'https://example.invalid/clip.wav'
  const first = { title: 'First', source }
  const other = { title: 'Second', source: source + '?version=2' }
  const dataset = [first, { title: 'Repeat', source }, other]
  const result = await api(path + '/items', { dataset, includeDuplicates: 'false' })
  assert.deepEqual(result, { ok: true, created: 2, skipped: 1 })
  const after = await api(path)
  assert.deepEqual(after.tasks.slice(-2).map(task => task.source), [source, other.source])
  await api(path + '/items', { dataset: [first, { ...other, source: 'bad' }], includeDuplicates: 'true' }, 422)
  assert.deepEqual(await api(path), after)
})

test('a renamed copy of bundled audio is stored only when explicitly included', async t => {
  const { api, origin } = await startAdminApi(t)
  const path = '/projects/voice-notes'
  const before = await api(path)
  const bundled = before.tasks[0].source
  const bytes = readFileSync('public' + bundled)
  const source = await mediaPath(bytes, 'wav')
  const media = new File([bytes], 'renamed.wav')
  const fields = { media, dataset: [{ title: media.name, source }] }
  assert.equal(before.mediaAliases[bundled], source)
  assert.deepEqual(await api(path + '/items', fields), { ok: true, created: 0, skipped: 1 })
  assert.deepEqual(await api(path), before)
  assert.equal((await fetch(origin + source, { method: 'HEAD' })).status, 404)

  const repeat = await api(path + '/items', { ...fields, includeDuplicates: 'true' })
  assert.deepEqual(repeat, { ok: true, created: 1, skipped: 0 })
  assert.equal((await api(path)).tasks.at(-1).source, source)
  assert.deepEqual(Buffer.from(await (await fetch(origin + source)).arrayBuffer()), bytes)
})

test('PDF imports distinguish pages, retain original row indices and reject a different document', async t => {
  const { api } = await startAdminApi(t)
  const path = '/projects/sat-layout'
  const { project, tasks } = await api(path)
  const { file, pages } = project.pdf
  const config = { modality: 'image', pdf: { file, pages } }
  const dataset = [{ page: 45 }, { page: 38 }, { page: 38, title: 'Renamed' }, { page: 39 }]
  const fields = { config, datasetName: 'Exam pages', dataset, includeDuplicates: 'true' }
  const library = await api('/datasets', fields)
  assert.deepEqual(await api(path + '/items', { library }), { ok: true, created: 2, skipped: 2 })
  const after = await api(path)
  assert.deepEqual(after.tasks.slice(tasks.length).map(task => task.source), [file + '#page=38', file + '#page=39'])
  assert.deepEqual(after.datasets.at(-1).indices, [1, 3])

  const other = await api('/datasets', {
    ...fields, config: { modality: 'image', pdf: { file: '/other.pdf', pages } },
  })
  await api(path + '/items', { library: other, includeDuplicates: 'true' }, 422)
  assert.deepEqual(await api(path), after)
})
