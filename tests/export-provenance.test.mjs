import assert from 'node:assert/strict'
import test from 'node:test'
import { startAdminApi } from './server.mjs'

const config = { modality: 'text' }
const rows = (...sources) => sources.map((source, index) => ({ title: `Source ${index}`, source }))

async function approve(origin, projectId, task) {
  const url = `${origin}/api/projects/${projectId}/tasks/${task.id}`
  async function post(user, action, body) {
    const response = await fetch(`${url}/${action}`, {
      method: 'POST', headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.equal(response.status, 200, (await response.json()).error ?? action)
  }
  await post('alex', 'assign', { workerId: 'maya' })
  await post('maya', 'submit', { annotation: { label: `${projectId}-${task.number}` } })
  await post('jordan', 'review', { expectedAttempt: 1, decision: 'pass', comment: 'Verified.' })
}

test('approved exports resolve original pinned rows across filtered imports, repeats and shared versions', async t => {
  const { api, origin } = await startAdminApi(t)
  const project = {
    ...config, id: 'provenance', name: 'Provenance', instructions: 'Label the source.',
    members: { alex: 'admin', maya: 'worker', jordan: 'reviewer' },
    fields: [{ type: 'text', id: 'label', label: 'Label', minLength: 1 }],
    review: { checks: ['Check the label.'] },
  }
  const path = '/projects/' + project.id
  await api('/projects', { project, dataset: rows('A') })
  const v1 = await api('/datasets', {
    config, datasetName: 'Letters', dataset: rows('Unused', 'A', 'B', 'B', 'C', 'D'), includeDuplicates: 'true',
  })
  const v2 = await api('/datasets', { config, base: v1, dataset: rows('E', 'F') })

  // A is already in the project and B occurs twice. The surviving v1 indices are 2, 4 and 5.
  await api(path + '/items', { library: { ...v1, indices: [1, 2, 3, 4, 5] } })
  await api(path + '/items', { dataset: rows('Unapproved batch') })
  await api(path + '/items', { library: v2 })
  await api(path + '/items', { library: { ...v1, indices: [2, 3] }, includeDuplicates: 'true' })
  const { tasks, datasets: [direct] } = await api(path)
  assert.deepEqual(tasks.map(task => task.source), ['A', 'B', 'C', 'D', 'Unapproved batch', 'E', 'F', 'B', 'B'])

  const expected = [[1, direct, 0], [2, v1, 2], [4, v1, 5], [7, v2, 1], [8, v1, 2], [9, v1, 3]]
  for (const [number] of expected.toReversed()) await approve(origin, project.id, tasks[number - 1])

  const copy = { ...project, id: 'independent', members: { ...project.members, sam: 'admin' } }
  await api('/projects', { project: copy, library: { ...v1, indices: [2] } })
  const [other] = (await api('/projects/' + copy.id)).tasks
  await approve(origin, copy.id, other)

  const exported = await api(path + '/annotations/export?format=json')
  assert.deepEqual(exported.map(row => row.taskNumber), expected.map(([number]) => number))
  for (const [index, [number, ref, rowIndex]] of expected.entries()) {
    const { id, title, source } = tasks[number - 1]
    assert.partialDeepStrictEqual(exported[index], {
      projectId: project.id, taskId: id, title, source, annotation: { label: `${project.id}-${number}` },
      dataset: { id: ref.datasetId, version: ref.version, rowIndex },
    })
  }
  const independent = await api('/projects/' + copy.id + '/annotations/export')
  assert.equal(independent.length, 1)
  assert.partialDeepStrictEqual(independent[0], {
    projectId: copy.id, taskId: other.id, dataset: exported[1].dataset, annotation: { label: 'independent-1' },
  })

  // Sam administers only the copy, with no access to the underlying library.
  const asSam = suffix => fetch(origin + '/api' + suffix, { headers: { 'X-User-Id': 'sam' } })
  assert.equal((await asSam(`/datasets/${v1.datasetId}/versions/1`)).status, 404)
  assert.equal((await asSam(path + '/annotations/export')).status, 403)
  assert.equal((await asSam(path + '/annotations/preview')).status, 403)
  const own = await asSam('/projects/' + copy.id + '/annotations/export')
  assert.equal(own.status, 200)
  assert.deepEqual(await own.json(), independent)
})
