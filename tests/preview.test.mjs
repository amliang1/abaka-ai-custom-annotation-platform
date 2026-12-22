import assert from 'node:assert/strict'
import test from 'node:test'
import tickets from '../examples/ticket-triage.json' with { type: 'json' }
import sat from '../projects/sat-layout.json' with { type: 'json' }
import voice from '../projects/voice-notes.json' with { type: 'json' }
import { parseProject } from '../shared/projects.ts'
import { annotationIssue, initialAnnotation, validateAnnotation } from '../shared/validation.ts'

test('preview can run before publication settings are complete but still validates controls and inputs', () => {
  const draft = { ...tickets, id: '', name: '', instructions: '', review: { checks: [] }, members: {} }
  const project = parseProject(draft, 'preview')
  assert.throws(() => parseProject(draft, 'import'))
  assert.throws(() => parseProject({ ...draft, items: [] }, 'preview'), /Select a source item/)
  assert.deepEqual(parseProject({ ...tickets, items: [] }, 'import').items, [])
  const [choice] = project.fields
  for (const fields of [[], [choice, choice], [{ ...choice, options: [] }], [{ ...choice, id: '' }]]) {
    assert.throws(() => parseProject({ ...draft, fields }, 'preview'))
  }
  assert.throws(() => parseProject({ ...draft, items: [{ title: 'Empty', source: '  ' }] }, 'preview'))
  const output = initialAnnotation(project, project.items[0])
  assert.deepEqual(output, { evidence: '' })
  assert.match(validateAnnotation(project, output), /Destination/)
  assert.equal(validateAnnotation(project, { team: 'Billing', evidence: 'billed twice' }), null)
})

test('validation targets the first incomplete field by ID even when labels repeat', () => {
  const project = { ...tickets, fields: tickets.fields.map(field => ({ ...field, label: 'Answer' })) }
  assert.equal(annotationIssue(project, {})?.fieldId, 'team')
  assert.equal(annotationIssue(project, { team: 'Billing', evidence: '  ' })?.fieldId, 'evidence')
  assert.equal(annotationIssue(project, { team: 'Billing', evidence: '  ' }, 'draft'), null)
  assert.equal(annotationIssue(project, { team: 'Billing', evidence: 'billed twice' }), null)
})

test('preview strips seed work and validates each numbered problem on an allowed PDF page', () => {
  const project = parseProject(sat, 'preview')
  const [page] = project.items
  assert.ok(!('seed' in page))
  assert.throws(() => parseProject({ ...sat, items: [{ ...page, source: sat.pdf.file + '#page=1' }] }, 'preview'))
  assert.deepEqual(initialAnnotation(project, page), { boxes: [{ number: 8, boxes: [] }] })
  const saved = sat.items[0].seed.annotation
  const completed = initialAnnotation(project, page, saved)
  assert.deepEqual(completed, saved)
  assert.equal(validateAnnotation(project, completed), null)
  const [first, second] = completed.boxes
  const incomplete = { ...second, boxes: second.boxes.filter(box => box.label !== 'Answer') }
  assert.match(validateAnnotation(project, { boxes: [first, incomplete] }), /Problem 9.*Answer/)
})

test('ordinary images keep flat regions even with the same field settings and problem title', () => {
  const { pdf, ...image } = sat
  const project = parseProject({ ...image, items: [{ title: sat.items[0].title, source: '/sample.jpg' }] }, 'preview')
  assert.deepEqual(initialAnnotation(project, project.items[0]), { boxes: [] })
  const { boxes } = sat.items[0].seed.annotation
  assert.equal(validateAnnotation(project, { boxes: boxes[0].boxes }), null)
  assert.ok(validateAnnotation(project, { boxes }))
})

test('drafts preserve incomplete SAT pages while submission applies class rules per problem', () => {
  const [first, second] = sat.items[0].seed.annotation.boxes
  const validate = (boxes, mode) => validateAnnotation(sat, { boxes: [first, { ...second, boxes }] }, mode)
  const [question, answer, chart] = second.boxes
  assert.equal(validate([question, chart], 'draft'), null)
  assert.match(validate([question, chart]), /Problem 9.*Answer/)
  assert.equal(validate([question, answer, answer], 'draft'), null)
  assert.match(validate([question, answer, answer]), /one Answer.*Problem 9/)
  assert.equal(validate([question, question, answer, chart, chart]), null)
  assert.match(validate([question, answer, { ...chart, width: 0 }], 'draft'), /Problem 9, box 3/)
  assert.match(validateAnnotation(sat, { boxes: [first, first] }, 'draft'), /appears twice/)
})

test('audio examples start independently and enforce the worker timing rules', () => {
  const project = parseProject(voice, 'preview')
  const first = initialAnnotation(project, project.items[0])
  const second = initialAnnotation(project, project.items[1])
  first.turns.push(...voice.items[0].seed.annotation.turns)
  assert.deepEqual(second, { turns: [] })
  assert.equal(validateAnnotation(project, first), null)
  const [a, b] = first.turns
  const overlapping = { turns: [a, { ...b, start: a.end - 0.1 }] }
  assert.equal(validateAnnotation(project, overlapping, 'draft'), null)
  assert.equal(validateAnnotation(project, overlapping), `Turn 2 overlaps turn 1. Start it at ${a.end} s or later.`)
  assert.equal(validateAnnotation(project, { turns: [a, { ...b, start: a.end }] }), null)
  assert.match(validateAnnotation(project, { turns: [a, { ...b, end: b.start }] }), /Turn 2 must end after/)
  assert.match(validateAnnotation(project, { turns: [{ ...a, start: -1 }, b] }), /Turn 1 must start at zero/)
})
