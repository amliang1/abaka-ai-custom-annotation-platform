import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { datasetStore } from '../server/datasets.ts'

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const library = datasetStore(db)
  const original = { modality: 'text', items: [{ title: 'First', source: 'Original' }] }
  const ref = library.create('Example', ['alex'], original)
  return { library, original, ref }
}

test('publishing preserves previous rows and rejects stale updates', t => {
  const { library, original, ref } = setup(t)
  const replacement = { modality: 'text', items: [{ title: 'Second', source: 'Updated' }] }
  const next = library.publish('alex', ref, replacement)
  assert.deepEqual(next, { ...ref, version: 2 })
  assert.throws(() => library.publish('alex', ref, original), /newer version/)
  assert.deepEqual(library.get('alex', ref).items, original.items)
  assert.deepEqual(library.get('alex', next).items, replacement.items)
  assert.equal(library.list('alex').length, 2)
})

test('another user cannot list, read or update a private dataset', t => {
  const { library, original, ref } = setup(t)
  assert.deepEqual(library.list('sam'), [])
  assert.throws(() => library.get('sam', ref), /not available/)
  assert.throws(() => library.publish('sam', ref, original), /not available/)
  assert.equal(library.list('alex').length, 1)
})
