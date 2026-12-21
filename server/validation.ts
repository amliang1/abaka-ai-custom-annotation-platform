import type { ProjectDefinition } from '../shared/types.ts'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function validateAnnotation(project: ProjectDefinition, annotation: unknown): string | null {
  if (!record(annotation)) return 'Expected an annotation object.'
  const keys = new Set(project.fields.map(field => field.id))
  if (Object.keys(annotation).some(key => !keys.has(key))) return 'Unexpected annotation field.'

  for (const field of project.fields) {
    const value = annotation[field.id]
    if (!Object.hasOwn(annotation, field.id)) return `${field.label} is required.`
    switch (field.type) {
      case 'choice':
        if (typeof value !== 'string' || !field.options.includes(value)) {
          return `${field.label}: select one of the listed options.`
        }
        break
      case 'rating':
        if (!finite(value) || !Number.isInteger(value) || value < 1 || value > field.max) {
          return `${field.label}: choose a rating from 1 to ${field.max}.`
        }
        break
      case 'text':
        if (typeof value !== 'string' || value.trim().length < field.minLength) {
          return `${field.label}: enter at least ${field.minLength} characters.`
        }
        break
      case 'boxes': {
        if (!Array.isArray(value) || value.length < field.min) {
          return `${field.label}: draw at least ${field.min} ${field.min === 1 ? 'box' : 'boxes'}.`
        }
        const present = new Set<string>()
        for (const [index, box] of value.entries()) {
          const name = `Box ${index + 1}`
          if (!record(box) || typeof box.label !== 'string' || !field.classes.includes(box.label)) {
            return `${name}: choose a valid class.`
          }
          if (field.uniqueClasses?.includes(box.label) && present.has(box.label)) return `${field.label}: use only one ${box.label} box.`
          present.add(box.label)
          const { x, y, width, height } = box
          if (Object.keys(box).length !== 5 || !finite(x) || !finite(y) || !finite(width) || !finite(height)
            || x < 0 || y < 0 || x >= 1 || y >= 1 || width <= 0 || height <= 0
            || x + width > 1 || y + height > 1) {
            return `${name}: draw a nonempty rectangle inside the image.`
          }
        }
        const missing = field.requiredClasses?.find(name => !present.has(name))
        if (missing) return `${field.label}: missing box for ${missing}.`
        break
      }
      case 'turns': {
        if (!Array.isArray(value) || value.length < field.min) {
          return `${field.label}: add at least ${field.min} ${field.min === 1 ? 'turn' : 'turns'}.`
        }
        let previousEnd = 0
        for (const [index, turn] of value.entries()) {
          const name = `Turn ${index + 1}`
          if (!record(turn) || typeof turn.speaker !== 'string' || !field.speakers.includes(turn.speaker)) {
            return `${name}: choose a valid speaker.`
          }
          if (Object.keys(turn).length !== 4 || !finite(turn.start) || !finite(turn.end)
            || turn.start < previousEnd || turn.start >= turn.end) {
            return `${name}: use increasing, nonnegative times without overlaps.`
          }
          if (typeof turn.text !== 'string' || !turn.text.trim()) return `${name}: enter a transcript.`
          previousEnd = turn.end
        }
        break
      }
    }
  }
  return null
}
