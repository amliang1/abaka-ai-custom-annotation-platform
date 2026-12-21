import type { ProjectDefinition } from './types.ts'

export function pdfPage(pdf: ProjectDefinition['pdf'], source: string) {
  return pdf?.pages.find(page => source === `${pdf.file}#page=${page}`)
}
