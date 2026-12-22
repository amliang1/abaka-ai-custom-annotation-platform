import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import { datasetLimit, maxItems, mediaLimit, readDataset, readMedia } from '../shared/imports.ts'
import { datasetConfig, parseProject } from '../shared/projects.ts'
import type { Item, ProjectDefinition, ProjectFile, SourceConfig } from '../shared/types.ts'
import { check, RequestError } from './errors.ts'

export type Upload = Awaited<ReturnType<typeof readMedia>> & { pages?: number }

const datasetName = z.string().trim().min(1).max(160)
const includeDuplicates = (form: FormData) => z.enum(['true', 'false']).parse(form.get('includeDuplicates') ?? 'false') === 'true'
const reference = z.strictObject({ datasetId: z.uuid(), version: z.int().positive() })
const selection = reference.extend({
  indices: z.array(z.int().nonnegative()).min(1).max(maxItems)
    .refine(values => values.every((value, index) => !index || value > values[index - 1]), 'Select distinct rows in source order.').optional(),
})

async function readBytes(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    check(size <= limit, 413, 'Request too large. Split the import into smaller batches.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text) } catch { throw new RequestError(400, 'Invalid JSON body.') }
}

export async function readBody(request: IncomingMessage) {
  check(request.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json', 415, 'Send application/json.')
  return parseJson((await readBytes(request, datasetLimit)).toString('utf8'))
}

async function readForm(request: IncomingMessage, fields: string[]) {
  const type = request.headers['content-type']
  check(type && /^multipart\/form-data;/i.test(type), 415, 'Upload files or import a dataset using multipart/form-data.')
  const body = await readBytes(request, mediaLimit + 2 * datasetLimit + 1024 * 1024)
  let form: FormData
  try {
    form = await new Response(body, { headers: { 'Content-Type': type } }).formData()
  } catch {
    throw new RequestError(400, 'Could not read the uploaded files.')
  }
  for (const key of new Set(form.keys())) {
    check(fields.includes(key), 422, `Unexpected import field: ${key}.`)
    if (key === 'media') continue
    check(form.getAll(key).length === 1, 422, `Provide only one ${key}.`)
    if (key !== 'dataset') {
      const value = form.get(key)
      check(typeof value === 'string' && Buffer.byteLength(value) <= datasetLimit, 422, `Invalid or oversized ${key}.`)
    }
  }
  return form
}

async function pageCount(bytes: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loading = getDocument({ data: bytes.slice(), verbosity: 0 })
  try {
    return (await loading.promise).numPages
  } catch {
    throw new RequestError(422, 'Upload a readable PDF without a password.')
  } finally {
    await loading.destroy()
  }
}

async function readSources(form: FormData, file: SourceConfig, required: boolean) {
  const dataset = form.get('dataset')
  if (required || dataset !== null) check(dataset instanceof File, 422, 'Provide a dataset file.')
  let items: Item[] = []
  const uploads: Upload[] = []
  let total = 0
  try {
    if (dataset instanceof File) {
      items = await readDataset(dataset, file)
      check(Buffer.byteLength(JSON.stringify(items)) <= datasetLimit, 413, 'The selected rows exceed 2 MiB as JSON.')
    }
    for (const media of form.getAll('media')) {
      check(media instanceof File && file.modality !== 'text', 422, 'Unexpected media attachment.')
      total += media.size
      check(total <= mediaLimit, 413, 'Limit media uploads to 32 MiB per batch.')
      const upload: Upload = await readMedia(media, file)
      if (file.pdf) {
        check(file.pdf.file === upload.path && !uploads.length, 422, 'Upload only the configured PDF.')
        upload.pages = await pageCount(upload.bytes)
      }
      uploads.push(upload)
    }
  } catch (error) {
    if (error instanceof RequestError) throw error
    throw new RequestError(422, error instanceof Error ? error.message : 'Invalid dataset.')
  }
  return { items, uploads }
}

export async function readImport(request: IncomingMessage, existing?: ProjectDefinition) {
  const json = !existing && request.headers['content-type']?.startsWith('application/json')
  const form = json ? new FormData() : await readForm(request, ['project', 'dataset', 'media', 'datasetName', 'library', 'includeDuplicates'])
  check(form.has('project') === !(existing || json), 422, 'Provide project settings only when creating a project.')
  const file: ProjectFile = existing ? { ...existing, items: [] }
    : parseProject(json ? await readBody(request) : parseJson(String(form.get('project'))), 'import')
  check(!file.items.length, 422, 'Do not enter items in project settings. Upload files or import a dataset.')
  if (form.has('library')) {
    check(!form.has('dataset') && !form.has('media') && !form.has('datasetName'), 422, 'Choose a library version or upload a new dataset, not both.')
    const library = selection.parse(parseJson(String(form.get('library'))))
    return { file, library, uploads: [], includeDuplicates: includeDuplicates(form) }
  }
  const name = form.has('datasetName') ? datasetName.parse(form.get('datasetName')) : undefined
  const { items, uploads } = await readSources(form, file, !!existing || !!name)
  file.items = items
  return { file, name, uploads, includeDuplicates: includeDuplicates(form) }
}

export async function readPublication(request: IncomingMessage) {
  const form = await readForm(request, ['config', 'datasetName', 'base', 'dataset', 'media', 'includeDuplicates'])
  const config = datasetConfig.parse(parseJson(String(form.get('config'))))
  check(form.has('base') !== form.has('datasetName'), 422, 'Provide a dataset name or a base version.')
  const target = form.has('base') ? { base: reference.parse(parseJson(String(form.get('base')))) }
    : { name: datasetName.parse(form.get('datasetName')) }
  const { items, uploads } = await readSources(form, config, true)
  return { ...target, file: { ...config, items }, uploads, includeDuplicates: includeDuplicates(form) }
}
