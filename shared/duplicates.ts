import type { Item, MediaAliases, SourceConfig } from './types.ts'

function mediaKey(path: string, aliases?: MediaAliases) {
  return aliases?.[path] ?? path
}

export function sameDocument(left: string, right: string, aliases?: MediaAliases) {
  return mediaKey(left, aliases) === mediaKey(right, aliases)
}

export function projectPage(row: Item, file: string) {
  return { ...row, source: file + row.source.slice(row.source.lastIndexOf('#page=')) }
}

interface SelectionOptions {
  existing?: Item[]
  excluded?: Set<number>
  includeDuplicates?: boolean
  mediaAliases?: MediaAliases
}

// Keep manual exclusions separate so deselecting the first copy promotes the next one.
export function selectRows(project: SourceConfig, rows: Item[], options: SelectionOptions = {}) {
  const { existing = [], excluded, includeDuplicates, mediaAliases } = options
  // PDF rows already use the destination's document path and include the page fragment.
  const key = ({ source }: Item) => project.modality === 'text' || project.pdf ? source : mediaKey(source, mediaAliases)
  const seen = new Set(existing.map(key))
  const first = new Map<string, number>()
  const duplicates = new Map<number, 'project' | number>()
  const items: Item[] = []
  const indices: number[] = []
  rows.forEach((row, index) => {
    if (excluded?.has(index)) return
    const source = key(row)
    const match = seen.has(source) ? 'project' : first.get(source)
    if (match !== undefined) {
      duplicates.set(index, match)
      if (!includeDuplicates) return
    } else first.set(source, index)
    items.push(row)
    indices.push(index)
  })
  return { items, indices, duplicates }
}

export type RowSelection = ReturnType<typeof selectRows>

// Map a filtered selection back to the immutable dataset's original row positions.
export function originalIndices(indices: number[], total: number, original?: number[]) {
  if (indices.length === total) return original
  return original ? indices.map(index => original[index]) : indices
}
