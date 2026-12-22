import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { extensions } from '../shared/imports.ts'
import type { MediaAliases } from '../shared/types.ts'

// Index only the app's bundled files, never paths or URLs supplied in a dataset.
const supported = new Set([...extensions.image, ...extensions.audio, ...extensions.pdf])
export const bundledMedia: MediaAliases = {}
for (const entry of readdirSync('public', { recursive: true, withFileTypes: true })) {
  const suffix = extname(entry.name).slice(1).toLowerCase()
  if (!entry.isFile() || !supported.has(suffix)) continue
  const file = join(entry.parentPath, entry.name)
  const path = '/' + relative('public', file).split(sep).join('/')
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
  bundledMedia[path] = `/uploads/${digest}.${suffix === 'jpeg' ? 'jpg' : suffix}`
}
