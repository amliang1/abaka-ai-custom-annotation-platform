import type { Box, Problem, ProjectDefinition } from './types.ts'

export function pdfPage(pdf: ProjectDefinition['pdf'], source: string) {
  return pdf?.pages.find(page => source === `${pdf.file}#page=${page}`)
}

export function groupsByProblem({ pdf, fields }: ProjectDefinition) {
  if (!pdf) return false
  if (pdf.groupByProblem !== undefined) return pdf.groupByProblem
  const required = fields.find(field => field.type === 'boxes')?.requiredClasses
  return !!required?.includes('Question') && required.includes('Answer')
}

export function problemGroups(title: string, regions: Box[] | Problem[]): Problem[] {
  if (regions.length && 'boxes' in regions[0]) return regions as Problem[]
  const number = Number(/\b(?:Q(?:uestion)?|Problem)\s*#?\s*(\d+)/i.exec(title)?.[1])
  return [{ number: Number.isSafeInteger(number) && number > 0 ? number : 1, boxes: regions as Box[] }]
}
