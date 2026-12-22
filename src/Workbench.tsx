import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, CircleCheck, History, Inbox, LockKeyhole, MessageSquare, Save, Send, X } from 'lucide-react'
import type { ProjectDefinition, ReviewInput, Task, User, Workspace } from '../shared/types.ts'
import { groupsByProblem, pdfPage } from '../shared/pdf.ts'
import { draftRevision, initialAnnotation } from '../shared/validation.ts'
import { ApiError, messageOf, type Write } from './api.ts'
import { AnnotationView, validateEditor } from './AnnotationView.tsx'
import { ReviewPanel } from './ReviewPanel.tsx'
import { ReviewResults, TaskHistory } from './TaskHistory.tsx'
import { Checklist, ModalityIcon, StatusLabel, taskNumber } from './ui.tsx'

interface WorkProps {
  workspace: Workspace
  users: User[]
  write: Write
  busy: boolean
  dirty: boolean
  setDirty: (dirty: boolean) => void
  refreshWorkspace: () => void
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

function TaskPanel({ workspace, task, users, busy, write, dirty, setDirty, advance, reload, refreshWorkspace }: WorkProps & {
  task: Task; advance: () => void; reload: (input: ReviewInput) => Promise<void>
}) {
  const { role, project } = workspace
  const latest = task.attempts.at(-1)
  const reviewing = role === 'reviewer'
  const editor = useRef<HTMLFormElement>(null)
  const draftButton = useRef<HTMLButtonElement>(null)
  const [annotation, setAnnotation] = useState(() => initialAnnotation(project, task, task.draft?.annotation ?? latest?.annotation))
  const structured = reviewing && project.review.mode === 'structured'
  const [history, setHistory] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')
  const [revision, setRevision] = useState(() => draftRevision(task))
  const previousReview = task.status === 'rework' ? latest?.review : task.attempts.at(-2)?.review
  const worker = users.find(user => user.id === task.workerId)

  useEffect(() => {
    if (!draftButton.current) return
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (!event.repeat) draftButton.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  async function save(action: 'draft' | 'submit') {
    if (busy || conflict) return
    setError('')
    try {
      const issue = validateEditor(editor.current, project, annotation, action)
      if (issue) return setError(issue)
      const expected = { attempts: task.attempts.length, draft: revision }
      if (action === 'draft') {
        await write(`tasks/${task.id}/draft`, { annotation, expected }, `Draft saved for ${taskNumber(task.number)}.`)
        setRevision(revision + 1)
        return
      }
      if (!editor.current?.reportValidity()) return
      await write(`tasks/${task.id}/submit`, { annotation, expected }, `Task ${taskNumber(task.number)} submitted for review.`)
      advance()
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 409) return setConflict(problem.message)
      setError(messageOf(problem))
    }
  }

  return (
    <>
      <header className="task-head">
        <span className="task-id">{taskNumber(task.number)}</span>
        <h1 title={task.title}>{task.title}</h1>
        {reviewing ? <>
          <span className="status status-submitted">Submission {task.attempts.length}</span>
          <span className="byline">by {worker?.name}</span>
        </> : <StatusLabel status={task.status} />}
        {latest && <button className="btn quiet history-btn" aria-label="Task history" title="Task history" onClick={() => setHistory(true)}>
          <History size={16} /><span>History</span>
        </button>}
      </header>
      {(task.status === 'rework' || reviewing) && previousReview?.decision === 'fail' && (
        <div className="feedback">
          <MessageSquare size={16} /><div>
            <p><strong>{reviewing ? 'Previous feedback' : 'Reviewer feedback'}</strong>{previousReview.comment}</p>
            {previousReview.results && <details>
              <summary>Review details{previousReview.overrideReason ? ' · Overridden' : ''}</summary>
              <ReviewResults review={previousReview} checks={project.review.checks} />
            </details>}
          </div>
        </div>
      )}
      <div className={structured ? 'review-layout' : 'task-content'}>
        <form className="editor-slot" ref={editor} inert={busy} onSubmit={event => event.preventDefault()}>
          <AnnotationView project={project} task={task} readOnly={reviewing || !editable(task)} annotation={annotation}
            onChange={next => { setAnnotation(next); setDirty(true); setError('') }} />
        </form>
        {reviewing && <ReviewPanel task={task} checks={structured ? project.review.checks : undefined} workerName={worker?.name}
          busy={busy} write={write} setDirty={setDirty} advance={advance} reload={reload} />}
      </div>
      {error && <div className="form-error task-error" role="alert">{error}</div>}
      {conflict && <div className="form-error task-error" role="alert">
        {conflict} <button type="button" disabled={busy} onClick={refreshWorkspace}>Refresh workspace</button>
      </div>}
      {!reviewing && <footer className="task-actions">
        {editable(task) ? (
          <>
            <span className="action-hint draft-state" aria-live="polite">
              {dirty ? 'Unsaved changes' : conflict ? 'Outdated copy' : task.draft ? <><CircleCheck size={15} />Draft saved
                <time dateTime={task.draft.savedAt}>{new Date(task.draft.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></>
                : task.status === 'rework' ? `Revision ${task.attempts.length + 1}` : 'New annotation'}
            </span>
            <button ref={draftButton} className="btn save-draft" disabled={busy || !dirty || !!conflict} onClick={() => save('draft')}
              title="Save draft (⌘S / Ctrl+S)" aria-keyshortcuts="Meta+S Control+S"><Save size={15} />Save draft</button>
            <button className="btn primary" disabled={busy || !!conflict} onClick={() => save('submit')}>
              {task.status === 'rework' ? 'Resubmit for review' : 'Submit for review'}<Send size={15} />
            </button>
          </>
        ) : (
          <>
            <span className="action-hint">{task.status === 'passed' ? <><CircleCheck size={16} />{latest?.review?.comment}</> : <><LockKeyhole size={15} />Waiting for review</>}</span>
            {workspace.tasks.some(editable) && <button className="btn" onClick={advance}>Next open task<ArrowRight size={16} /></button>}
          </>
        )}
      </footer>}
      {history && <TaskHistory checks={project.review.checks} task={task} users={users} onClose={() => setHistory(false)} />}
    </>
  )
}

export function Workbench(props: WorkProps & { refreshQueue: () => Promise<void> }) {
  const { workspace: { tasks, role, project }, busy, setDirty, dirty } = props
  const reviewing = role === 'reviewer'
  const structured = reviewing && project.review.mode === 'structured'
  const [unsent, setUnsent] = useState<{ number: number; attempt: number; input: ReviewInput }>()
  const reference = useRef<HTMLElement>(null)
  useEffect(() => { reference.current?.focus() }, [unsent])
  const [selected, setSelected] = useState(() => tasks.filter(item => item.draft)
    .sort((first, second) => second.draft!.savedAt.localeCompare(first.draft!.savedAt))[0]?.id)
  const task = tasks.find(item => item.id === selected) ?? tasks.find(editable) ?? tasks[0]
  const index = tasks.indexOf(task)
  async function reload(input: ReviewInput) {
    await props.refreshQueue()
    setSelected(task.id)
    setUnsent({ number: task.number, attempt: task.attempts.length, input })
  }
  function select(id: string) {
    if (busy || id === task.id || (dirty && !window.confirm('Discard your unsaved changes?'))) return
    setDirty(false)
    setSelected(id)
  }
  function advance() {
    if (unsent?.number === task.number) setUnsent(undefined)
    const remaining = [...tasks.slice(index + 1), ...tasks.slice(0, index)]
    setSelected(remaining.find(item => reviewing || editable(item))?.id ?? task.id)
  }
  const heading = reviewing ? 'Review queue' : 'My tasks'
  return (
    <main className="workbench" data-structured={structured}>
      <aside className="queue" aria-label={heading}>
        <div className="queue-head"><h2>{heading}</h2><span>{tasks.length}</span></div>
        <nav aria-label="Task list">
          {tasks.map(item => (
            <button key={item.id} className="queue-row" aria-current={item.id === task.id ? 'true' : undefined} onClick={() => select(item.id)}>
              <Thumbnail task={item} project={project} />
              <span className="queue-caption"><strong>{item.title}</strong><span>{taskNumber(item.number)}<StatusLabel status={item.status} />{item.draft && <small>Draft</small>}</span></span>
            </button>
          ))}
        </nav>
        <div className="queue-note">
          <h3>{reviewing && !structured ? 'Review criteria' : 'Instructions'}</h3>
          {reviewing && !structured ? <Checklist checks={project.review.checks} />
            : groupsByProblem(project) && project.pdf?.groupByProblem === undefined ? <>
              <p>Start with the problem in the title. Use Add problem for each additional problem on the page. Keep its Question, Answer and any supporting figures together.</p>
              <details><summary>Original instructions</summary><p>{project.instructions}</p></details>
            </> : <p>{project.instructions}</p>}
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
            {tasks.map(item => <option value={item.id} key={item.id}>{taskNumber(item.number)} {item.title} · {item.status}{item.draft && ' · Draft'}</option>)}
          </select>
        </label>
        {reviewing && !structured && <details><summary>Review criteria</summary><Checklist checks={project.review.checks} /></details>}
      </div>}
      <section className="task-panel">
        {unsent && <div className="unsent-review" role="status">
          <details open={!task || task.number === unsent.number}>
            <summary ref={reference}>Your unsent {structured ? 'review' : 'comment'} · {taskNumber(unsent.number)} · Submission {unsent.attempt}</summary>
            <div className="unsent-content">
              {structured && <strong>Unsent decision · {unsent.input.decision === 'pass' ? 'Pass' : 'Return for rework'}</strong>}
              <p>{unsent.input.comment}</p>
              <ReviewResults checks={project.review.checks} review={unsent.input} />
            </div>
          </details>
          <button className="icon-btn" aria-label={structured ? 'Dismiss unsent review' : 'Dismiss unsent comment'} onClick={() => setUnsent(undefined)}><X size={16} /></button>
        </div>}
        {task ? <TaskPanel key={`${task.id}:${task.status}:${task.attempts.length}`} {...props} task={task} advance={advance} reload={reload} />
          : <div className="empty-state"><Inbox size={32} /><h2>{reviewing ? 'Review queue is clear' : 'No assignments yet'}</h2>
              <p>{reviewing ? 'Submitted work will appear here.' : 'An admin can assign you a task from the project queue.'}</p></div>}
      </section>
    </main>
  )
}
