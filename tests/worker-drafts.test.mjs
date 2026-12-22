import assert from 'node:assert/strict'
import test from 'node:test'
import { startServer } from './server.mjs'

async function workerTask(t) {
  const url = (await startServer(t)) + '/api/projects/response-quality'
  async function read(user = 'maya') {
    const response = await fetch(url, { headers: { 'X-User-Id': user } })
    assert.equal(response.status, 200)
    return (await response.json()).tasks.find(task => task.number === 1)
  }
  const original = await read()
  async function post(action, body, user = 'maya') {
    const response = await fetch(`${url}/tasks/${original.id}/${action}`, {
      method: 'POST', headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    await response.json()
    return response.status
  }
  return { read, original, post }
}

const annotation = { quality: 1, verdict: 'Reject', reason: 'The elapsed time is 95 minutes.' }
const expected = { attempts: 1, draft: 0 }

test('a stale worker cannot overwrite or submit a newer private draft', async t => {
  const { read, original, post } = await workerTask(t)
  const first = { annotation: { reason: 'Incomplete' }, expected }
  assert.equal(await post('draft', first), 200)
  const saved = await read()
  assert.equal(saved.draft.revision, 1)
  assert.deepEqual(saved.draft.annotation, first.annotation)
  assert.deepEqual(saved.attempts, original.attempts)
  assert.equal((await read('alex')).draft, undefined)
  assert.equal(await read('sam'), undefined)
  assert.equal(await read('jordan'), undefined)
  for (const action of ['draft', 'submit']) {
    assert.equal(await post(action, { annotation, expected }), 409)
    assert.equal(await post(action, { annotation, expected }, 'sam'), 403)
    assert.equal(await post(action, { annotation, expected: { attempts: -1, draft: 0 } }), 422)
  }
  assert.deepEqual(await read(), saved)
  assert.equal(await post('draft', { annotation, expected: { attempts: 1, draft: 1 } }), 200)
  assert.equal((await read()).draft.revision, 2)
  assert.equal(await post('submit', { annotation, expected: { attempts: 1, draft: 2 } }), 200)
  assert.equal((await read('jordan')).draft, undefined)
  const submitted = await read()
  assert.equal(submitted.draft, undefined)
  assert.deepEqual(submitted.attempts.at(-1).annotation, annotation)
})

test('an old tab cannot submit again after a new return for rework', async t => {
  const { read, post } = await workerTask(t)
  assert.equal(await post('submit', { annotation, expected }), 200)
  assert.equal(await post('review', { expectedAttempt: 2, decision: 'fail', comment: 'Explain the times.' }, 'jordan'), 200)
  const returned = await read()
  assert.equal(returned.status, 'rework')
  assert.equal(await post('draft', { annotation, expected }), 409)
  assert.equal(await post('submit', { annotation, expected }), 409)
  assert.deepEqual(await read(), returned)
  assert.equal(await post('draft', { annotation, expected: { attempts: 2, draft: 0 } }), 200)
})

test('two simultaneous saves from the same draft revision have one winner', async t => {
  const { read, post } = await workerTask(t)
  const changes = [{ reason: 'First draft' }, { reason: 'Second draft' }]
  const statuses = await Promise.all(changes.map(annotation => post('draft', { annotation, expected })))
  assert.deepEqual(statuses.toSorted(), [200, 409])
  assert.deepEqual((await read()).draft.annotation, changes[statuses.indexOf(200)])
})
