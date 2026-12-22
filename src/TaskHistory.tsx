import type { Review, Task, User } from '../shared/types.ts'
import { recommendReview } from '../shared/validation.ts'
import { markLabels } from './Rubric.tsx'
import { Dialog, StatusLabel, taskNumber } from './ui.tsx'

export function ReviewResults({ checks, review }: { checks: string[]; review: Pick<Review, 'results' | 'recommendation' | 'overrideReason'> }) {
  if (!review.results) return null
  const suggested = review.recommendation ?? recommendReview(review.results)
  return <div className="review-results">
    {suggested && <div className="review-outcome">
      Suggested decision · {suggested === 'pass' ? 'Pass' : 'Return for rework'}
      {review.overrideReason && <strong>Overridden</strong>}
    </div>}
    {review.overrideReason && <div className="review-reason"><b>Override reason</b> {review.overrideReason}</div>}
    <ol>
      {review.results.map(({ mark, note }, index) => <li key={index}>
        <span data-mark={mark}>{markLabels[mark]}</span>
        <div>{checks[index]}{note && <div className="criterion-note">{note}</div>}</div>
      </li>)}
    </ol>
  </div>
}

export function TaskHistory({ task, checks, users, onClose }: { task: Task; checks: string[]; users: User[]; onClose: () => void }) {
  return (
    <Dialog title={`Task history · ${taskNumber(task.number)}`} className="task-history" onClose={onClose}>
      <div className="dialog-content history-list">
        {task.attempts.map(({ submittedAt, annotation, review }, index) => (
          <article key={index}>
            <h3>Submission {index + 1}<StatusLabel status={review ? review.decision === 'pass' ? 'passed' : 'rework' : 'submitted'} /></h3>
            <time dateTime={submittedAt}>{new Date(submittedAt).toLocaleString()}</time>
            {review && <>
              <p><strong>{users.find(user => user.id === review.reviewerId)?.name}:</strong> {review.comment}</p>
              <ReviewResults review={review} checks={checks} />
            </>}
            <details><summary>Saved annotation</summary><pre>{JSON.stringify(annotation, null, 2)}</pre></details>
          </article>
        ))}
      </div>
    </Dialog>
  )
}
