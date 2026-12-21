import { readdirSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import type { Annotation, ProjectDefinition, ProjectFile } from '../shared/types.ts'
import { users } from '../shared/users.ts'
import { pdfPage } from '../shared/pdf.ts'
import { validateAnnotation } from './validation.ts'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, 'Use a URL-safe identifier.')
const label = z.string().trim().min(1)
const labels = z.array(label).min(1).refine(values => new Set(values).size === values.length, 'Use distinct labels.')
const base = { id, label, help: label.optional() }
const min = z.int().nonnegative()
const field = z.discriminatedUnion('type', [
  z.strictObject({
    ...base, type: z.literal('boxes'), classes: labels, min,
    requiredClasses: labels.optional(), uniqueClasses: labels.optional(),
  }).refine(field => [...(field.requiredClasses ?? []), ...(field.uniqueClasses ?? [])].every(name => field.classes.includes(name)),
    'Required and unique classes must be listed in classes.')
    .refine(field => field.uniqueClasses?.length !== field.classes.length || field.min <= field.classes.length,
      'A unique box project cannot require more boxes than classes.'),
  z.strictObject({ ...base, type: z.literal('turns'), speakers: labels, min }),
  z.strictObject({ ...base, type: z.literal('choice'), options: labels }),
  z.strictObject({ ...base, type: z.literal('rating'), max: z.int().positive(), low: label, high: label }),
  z.strictObject({ ...base, type: z.literal('text'), minLength: min, placeholder: z.string().optional() }),
])
const role = z.enum(['admin', 'worker', 'reviewer'])
const userId = z.string().refine(value => users.some(user => user.id === value), 'Unknown user.')
const definition = z.strictObject({
  id, name: label, instructions: label, modality: z.enum(['image', 'audio', 'text']),
  pdf: z.strictObject({
    file: z.string().regex(/^\/(?:[\w-]+\/)*[\w-]+\.pdf$/, 'Use a local PDF path.'),
    pages: z.array(z.int().positive()).min(1).refine(pages => new Set(pages).size === pages.length, 'Duplicate PDF page.'),
  }).optional(),
  fields: z.array(field).min(1).refine(fields => new Set(fields.map(field => field.id)).size === fields.length,
    'Field IDs must be unique.'),
  review: z.strictObject({ checks: labels }),
  members: z.record(userId, role).refine(members => role.options.every(value => Object.values(members).includes(value)),
    'Include at least one admin, worker and reviewer.'),
  items: z.array(z.unknown()),
})

export function itemSchema(project: ProjectDefinition) {
  return z.strictObject({
    title: label,
    source: z.string().refine(source => source.trim().length > 0, 'Source cannot be blank.')
      .refine(source => project.modality === 'text' || (
        !/[\\\r\n\t]/.test(source) && (/^\/[^/]/.test(source) || (/^https:\/\//i.test(source) && URL.canParse(source)))
      ), 'Use a local /path or an absolute HTTPS media URL.')
      .refine(source => !project.pdf || !!pdfPage(project.pdf, source), 'Select an allowed page of the original PDF.'),
  })
}

export function workerSchema(project: ProjectDefinition) {
  return z.string().refine(workerId => project.members[workerId] === 'worker', 'Select a worker in this project.')
}

export function annotationSchema(project: ProjectDefinition) {
  return z.unknown().transform((value, context) => {
    const error = validateAnnotation(project, value)
    if (error) {
      context.addIssue({ code: 'custom', message: error })
      return z.NEVER
    }
    return value as Annotation
  })
}

export const reviewSchema = z.strictObject({
  decision: z.enum(['pass', 'fail']),
  comment: z.string().trim().min(1, 'Enter a review comment.'),
})

function parseProject(input: unknown): ProjectFile {
  const { items, ...project } = definition.parse(input)
  if (project.pdf && project.modality !== 'image') throw new Error('Only image projects can use PDF pages.')
  const media = project.fields.filter(field => field.type === 'boxes' || field.type === 'turns')
  const required = { image: 'boxes', audio: 'turns', text: null }[project.modality]
  if (required ? media.length !== 1 || media[0].type !== required : media.length !== 0) {
    throw new Error(`${project.modality} projects must have ${required ? `exactly one ${required} field and no other media` : 'no media fields'}.`)
  }
  const seed = z.strictObject({
    workerId: workerSchema(project), annotation: annotationSchema(project).optional(), review: reviewSchema.optional(),
  }).refine(value => !value.review || value.annotation, 'A seeded review needs an annotation.')
  const seeds = z.array(itemSchema(project).extend({ seed: seed.optional() })).parse(items)
  return { ...project, items: seeds }
}

export function loadProjects(): Map<string, ProjectFile> {
  const projects = new Map<string, ProjectFile>()
  for (const file of readdirSync('projects').filter(name => name.endsWith('.json')).sort()) {
    try {
      const project = parseProject(JSON.parse(readFileSync(`projects/${file}`, 'utf8')))
      if (projects.has(project.id)) throw new Error(`Duplicate project ID: ${project.id}`)
      projects.set(project.id, project)
    } catch (error) {
      throw new Error(`projects/${file}: ${error instanceof Error ? error.message : error}`)
    }
  }
  return projects
}
