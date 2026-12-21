import { itemSchema } from './projects.ts'
import type { Item, SourceConfig } from './types.ts'

export const datasetLimit = 2 * 1024 * 1024
export const mediaLimit = 32 * 1024 * 1024
export const maxItems = 5000
export const extensions = {
  text: ['txt', 'md'], image: ['png', 'jpg', 'jpeg', 'webp'], audio: ['wav', 'mp3', 'ogg', 'flac', 'm4a'],
  pdf: ['pdf'], dataset: ['csv', 'json', 'jsonl'],
}

export function sourceType(project: SourceConfig) {
  return project.pdf ? 'pdf' : project.modality
}

export function extension(file: File) {
  return /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? ''
}

export async function readText(file: File) {
  if (file.size > datasetLimit) throw new Error('Text and dataset files must be at most 2 MiB.')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error(`${file.name}: expected UTF-8 text.`)
  }
  if (!text.trim() || text.includes('\0')) throw new Error(`${file.name}: expected nonempty text without binary data.`)
  return text
}

async function readRows(file: File): Promise<unknown[]> {
  const text = await readText(file)
  switch (extension(file)) {
    case 'csv': {
      const { parse } = await import('csv-parse/browser/esm/sync')
      return parse(text, { columns: true, skip_empty_lines: true })
    }
    case 'jsonl':
      return text.split(/\r?\n/).flatMap((line, index) => {
        if (!line.trim()) return []
        try { return [JSON.parse(line)] } catch { throw new Error(`Invalid JSON on line ${index + 1}.`) }
      })
    case 'json': {
      const data = JSON.parse(text)
      const rows = Array.isArray(data) ? data : data?.items
      if (!Array.isArray(rows)) throw new Error('Expected a JSON array or a project file with an items array.')
      return rows
    }
    default: throw new Error('Choose a CSV, JSON or JSONL dataset.')
  }
}

export async function readDataset(file: File, project: SourceConfig): Promise<Item[]> {
  const rows = await readRows(file)
  if (!rows.length || rows.length > maxItems) throw new Error(`Import between 1 and ${maxItems} rows at a time.`)
  const schema = itemSchema(project)
  return rows.map((row, index) => {
    const prefix = `Row ${index + 1}`
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${prefix}: expected a record.`)
    const { title, source, page } = row as Record<string, unknown>
    const item = project.pdf && page !== undefined && source === undefined
      ? { title: title ?? `Page ${page}`, source: `${project.pdf.file}#page=${page}` }
      : { title, source }
    const parsed = schema.safeParse(item)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`${prefix}, ${issue.path.join('.')}: ${issue.message}`)
    }
    return parsed.data
  })
}

function identify(bytes: Uint8Array) {
  const prefix = String.fromCharCode(...bytes.subarray(0, 16))
  if (prefix.startsWith('\x89PNG\r\n\x1a\n')) return ['png', 'image/png']
  if (prefix.startsWith('\xff\xd8\xff')) return ['jpg', 'image/jpeg']
  if (prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP') return ['webp', 'image/webp']
  if (prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WAVE') return ['wav', 'audio/wav']
  if (prefix.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0)) return ['mp3', 'audio/mpeg']
  if (prefix.startsWith('OggS')) return ['ogg', 'audio/ogg']
  if (prefix.startsWith('fLaC')) return ['flac', 'audio/flac']
  if (prefix.slice(4, 8) === 'ftyp' && /^(M4A |mp4[12]|isom)/.test(prefix.slice(8))) return ['m4a', 'audio/mp4']
  if (prefix.startsWith('%PDF-')) return ['pdf', 'application/pdf']
}

export async function mediaPath(bytes: Uint8Array<ArrayBuffer>, suffix: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const key = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  return `/uploads/${key}.${suffix}`
}

export async function readMedia(file: File, project: SourceConfig) {
  const suffix = extension(file)
  if (!file.size || file.size > mediaLimit) throw new Error(`${file.name}: choose a nonempty file up to 32 MiB.`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const format = identify(bytes)
  if (!format || !extensions[sourceType(project)].includes(suffix) || (suffix === 'jpeg' ? 'jpg' : suffix) !== format[0]) {
    throw new Error(`${file.name}: the file contents must match a supported ${sourceType(project)} format.`)
  }
  return { path: await mediaPath(bytes, format[0]), mime: format[1], bytes }
}
