import { z } from 'zod'
import type { Annotation, ProjectDefinition, ProjectFile, SourceConfig } from './types.ts'
import { users } from './users.ts'
import { pdfPage } from './pdf.ts'
import { validateAnnotation } from './validation.ts'

const label = z.string().trim().min(1, 'Enter a value.')
const role = z.enum(['admin', 'worker', 'reviewer'])
const userId = z.string().refine(value => users.some(user => user.id === value), 'Unknown user.')
const modality = z.enum(['image', 'audio', 'text'])
const pdfFile = z.string().regex(/^\/(?:[\w-]+\/)*[\w-]+\.pdf$/, 'Use a local PDF path.')
const pdfPages = z.array(z.int().positive()).min(1).refine(pages => new Set(pages).size === pages.length, 'Duplicate PDF page.')

export const datasetConfig = z.strictObject({
  modality,
  pdf: z.strictObject({ file: pdfFile, pages: pdfPages }).optional(),
}).refine(config => !config.pdf || config.modality === 'image', 'Only image datasets can use PDF pages.')

function projectSchema(draft: boolean) {
  const id = draft ? z.string() : z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, 'Start with a letter or number. Use only letters, numbers, dots, underscores and hyphens.')
  const text = draft ? z.string() : label
  const labels = draft ? z.array(text) : z.array(text).min(1, 'Add at least one entry.')
    .refine(values => new Set(values).size === values.length, 'Use distinct entries.')
  const base = { id, label: text, help: text.optional() }
  const min = draft ? z.number() : z.int().nonnegative()
  const positive = draft ? z.number() : z.int().positive()
  const field = z.discriminatedUnion('type', [
    z.strictObject({
      ...base, type: z.literal('boxes'), classes: labels, min,
      requiredClasses: labels.optional(), uniqueClasses: labels.optional(),
    }).refine(field => [...(field.requiredClasses ?? []), ...(field.uniqueClasses ?? [])].every(name => field.classes.includes(name)),
      'Required and unique classes must be listed in classes.')
      .refine(field => draft || field.uniqueClasses?.length !== field.classes.length || field.min <= field.classes.length,
        'A unique box project cannot require more boxes than classes.'),
    z.strictObject({ ...base, type: z.literal('turns'), speakers: labels, min }),
    z.strictObject({ ...base, type: z.literal('choice'), options: labels }),
    z.strictObject({ ...base, type: z.literal('rating'), max: positive, low: text, high: text }),
    z.strictObject({ ...base, type: z.literal('text'), minLength: min, placeholder: z.string().optional() }),
  ])
  return z.strictObject({
    name: text, id, instructions: text, modality,
    pdf: z.strictObject({
      file: draft ? z.string() : pdfFile,
      pages: draft ? z.array(positive).min(1) : pdfPages,
      groupByProblem: z.boolean().optional(),
    }).optional(),
    fields: z.array(field).min(draft ? 0 : 1, 'Add an annotation field.').refine(fields => draft || new Set(fields.map(field => field.id)).size === fields.length,
      'Field IDs must be unique.'),
    review: z.strictObject({ checks: labels }),
    members: z.record(userId, role).refine(members => draft || role.options.every(value => Object.values(members).includes(value)),
      'Include at least one admin, worker and reviewer.'),
    items: z.array(z.unknown()).default([]),
  }).superRefine((project, context) => {
    if (project.pdf && project.modality !== 'image') {
      context.addIssue({ code: 'custom', path: ['pdf'], message: 'Only image projects can use PDF pages.' })
    }
    const media = project.fields.filter(field => field.type === 'boxes' || field.type === 'turns')
    const required = { image: 'boxes', audio: 'turns', text: null }[project.modality]
    if (required ? media.length !== 1 || media[0].type !== required : media.length !== 0) {
      const expected = required ? `exactly one ${required} field and no other media` : 'no media fields'
      context.addIssue({ code: 'custom', path: ['fields'], message: `${project.modality} projects must have ${expected}.` })
    }
  })
}

const draftSchema = projectSchema(true)
const definition = projectSchema(false)

export function itemSchema(project: SourceConfig) {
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

export function annotationSchema(project: ProjectDefinition, mode: 'draft' | 'submit' = 'submit') {
  return z.unknown().transform((value, context) => {
    const error = validateAnnotation(project, value, mode)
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

export function parseProject(input: unknown, mode: 'draft' | 'import' | 'seed'): ProjectFile {
  const { items, ...project } = (mode === 'draft' ? draftSchema : definition).parse(input)
  const seed = z.strictObject({
    workerId: workerSchema(project), annotation: annotationSchema(project).optional(), review: reviewSchema.optional(),
  }).refine(value => !value.review || value.annotation, 'A seeded review needs an annotation.')
  const item = mode === 'draft' ? z.strictObject({ title: z.string(), source: z.string() }) : itemSchema(project)
  const entry = item.extend({ seed: seed.optional() })
  const parsed = z.object({ items: z.array(entry) }).parse({ items })
  const sources = mode === 'seed' ? parsed.items : parsed.items.map(({ title, source }) => ({ title, source }))
  return { ...project, items: sources }
}
