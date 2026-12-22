import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { originalIndices, projectPage, sameDocument, selectRows } from '../shared/duplicates.ts'
import { datasetLimit, extension, extensions, maxItems, mediaLimit, readMedia, readText, sourceType } from '../shared/imports.ts'
import type { DatasetRef, DatasetSelection, DatasetVersion, Item, MediaAliases, ProjectFile, SourceConfig } from '../shared/types.ts'

export interface Batch {
  rows: Item[]
  media: Map<string, File>
  excluded: Set<number>
  includeDuplicates?: boolean
  name?: string
  library?: DatasetSelection & { name: string; previousPdf?: SourceConfig['pdf'] }
}

export function newBatch(rows: Item[] = [], library?: Batch['library']): Batch {
  return { rows, media: new Map(), excluded: new Set(), library }
}

export function libraryBatch(dataset: DatasetVersion, previousPdf?: SourceConfig['pdf']) {
  const { name, datasetId, version, items } = dataset
  const pages = previousPdf?.file ? new Set(previousPdf.pages) : undefined
  const indices = items.flatMap((item, index) => !pages || pages.has(Number(item.source.split('#page=')[1])) ? [index] : [])
  if (!indices.length) throw new Error('This version has no pages allowed by the project.')
  const rows = indices.map(index => previousPdf?.file ? projectPage(items[index], previousPdf.file) : items[index])
  return newBatch(rows, {
    name, datasetId, version, previousPdf, indices: indices.length === items.length ? undefined : indices,
  })
}

export function selectBatch(project: SourceConfig, batch: Batch, mediaAliases?: MediaAliases, existing?: Item[]) {
  return selectRows(project, batch.rows, { excluded: batch.excluded, includeDuplicates: batch.includeDuplicates, mediaAliases, existing })
}

export function documentName(path: string, media: Map<string, File>) {
  return media.get(path)?.name ?? (path.startsWith('/uploads/') ? 'Project PDF' : path.split('/').at(-1))
}

function checkSize(items: Item[], media: Map<string, File>) {
  if (items.length > maxItems) throw new Error(`Select at most ${maxItems} items per batch.`)
  if (Array.from(media.values()).reduce((sum, file) => sum + file.size, 0) > mediaLimit) {
    throw new Error('Select at most 32 MiB of media per batch.')
  }
}

function sourceForm(project: SourceConfig, items: Item[], media: Map<string, File>) {
  const form = new FormData()
  if (items.length) {
    const dataset = new File([JSON.stringify(items)], 'items.json', { type: 'application/json' })
    if (dataset.size > datasetLimit) throw new Error('The selected rows exceed 2 MiB as JSON. Import fewer at a time.')
    form.set('dataset', dataset)
  }
  const paths = new Set(project.pdf ? [project.pdf.file] : items.map(item => item.source))
  const files = new Map(Array.from(media).filter(([path]) => paths.has(path)))
  checkSize(items, files)
  for (const file of files.values()) form.append('media', file)
  return form
}

export function importForm({ items, ...project }: ProjectFile, batch: Batch, selectedIndices: number[], creating = false) {
  const { library, rows, name } = batch
  const form = library ? new FormData() : sourceForm(project, items, batch.media)
  if (creating) form.set('project', JSON.stringify(project))
  if (batch.includeDuplicates) form.set('includeDuplicates', 'true')
  if (library) {
    if (!items.length) throw new Error('Select at least one dataset row or clear the batch.')
    const { datasetId, version, indices } = library
    const selected = originalIndices(selectedIndices, rows.length, indices)
    form.set('library', JSON.stringify({ datasetId, version, indices: selected }))
  } else if (items.length && name?.trim()) form.set('datasetName', name.trim())
  return form
}

export function publicationForm(config: SourceConfig, batch: Batch, items: Item[], name: string, base?: DatasetRef) {
  const form = sourceForm(config, items, batch.media)
  if (batch.includeDuplicates) form.set('includeDuplicates', 'true')
  form.set('config', JSON.stringify(config))
  if (base) form.set('base', JSON.stringify({ datasetId: base.datasetId, version: base.version }))
  else form.set('datasetName', name.trim())
  return form
}

async function documentPages(bytes: Uint8Array<ArrayBuffer>) {
  const pdf = await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = workerUrl
  const loading = pdf.getDocument({ data: bytes })
  let pages: number
  try {
    pages = (await loading.promise).numPages
  } catch {
    throw new Error('Upload a readable PDF without a password.')
  } finally {
    await loading.destroy()
  }
  if (pages > maxItems) throw new Error(`Choose a PDF with at most ${maxItems} pages.`)
  return Array.from({ length: pages }, (_, index) => index + 1)
}

export async function prepareFiles(files: File[], project: SourceConfig, mediaAliases?: MediaAliases) {
  const type = sourceType(project)
  const media = new Map<string, File>()
  const rows: Item[] = []
  if (!files.length || files.length > maxItems) throw new Error(`Choose between 1 and ${maxItems} files.`)
  if (project.pdf && files.length !== 1) throw new Error('Choose one PDF at a time.')
  if (files.reduce((total, file) => total + file.size, 0) > (type === 'text' ? datasetLimit : mediaLimit)) {
    throw new Error(type === 'text' ? 'Choose up to 2 MiB of text.' : 'Choose up to 32 MiB of media.')
  }
  for (const file of files) {
    if (!extensions[type].includes(extension(file))) throw new Error(`${file.name}: choose a supported ${type} file.`)
    if (type === 'text') {
      rows.push({ title: file.name, source: await readText(file) })
      continue
    }
    const { path, bytes } = await readMedia(file, project)
    if (project.pdf) {
      const pdf = { ...project.pdf }
      if (!pdf.file) {
        pdf.file = path
        pdf.pages = await documentPages(bytes)
      } else if (!sameDocument(pdf.file, path, mediaAliases)) {
        throw new Error('This project uses a different PDF. Upload the original document or create a project for this one.')
      }
      if (pdf.file === path) media.set(path, file)
      for (const page of pdf.pages) rows.push({ title: `Page ${page}`, source: `${pdf.file}#page=${page}` })
      return { rows, media, pdf }
    }
    media.set(path, file)
    rows.push({ title: file.name, source: path })
  }
  return { rows, media, pdf: project.pdf }
}
