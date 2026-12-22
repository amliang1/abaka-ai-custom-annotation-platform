import { groupsByProblem, problemGroups } from './pdf.ts'
import type { Annotation, Box, BoxesField, CriterionResult, Decision, Item, Problem, ProjectDefinition, Task } from './types.ts'

// A submitted attempt clears the draft. Older saved drafts predate revision numbers.
export function draftRevision(task: Task) {
  return task.draft ? task.draft.revision ?? 1 : 0
}

export function turnTimingIssue(index: number, start: number, end: number, previousEnd: number) {
  const name = `Turn ${index + 1}`
  if (start < 0) return `${name} must start at zero or later.`
  if (start >= end) return `${name} must end after its start time.`
  if (start < previousEnd) return `${name} overlaps turn ${index}. Start it at ${previousEnd} s or later.`
  return null
}

// Incomplete and entirely inapplicable rubrics have no decision to override.
export function recommendReview(results: Partial<CriterionResult>[]): Decision | undefined {
  if (results.some(result => !result.mark) || results.every(result => result.mark === 'na')) return
  return results.some(result => result.mark === 'fail') ? 'fail' : 'pass'
}

export function initialAnnotation(project: ProjectDefinition, item: Item, saved?: Annotation): Annotation {
  const initial = { ...saved }
  for (const field of project.fields) {
    const value = Object.hasOwn(initial, field.id) ? initial[field.id] : undefined
    if (field.type === 'boxes') {
      const regions = (value ?? []) as Box[] | Problem[]
      initial[field.id] = groupsByProblem(project) ? problemGroups(item.title, regions) : regions
    }
    if (field.type === 'turns') initial[field.id] = value ?? []
    if (field.type === 'text') initial[field.id] = value ?? ''
  }
  return initial
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateBoxes(field: BoxesField, boxes: unknown, draft: boolean, context = field.label) {
  if (!Array.isArray(boxes)) return `${context} needs a list of boxes.`
  const present = new Set<string>()
  for (const [index, box] of boxes.entries()) {
    const name = `${context}, box ${index + 1}`
    if (!record(box) || typeof box.label !== 'string' || !field.classes.includes(box.label)) {
      return `${name}: choose a valid class.`
    }
    if (!draft && field.uniqueClasses?.includes(box.label) && present.has(box.label)) return `Keep only one ${box.label} box in ${context}.`
    present.add(box.label)
    const { x, y, width, height } = box
    if (Object.keys(box).length !== 5 || !finite(x) || !finite(y) || !finite(width) || !finite(height)
      || x < 0 || y < 0 || x >= 1 || y >= 1 || width <= 0 || height <= 0
      || x + width > 1 || y + height > 1) {
      return `${name}: draw a nonempty rectangle inside the image.`
    }
  }
  if (draft) return null
  const missing = field.requiredClasses?.find(name => !present.has(name))
  if (missing) return `${context} is missing a box for ${missing}.`
  if (boxes.length < field.min) return `Draw at least ${field.min} ${field.min === 1 ? 'box' : 'boxes'} in ${context}.`
  return null
}

function validateRegions(project: ProjectDefinition, field: BoxesField, value: unknown, draft: boolean) {
  const legacy = project.pdf?.groupByProblem === undefined && Array.isArray(value) && record(value[0]) && 'label' in value[0]
  if (!groupsByProblem(project) || legacy) return validateBoxes(field, value, draft)
  if (!Array.isArray(value) || !value.length) return `${field.label}: add at least one problem.`
  const numbers = new Set<number>()
  for (const group of value) {
    if (!record(group) || Object.keys(group).length !== 2 || !finite(group.number) || !Number.isSafeInteger(group.number) || group.number < 1) {
      return 'Each problem needs a positive whole number and a list of boxes.'
    }
    if (numbers.has(group.number)) return `Problem ${group.number} appears twice. Use a different number.`
    numbers.add(group.number)
    const issue = validateBoxes(field, group.boxes, draft, `Problem ${group.number}`)
    if (issue) return issue
  }
  return null
}

export function validateAnnotation(project: ProjectDefinition, annotation: unknown, mode: 'draft' | 'submit' = 'submit') {
  return annotationIssue(project, annotation, mode)?.message ?? null
}

export function annotationIssue(project: ProjectDefinition, annotation: unknown, mode: 'draft' | 'submit' = 'submit'): {
  message: string; fieldId?: string
} | null {
  const draft = mode === 'draft'
  if (!record(annotation)) return { message: 'Expected an annotation object.' }
  const keys = new Set(project.fields.map(field => field.id))
  if (Object.keys(annotation).some(key => !keys.has(key))) return { message: 'Unexpected annotation field.' }

  for (const field of project.fields) {
    const issue = (message: string) => ({ fieldId: field.id, message })
    const value = annotation[field.id]
    if (!Object.hasOwn(annotation, field.id)) {
      if (draft) continue
      return issue(`${field.label} is required.`)
    }
    switch (field.type) {
      case 'choice':
        if (typeof value !== 'string' || !field.options.includes(value)) {
          return issue(`Select one of the options for ${field.label}.`)
        }
        break
      case 'rating':
        if (draft && value === '') break
        if (!finite(value) || !Number.isInteger(value) || value < 1 || value > field.max) {
          return issue(`Choose a rating from 1 to ${field.max} for ${field.label}.`)
        }
        break
      case 'text':
        if (typeof value !== 'string' || (!draft && value.trim().length < field.minLength)) {
          return issue(`Enter at least ${field.minLength} ${field.minLength === 1 ? 'character' : 'characters'} for ${field.label}.`)
        }
        break
      case 'boxes': {
        const message = validateRegions(project, field, value, draft)
        if (message) return issue(message)
        break
      }
      case 'turns': {
        if (!Array.isArray(value) || (!draft && value.length < field.min)) {
          return issue(`Add at least ${field.min} ${field.min === 1 ? 'turn' : 'turns'} to ${field.label}.`)
        }
        let previousEnd = 0
        for (const [index, turn] of value.entries()) {
          const name = `Turn ${index + 1}`
          if (!record(turn) || typeof turn.speaker !== 'string' || !field.speakers.includes(turn.speaker)) {
            return issue(`Choose a valid speaker for ${name}.`)
          }
          if (Object.keys(turn).length !== 4 || !finite(turn.start) || !finite(turn.end)) {
            return issue(`${name} needs numeric start and end times.`)
          }
          const timing = turnTimingIssue(index, turn.start, turn.end, previousEnd)
          if (!draft && timing) return issue(timing)
          if (typeof turn.text !== 'string' || (!draft && !turn.text.trim())) return issue(`Enter a transcript for ${name}.`)
          previousEnd = turn.end
        }
        break
      }
    }
  }
  return null
}
