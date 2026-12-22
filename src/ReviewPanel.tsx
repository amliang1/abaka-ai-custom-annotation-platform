import { useEffect, useId, useRef, useState } from 'react'
import { Check, RefreshCw, RotateCcw } from 'lucide-react'
import type { ReviewRequest } from '../shared/projects.ts'
import type { CriterionResult, Decision, ReviewInput, Task } from '../shared/types.ts'
import { recommendReview } from '../shared/validation.ts'
import { emptyRubric, Rubric } from './Rubric.tsx'
import { ApiError, messageOf, type Write } from './api.ts'

interface Props {
  task: Task
  checks?: string[]
  workerName?: string
  write: Write
  busy: boolean
  setDirty: (dirty: boolean) => void
  advance: () => void
  reload: (input: ReviewInput) => Promise<void>
}

export function ReviewPanel({ task, checks, workerName, write, busy, setDirty, advance, reload }: Props) {
  const [comment, setComment] = useState('')
  const commentInput = useRef<HTMLTextAreaElement>(null)
  const hintId = useId()
  const [rubric, setRubric] = useState(() => emptyRubric(checks ?? []))
  const { results, overrideReason } = rubric
  const override = overrideReason !== undefined
  const [conflict, setConflict] = useState<{ message: string; input: ReviewInput }>()
  const [error, setError] = useState('')
  const locked = busy || !!conflict
  const dirty = !!comment || results.some(result => result.mark || result.note)
  useEffect(() => { setDirty(dirty) }, [dirty, setDirty])

  const marked = results.filter(result => result.mark).length
  const suggested = recommendReview(results)
  const opposite = suggested === 'pass' ? 'fail' : 'pass'
  const decision = override ? opposite : suggested

  async function submit(action: Decision) {
    if (locked) return
    if (!comment.trim()) {
      commentInput.current?.focus()
      return setError('Add a comment explaining your decision.')
    }
    const input: ReviewInput = { decision: action, comment: comment.trim() }
    if (checks) {
      if (!suggested || !results.every((result): result is CriterionResult => !!result.mark)) return
      input.results = results.map(({ mark, note }) => note?.trim() ? { mark, note: note.trim() } : { mark })
      if (override) input.overrideReason = overrideReason.trim()
    }
    setError('')
    try {
      const request: ReviewRequest = { ...input, expectedAttempt: task.attempts.length }
      await write(`tasks/${task.id}/review`, request,
        action === 'pass' ? 'Task passed.' : `Returned to ${workerName} for rework.`)
      advance()
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 409) setConflict({ message: problem.message, input })
      else setError(messageOf(problem))
    }
  }

  async function refresh() {
    if (!conflict || busy) return
    setError('')
    try {
      await reload(conflict.input)
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Couldn’t refresh the queue. Your review is still here. Try again.')
    }
  }

  const message = <>
    {conflict && <div className="feedback review-warning" role="alert"><p><strong>Review not saved</strong>{conflict.message}</p></div>}
    {error && <div className="form-error task-error" role="alert">{error}</div>}
  </>
  const refreshButton = <button className="btn primary" type="button" disabled={busy} onClick={refresh}>
    <RefreshCw size={15} />Refresh review queue
  </button>
  const commentField = <textarea ref={commentInput} aria-label="Review comment" rows={checks ? 2 : 1} placeholder="Explain your decision…"
    value={comment} disabled={busy} readOnly={!!conflict} required onChange={event => { setComment(event.target.value); setError('') }} />

  if (!checks) return <>
    {message}
    <footer className="task-actions">
      {commentField}
      {conflict ? refreshButton : <>
        <button className="btn" disabled={busy} onClick={() => submit('fail')}><RotateCcw size={15} />Return for rework</button>
        <button className="btn primary" disabled={busy} onClick={() => submit('pass')}><Check size={17} />Pass</button>
      </>}
    </footer>
  </>

  const missing = override && !overrideReason.trim() ? 'Add an override reason.'
    : !comment.trim() ? 'Add a review comment.' : ''
  return <aside className="structured-review" aria-label="Structured review">
    <header><h2>Review criteria</h2><span>{marked} of {checks.length} marked</span></header>
    <div className="review-scroll" onChange={() => setError('')}>
      <Rubric checks={checks} value={rubric} onChange={setRubric} disabled={locked} />
      <label className="review-text">Review comment{commentField}</label>
    </div>
    {message}
    <footer>
      {!conflict && decision && missing && <p id={hintId} role="status">{missing}</p>}
      {conflict ? refreshButton : <button className="btn primary" type="button"
        aria-describedby={decision && missing ? hintId : undefined}
        disabled={busy || !decision || !!missing} onClick={() => decision && submit(decision)}>
        {!decision ? 'Submit review' : decision === 'pass' ? <><Check size={16} />{override ? 'Override and pass' : 'Pass'}</>
          : <><RotateCcw size={15} />{override ? 'Override and return for rework' : 'Return for rework'}</>}
      </button>}
    </footer>
  </aside>
}
