import assert from 'node:assert/strict'
import test from 'node:test'
import tickets from '../examples/ticket-triage.json' with { type: 'json' }
import { startAdminApi } from './server.mjs'

function annotationUrl(origin, id, action) {
  return `${origin}/api/projects/${id}/annotations/${action}`
}

async function download(origin, id, format) {
  const query = format ? '?format=' + format : ''
  const response = await fetch(annotationUrl(origin, id, 'export') + query, { headers: { 'X-User-Id': 'alex' } })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const lines = format === 'jsonl'
  const mime = response.headers.get('content-type').split(';')[0]
  assert.equal(mime, lines ? 'application/x-ndjson' : 'application/json')
  const attachment = response.headers.get('content-disposition')
  assert.match(attachment, /^attachment;/i)
  assert.equal(attachment.match(/filename="?([^";]+)"?/i)?.[1], id + '-approved.' + (format ?? 'json'))
  if (!lines) return response.json()
  const text = await response.text()
  if (!text) return []
  return text.replace(/\n$/, '').split('\n').map(line => JSON.parse(line))
}

test('only project admins can preview and download approved annotations', async t => {
  const { api, origin } = await startAdminApi(t)
  for (const action of ['preview', 'export']) {
    const url = annotationUrl(origin, 'response-quality', action)
    for (const user of ['maya', 'jordan']) {
      const response = await fetch(url, { headers: { 'X-User-Id': user } })
      assert.equal(response.status, 403)
      assert.equal(response.headers.get('content-disposition'), null)
    }
    assert.equal((await fetch(url)).status, 401)
  }
  await api('/projects/response-quality/annotations/export?format=csv', undefined, 422)
  await api('/projects/response-quality/annotations/export?expectedCount=-1', undefined, 422)
})

test('a new approval after preview requires confirmation before sending an attachment', async t => {
  const { api, origin } = await startAdminApi(t)
  const path = '/projects/response-quality'
  const preview = await api(path + '/annotations/preview')
  const { tasks } = await api(path)
  const pending = tasks.find(task => task.status === 'submitted')
  const decision = await fetch(`${origin}/api${path}/tasks/${pending.id}/review`, {
    method: 'POST', headers: { 'X-User-Id': 'jordan', 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedAttempt: 1, decision: 'pass', comment: 'Approved in another tab' }),
  })
  assert.equal(decision.status, 200)
  const stale = await fetch(`${origin}/api${path}/annotations/export?format=jsonl&expectedCount=${preview.count}`, {
    headers: { 'X-User-Id': 'alex' },
  })
  assert.equal(stale.status, 409)
  assert.equal(stale.headers.get('content-disposition'), null)
  assert.match((await stale.json()).error, /updated preview/)
  const current = await api(path + '/annotations/preview')
  assert.equal(current.count, preview.count + 1)
  assert.equal(current.first.taskId, pending.id)
  const rows = await api(path + '/annotations/export?expectedCount=' + current.count)
  assert.equal(rows.length, current.count)
  assert.deepEqual(rows[0], current.first)
})

test('a project with no datasets downloads an empty array or an empty JSONL file', async t => {
  const { api, origin } = await startAdminApi(t)
  const { items, ...project } = tickets
  await api('/projects', { project })
  assert.deepEqual(await api('/projects/' + project.id + '/annotations/preview'), { count: 0, first: null })
  assert.deepEqual(await download(origin, project.id), [])
  assert.deepEqual(await download(origin, project.id, 'jsonl'), [])
})

test('each demo exports only the passed task, preserving its original annotation and source', async t => {
  const { api, origin } = await startAdminApi(t)
  for (const projectId of ['sat-layout', 'voice-notes', 'response-quality']) {
    const { project, tasks, datasets } = await api('/projects/' + projectId)
    const task = tasks.find(task => task.status === 'passed')
    const { annotation, review } = task.attempts[0]
    const expected = [{
      projectId, taskId: task.id, taskNumber: task.number, title: task.title,
      modality: project.modality, source: task.source, annotation,
      dataset: { id: datasets[0].datasetId, version: 1, rowIndex: task.number - 1 },
      review: {
        mode: 'simple', decision: 'pass', recommendation: null,
        overridden: false, attempt: 1, reviewedAt: review.reviewedAt,
      },
    }]
    assert.deepEqual(await download(origin, projectId), expected)
    assert.deepEqual(await download(origin, projectId, 'jsonl'), expected)
  }
})

test('structured exports retain final decisions and omit drafts, rejected attempts and private review details', async t => {
  const { api, origin } = await startAdminApi(t)
  const { items, ...project } = tickets
  const dataset = [{ title: '重复扣款', source: '支付记录\n"billed twice" — €20\u2028Next line\u2029Next paragraph' }, ...items]
  const path = '/projects/' + project.id
  await api('/projects', { project, dataset })
  const { tasks, datasets } = await api(path)
  async function post(task, user, action, body) {
    const response = await fetch(`${origin}/api${path}/tasks/${task.id}/${action}`, {
      method: 'POST', headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.deepEqual(await response.json(), { ok: true })
  }
  for (const task of tasks) await post(task, 'alex', 'assign', { workerId: 'maya' })
  await post(tasks[2], 'maya', 'draft', { annotation: { evidence: 'Private draft' } })
  await post(tasks[0], 'maya', 'submit', { annotation: { team: 'Account', evidence: 'Rejected evidence' } })
  const results = [{ mark: 'pass' }, { mark: 'fail', note: 'Reviewer note' }]
  await post(tasks[0], 'jordan', 'review', { decision: 'fail', expectedAttempt: 1, comment: 'Rework comment', results })
  const annotation = { team: 'Billing', evidence: '支付记录\n"billed twice"' }
  await post(tasks[0], 'maya', 'submit', { annotation })
  assert.deepEqual(await download(origin, project.id, 'json'), [])
  assert.deepEqual(await download(origin, project.id, 'jsonl'), [])

  await post(tasks[0], 'jordan', 'review', {
    decision: 'pass', expectedAttempt: 2, comment: 'Approval comment', results, overrideReason: 'Private justification',
  })
  const other = { team: 'Billing', evidence: 'billed twice' }
  await post(tasks[1], 'maya', 'submit', { annotation: other })
  await post(tasks[1], 'jordan', 'review', {
    decision: 'pass', expectedAttempt: 1, comment: 'Confirmed', results: [{ mark: 'pass' }, { mark: 'na' }],
  })

  const approved = (await api(path)).tasks
  const expected = [
    { annotation, recommendation: 'fail', overridden: true, attempt: 2 },
    { annotation: other, recommendation: 'pass', overridden: false, attempt: 1 },
  ].map(({ annotation, ...review }, index) => ({
    projectId: project.id, taskId: tasks[index].id, taskNumber: index + 1,
    ...dataset[index], modality: project.modality, annotation,
    dataset: { id: datasets[0].datasetId, version: 1, rowIndex: index },
    review: {
      mode: 'structured', decision: 'pass', ...review,
      reviewedAt: approved[index].attempts.at(-1).review.reviewedAt,
    },
  }))
  assert.deepEqual(await api(path + '/annotations/preview'), { count: 2, first: expected[0] })
  assert.deepEqual(await download(origin, project.id, 'json'), expected)
  assert.deepEqual(await download(origin, project.id, 'jsonl'), expected)
  assert.deepEqual(await api(path + '/export'), { ...project, items: [] })
  assert.deepEqual(await api(path + '/export?items=true'), { ...project, items: dataset })
})
