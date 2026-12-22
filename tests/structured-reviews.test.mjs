import assert from 'node:assert/strict'
import test from 'node:test'
import tickets from '../examples/ticket-triage.json' with { type: 'json' }
import { parseProject } from '../shared/projects.ts'
import { recommendReview } from '../shared/validation.ts'
import { startAdminApi } from './server.mjs'

const pass = { mark: 'pass' }
const fail = { mark: 'fail' }
const na = { mark: 'na' }
const approval = { expectedAttempt: 1, decision: 'pass', comment: 'Correct routing.' }

test('practice and published reviews share the same rule for applicable criteria', () => {
  for (const results of [[], [{}, fail], [pass, { note: 'No mark yet' }], [na, na]]) {
    assert.equal(recommendReview(results), undefined)
  }
  for (const results of [[pass], [na, pass], [pass, na, pass]]) assert.equal(recommendReview(results), 'pass')
  for (const results of [[fail], [na, fail], [fail, na, pass], [pass, fail]]) assert.equal(recommendReview(results), 'fail')
})

test('review mode survives builder edits and seeded work must follow the published rubric', () => {
  for (const mode of ['draft', 'preview', 'import', 'seed']) {
    assert.equal(parseProject(tickets, mode).review.mode, 'structured')
    assert.throws(() => parseProject({ ...tickets, review: { ...tickets.review, mode: 'unrecognized' } }, mode))
  }
  const seed = {
    workerId: 'maya', annotation: { team: 'Billing', evidence: 'billed twice' },
    review: { decision: 'pass', comment: 'Accepted.', results: [pass, fail] },
  }
  const file = { ...tickets, items: [{ ...tickets.items[0], seed }] }
  assert.throws(() => parseProject(file, 'seed'), /overrideReason/)
  seed.review.overrideReason = 'The second criterion has an approved exception.'
  assert.deepEqual(parseProject(file, 'seed').items[0].seed.review, seed.review)
  assert.deepEqual(parseProject(file, 'import').items[0], tickets.items[0])
})

async function setup(t, settings = { mode: 'structured' }) {
  const { api, origin } = await startAdminApi(t)
  const { items, ...project } = tickets
  const review = { checks: project.review.checks, ...settings }
  const path = '/projects/' + project.id
  await api('/projects', { project: { ...project, review }, dataset: [items[0]] })
  async function current(user = 'alex') {
    const response = await fetch(origin + '/api' + path, { headers: { 'X-User-Id': user } })
    assert.equal(response.status, 200)
    return (await response.json()).tasks[0]
  }
  const { id } = await current()
  async function post(user, action, body, status = 200) {
    const response = await fetch(`${origin}/api${path}/tasks/${id}/${action}`, {
      method: 'POST', headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, result.error ?? JSON.stringify(body))
  }
  const submit = evidence => post('maya', 'submit', { annotation: { team: 'Billing', evidence } })
  await post('alex', 'assign', { workerId: 'maya' })
  await submit('duplicate payment')
  return {
    current, submit,
    decide: (body, status, user = 'jordan') => post(user, 'review', body, status),
    exported: () => api(path + '/export?items=true'),
  }
}

test('only a reviewer can submit a complete, applicable checklist with a comment', async t => {
  const { current, decide } = await setup(t)
  const pending = await current()
  const valid = { ...approval, results: [pass, na] }
  for (const user of ['alex', 'maya']) await decide(valid, 403, user)
  for (const results of [undefined, [], [pass], [pass, pass, pass], [pass, {}], [pass, { mark: 'skip' }], [na, na]]) {
    await decide({ ...approval, results }, 422)
  }
  for (const invalid of [
    { comment: ' ' }, { expectedAttempt: undefined }, { decision: undefined }, { results: [pass, { mark: 'pass', note: 2 }] },
    { recommendation: 'pass' }, { overrideReason: 'Unneeded' },
  ]) {
    await decide({ ...valid, ...invalid }, 422)
  }
  assert.deepEqual(await current(), pending)
})

test('ordered review results survive rework and remain out of project exports', async t => {
  const { current, decide, submit, exported } = await setup(t)
  const rejection = {
    expectedAttempt: 1, decision: 'fail', comment: ' Quote the original text. ',
    results: [pass, { mark: 'fail', note: ' Missing supporting phrase. ' }],
  }
  await decide(rejection)
  const returned = await current('maya')
  assert.equal(returned.status, 'rework')
  assert.equal(await current('jordan'), undefined)
  const first = returned.attempts[0].review
  assert.equal(first.reviewerId, 'jordan')
  assert.equal(first.decision, 'fail')
  assert.equal(first.recommendation, 'fail')
  assert.equal(first.comment, 'Quote the original text.')
  assert.deepEqual(first.results, [pass, { mark: 'fail', note: 'Missing supporting phrase.' }])
  assert.ok(!('overrideReason' in first))

  await submit('billed twice')
  const revised = await current('jordan')
  assert.deepEqual(revised.attempts[0], returned.attempts[0])
  await decide(rejection, 409)
  assert.deepEqual(await current('jordan'), revised)
  await decide({ ...approval, expectedAttempt: 2, results: [na, pass] })
  const done = await current()
  assert.equal(done.status, 'passed')
  assert.deepEqual(done.attempts[0], returned.attempts[0])
  assert.equal(done.attempts[1].review.recommendation, 'pass')
  assert.deepEqual(done.attempts[1].review.results, [na, pass])
  assert.deepEqual(await exported(), {
    ...tickets, review: { checks: tickets.review.checks, mode: 'structured' }, items: [tickets.items[0]],
  })
})

test('overrides in either direction require a reason and keep the calculated recommendation', async t => {
  const { current, decide, submit } = await setup(t)
  const sendBack = { ...approval, decision: 'fail', comment: 'Cite the exact wording.', results: [pass, na] }
  const accept = { ...approval, expectedAttempt: 2, results: [fail, pass] }
  for (const body of [sendBack, accept]) {
    await decide(body, 422)
    await decide({ ...body, overrideReason: '  ' }, 422)
    await decide({ ...body, overrideReason: '  Supervisor confirmed.  ' })
    const task = await current()
    const review = task.attempts.at(-1).review
    assert.equal(review.overrideReason, 'Supervisor confirmed.')
    assert.equal(review.decision, body.decision)
    assert.equal(review.recommendation, body.decision === 'pass' ? 'fail' : 'pass')
    assert.equal(task.status, body.decision === 'pass' ? 'passed' : 'rework')
    if (task.status === 'rework') await submit('billed twice')
  }
})

for (const settings of [{}, { mode: 'simple' }]) {
  test(`${settings.mode ?? 'legacy'} reviews accept only the original decision and comment`, async t => {
    const { current, decide } = await setup(t, settings)
    for (const extra of [{ results: [pass, pass] }, { overrideReason: 'Unneeded' }, { recommendation: 'pass' }]) {
      await decide({ ...approval, ...extra }, 422)
    }
    await decide(approval)
    const { review } = (await current()).attempts[0]
    assert.deepEqual(Object.keys(review).sort(), ['comment', 'decision', 'reviewedAt', 'reviewerId'])
    assert.equal(review.decision, 'pass')
  })
}
