import assert from 'node:assert/strict'
import test from 'node:test'
import { startServer } from './server.mjs'

async function setup(t) {
  const origin = await startServer(t)
  const url = origin + '/api/projects/response-quality'

  async function tasks() {
    const response = await fetch(url, { headers: { 'X-User-Id': 'alex' } })
    assert.equal(response.status, 200)
    return (await response.json()).tasks
  }
  const pending = (await tasks()).find(task => task.status === 'submitted')
  async function post(action, user, body) {
    const response = await fetch(`${url}/tasks/${pending.id}/${action}`, {
      method: 'POST', headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    await response.json()
    return response.status
  }
  return {
    current: async () => (await tasks()).find(task => task.id === pending.id),
    review: (expectedAttempt, decision) => post('review', 'jordan', { expectedAttempt, decision, comment: 'Checked the ordering.' }),
    submit: annotation => post('submit', pending.workerId, { annotation }),
  }
}

test('review requires a positive integer attempt number', async t => {
  const { current, review } = await setup(t)
  const before = await current()
  for (const value of [undefined, null, 0, -1, 1.5, '1']) {
    assert.equal(await review(value, 'pass'), 422, `expectedAttempt = ${JSON.stringify(value)}`)
  }
  assert.equal(await review(2, 'pass'), 409)
  assert.deepEqual(await current(), before)
})

test('a stale reviewer cannot approve or return a resubmission', async t => {
  const { current, review, submit } = await setup(t)
  assert.equal(await review(1, 'fail'), 200)
  const returned = await current()
  assert.equal(returned.status, 'rework')
  assert.equal(await review(1, 'pass'), 409)
  assert.deepEqual(await current(), returned)
  assert.equal(await submit({ ...returned.attempts[0].annotation, reason: 'Peach sorts before pear.' }), 200)
  const revised = await current()
  assert.equal(revised.status, 'submitted')
  assert.equal(revised.attempts.length, 2)
  assert.deepEqual(revised.attempts[0], returned.attempts[0])
  assert.equal(revised.attempts[1].review, null)
  for (const decision of ['pass', 'fail']) {
    assert.equal(await review(1, decision), 409)
    assert.deepEqual(await current(), revised)
  }
  assert.equal(await review(2, 'pass'), 200)
  const approved = await current()
  assert.equal(approved.status, 'passed')
  assert.equal(approved.attempts[1].review.decision, 'pass')
  assert.equal(await review(2, 'fail'), 409)
  assert.deepEqual(await current(), approved)
})

test('only one concurrent review can decide a pending submission', async t => {
  const { current, review } = await setup(t)
  const decisions = ['pass', 'fail']
  const statuses = await Promise.all(decisions.map(decision => review(1, decision)))
  assert.deepEqual(statuses.toSorted(), [200, 409])
  const task = await current()
  assert.equal(task.attempts[0].review.decision, decisions[statuses.indexOf(200)])
})
