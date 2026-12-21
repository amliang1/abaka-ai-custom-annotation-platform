import { useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, History, Inbox, LockKeyhole, MessageSquare, RotateCcw, Send } from 'lucide-react'
import type { Annotation, Decision, ProjectDefinition, Task, User, Workspace } from '../shared/types.ts'
import { pdfPage } from '../shared/pdf.ts'
import { validateAnnotation } from '../server/validation.ts'
import { messageOf, type Write } from './api.ts'
import { AnnotationView } from './AnnotationView.tsx'
import { Checklist, Dialog, ModalityIcon, StatusLabel, taskNumber } from './ui.tsx'

interface WorkProps {
  workspace: Workspace
  users: User[]
  write: Write
  busy: boolean
  dirty: boolean
  setDirty: (dirty: boolean) => void
}

function editable(task: Task) {
  return task.status === 'assigned' || task.status === 'rework'
}

function Thumbnail({ task, project }: { task: Task; project: ProjectDefinition }) {
  const [failed, setFailed] = useState(false)
  const { pdf, modality } = project
  if (pdf) return <span className="thumb pdf-thumb"><small>PDF</small>{pdfPage(pdf, task.source)}</span>
  return (
    <span className="thumb">{modality === 'image' && !failed
      ? <img src={task.source} alt="" onError={() => setFailed(true)} />
      : <ModalityIcon modality={modality} size={20} />}</span>
  )
}

function TaskHistory({ task, users, onClose }: { task: Task; users: User[]; onClose: () => void }) {
  return (
    <Dialog title={`Task history · ${taskNumber(task.number)}`} onClose={onClose}>
      <div className="dialog-content history-list">
        {task.attempts.map(({ submittedAt, annotation, review }, index) => (
          <article key={index}>
            <h3>Submission {index + 1}<StatusLabel status={review ? review.decision === 'pass' ? 'passed' : 'rework' : 'submitted'} /></h3>
            <time dateTime={submittedAt}>{new Date(submittedAt).toLocaleString()}</time>
            {review && <p><strong>{users.find(user => user.id === review.reviewerId)?.name}:</strong> {review.comment}</p>}
            <details><summary>Saved annotation</summary><pre>{JSON.stringify(annotation, null, 2)}</pre></details>
          </article>
        ))}
      </div>
    </Dialog>
  )
}

function TaskPanel({ workspace, task, users, busy, write, setDirty, advance }: WorkProps & {
  task: Task; advance: () => void
}) {
  const { role, project } = workspace
  const latest = task.attempts.at(-1)
  const reviewing = role === 'reviewer'
  const editor = useRef<HTMLFormElement>(null)
  const [annotation, setAnnotation] = useState<Annotation>(() => {
    if (latest) return latest.annotation
    const initial: Annotation = {}
    for (const field of project.fields) {
      if (field.type === 'turns' || field.type === 'boxes') initial[field.id] = []
      if (field.type === 'text') initial[field.id] = ''
    }
    return initial
  })
  const [comment, setComment] = useState('')
  const [history, setHistory] = useState(false)
  const [error, setError] = useState('')
  const previousReview = task.status === 'rework' ? latest?.review : task.attempts.at(-2)?.review
  const worker = users.find(user => user.id === task.workerId)

  async function save(decision?: Decision) {
    if (busy) return
    if (decision && !comment.trim()) return setError('Add a comment explaining your decision.')
    if (!decision) {
      const issue = validateAnnotation(project, annotation)
      if (issue) return setError(issue)
      if (!editor.current?.reportValidity()) return
    }
    try {
      const prefix = `tasks/${task.id}`
      if (decision) {
        await write(`${prefix}/review`, { decision, comment: comment.trim() },
          decision === 'pass' ? 'Task passed.' : `Returned to ${worker?.name} for rework.`)
      } else {
        await write(`${prefix}/submit`, { annotation }, `Task ${taskNumber(task.number)} submitted for review.`)
      }
      advance()
    } catch (problem) {
      setError(messageOf(problem))
    }
  }

  return (
    <section className="task-panel">
      <header className="task-head">
        <span className="task-id">{taskNumber(task.number)}</span>
        <h1 title={task.title}>{task.title}</h1>
        <StatusLabel status={task.status} />
        {reviewing && <span className="byline">by {worker?.name}</span>}
        {latest && <button className="btn quiet history-btn" aria-label="Task history" title="Task history" onClick={() => setHistory(true)}>
          <History size={16} /><span>History</span>
        </button>}
      </header>
      {(task.status === 'rework' || reviewing) && previousReview?.decision === 'fail' && (
        <div className="feedback">
          <MessageSquare size={16} /><p><strong>{reviewing ? 'Previous feedback' : 'Reviewer feedback'}</strong>{previousReview.comment}</p>
        </div>
      )}
      <form className="editor-slot" ref={editor} inert={busy} onSubmit={event => event.preventDefault()}>
        <AnnotationView project={project} task={task} readOnly={reviewing || !editable(task)} annotation={annotation}
          onChange={next => { setAnnotation(next); setDirty(true); setError('') }} />
      </form>
      {error && <div className="form-error task-error" role="alert">{error}</div>}
      <footer className="task-actions">
        {reviewing ? (
          <>
            <textarea aria-label="Review comment" rows={1} placeholder="Explain your decision…" value={comment} disabled={busy}
              onChange={event => { setComment(event.target.value); setDirty(!!event.target.value); setError('') }} />
            <button className="btn" disabled={busy} onClick={() => save('fail')}><RotateCcw size={15} />Return for rework</button>
            <button className="btn primary" disabled={busy} onClick={() => save('pass')}><Check size={17} />Pass</button>
          </>
        ) : editable(task) ? (
          <>
            <span className="action-hint">{task.status === 'rework' ? `Revision ${task.attempts.length + 1}` : 'New annotation'}</span>
            <button className="btn primary" disabled={busy} onClick={() => save()}>
              {task.status === 'rework' ? 'Resubmit for review' : 'Submit for review'}<Send size={15} />
            </button>
          </>
        ) : (
          <>
            <span className="action-hint">{task.status === 'passed' ? <><CircleCheck size={16} />{latest?.review?.comment}</> : <><LockKeyhole size={15} />Waiting for review</>}</span>
            {workspace.tasks.some(editable) && <button className="btn" onClick={advance}>Next open task<ArrowRight size={16} /></button>}
          </>
        )}
      </footer>
      {history && <TaskHistory task={task} users={users} onClose={() => setHistory(false)} />}
    </section>
  )
}

export function Workbench(props: WorkProps) {
  const { workspace: { tasks, role, project }, busy, setDirty, dirty } = props
  const reviewing = role === 'reviewer'
  const [selected, setSelected] = useState<string>()
  const task = tasks.find(item => item.id === selected) ?? tasks.find(editable) ?? tasks[0]
  const index = tasks.indexOf(task)
  function select(id: string) {
    if (busy || id === task.id || (dirty && !window.confirm('Discard your unsaved changes?'))) return
    setDirty(false)
    setSelected(id)
  }
  function advance() {
    const remaining = [...tasks.slice(index + 1), ...tasks.slice(0, index)]
    setSelected(remaining.find(item => reviewing || editable(item))?.id ?? task.id)
  }
  const heading = reviewing ? 'Review queue' : 'My tasks'
  return (
    <main className="workbench">
      <aside className="queue" aria-label={heading}>
        <div className="queue-head"><h2>{heading}</h2><span>{tasks.length}</span></div>
        <nav aria-label="Task list">
          {tasks.map(item => (
            <button key={item.id} className="queue-row" aria-current={item.id === task.id ? 'true' : undefined} onClick={() => select(item.id)}>
              <Thumbnail task={item} project={project} />
              <span className="queue-caption"><strong>{item.title}</strong><span>{taskNumber(item.number)}<StatusLabel status={item.status} /></span></span>
            </button>
          ))}
        </nav>
        <div className="queue-note">
          <h3>{reviewing ? 'Review criteria' : 'Instructions'}</h3>
          {reviewing ? <Checklist checks={project.review.checks} /> : <p>{project.instructions}</p>}
        </div>
        {task && <div className="queue-step">
          <span>{index + 1} of {tasks.length} tasks</span>
          <button className="icon-btn" aria-label="Previous task" disabled={index === 0} onClick={() => select(tasks[index - 1].id)}><ChevronLeft size={17} /></button>
          <button className="icon-btn" aria-label="Next task" disabled={index === tasks.length - 1} onClick={() => select(tasks[index + 1].id)}><ChevronRight size={17} /></button>
        </div>}
      </aside>
      {task && <div className="compact-queue">
        <label>{heading}
          <select aria-label="Select task" value={task.id} onChange={event => select(event.target.value)}>
            {tasks.map(item => <option value={item.id} key={item.id}>{taskNumber(item.number)} {item.title} · {item.status}</option>)}
          </select>
        </label>
        {reviewing && <details><summary>Review criteria</summary><Checklist checks={project.review.checks} /></details>}
      </div>}
      {task ? <TaskPanel key={`${task.id}:${task.status}`} {...props} task={task} advance={advance} />
        : <div className="empty-state"><Inbox size={32} /><h2>{reviewing ? 'Review queue is clear' : 'No assignments yet'}</h2>
            <p>{reviewing ? 'Submitted work will appear here.' : 'An admin can assign you a task from the project queue.'}</p></div>}
    </main>
  )
}
