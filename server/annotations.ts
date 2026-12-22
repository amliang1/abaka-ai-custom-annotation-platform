import type { DatabaseSync } from 'node:sqlite'
import type { AnnotationFormat, ApprovedAnnotation, Attempt, DatasetPin, ProjectDefinition } from '../shared/types.ts'
import { check } from './errors.ts'

export function approvedAnnotations(db: DatabaseSync, project: ProjectDefinition, pins: DatasetPin[]) {
  // Passing is terminal. Snapshot the numbers so a long download includes exactly
  // these approvals, without holding a SQLite cursor open across network writes.
  const approved = db.prepare("SELECT number FROM tasks WHERE projectId = ? AND status = 'passed' ORDER BY number")
    .all(project.id)
  const read = db.prepare(`SELECT id, title, source, json_array_length(attempts) AS attempt,
    json_extract(attempts, '$[#-1]') AS latest FROM tasks WHERE projectId = ? AND number = ?`)

  function* records(): Generator<ApprovedAnnotation> {
    let pinIndex = 0
    for (const row of approved) {
      const number = Number(row.number)
      // Both sequences are ordered. Gaps in approvals must not renumber dataset rows.
      while (pinIndex < pins.length && number >= pins[pinIndex].firstTask + pins[pinIndex].count) pinIndex++
      const pin = pins[pinIndex]
      check(pin && number >= pin.firstTask, 500, 'Missing dataset provenance for an approved task.')
      const offset = number - pin.firstTask
      const task = read.get(project.id, number)!
      const { annotation, review } = JSON.parse(String(task.latest)) as Attempt
      check(review?.decision === 'pass', 500, 'Missing approval for the latest submission.')
      // Select the public fields explicitly. Review prose and identities stay in history.
      yield {
        projectId: project.id, taskId: String(task.id), taskNumber: number, title: String(task.title),
        modality: project.modality, source: String(task.source),
        dataset: { id: pin.datasetId, version: pin.version, rowIndex: pin.indices?.[offset] ?? offset },
        annotation,
        review: {
          mode: project.review.mode ?? 'simple', decision: review.decision, recommendation: review.recommendation ?? null,
          overridden: !!review.overrideReason, attempt: Number(task.attempt), reviewedAt: review.reviewedAt,
        },
      }
    }
  }
  return { count: approved.length, records: records() }
}

export function* encodeAnnotations(records: Iterable<ApprovedAnnotation>, format: AnnotationFormat) {
  if (format === 'jsonl') {
    for (const record of records) yield JSON.stringify(record) + '\n'
    return
  }
  let first = true
  yield '['
  for (const record of records) {
    yield first ? '\n' : ',\n'
    yield '  ' + JSON.stringify(record, null, 2).replaceAll('\n', '\n  ')
    first = false
  }
  yield first ? ']\n' : '\n]\n'
}
