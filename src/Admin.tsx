import { useState, type FormEvent } from 'react'
import { FilePlus2, Plus, Search, Upload } from 'lucide-react'
import type { Item, ProjectDefinition, Task, Workspace } from '../shared/types.ts'
import { messageOf, type Write } from './api.ts'
import { Dialog, ModalityIcon, statuses, StatusLabel, taskNumber } from './ui.tsx'

function ImportItems({ project, example, write, busy, close }: {
  project: ProjectDefinition; example?: string; write: Write; busy: boolean; close: () => void
}) {
  const [batch, setBatch] = useState(false)
  const [title, setTitle] = useState('')
  const [source, setSource] = useState('')
  const [json, setJson] = useState('')
  const [error, setError] = useState('')
  const text = project.modality === 'text'
  const { pdf } = project
  const mediaExample = pdf ? `${pdf.file}#page=${pdf.pages[0]}` : example ?? `https://example.com/sample.${project.modality === 'audio' ? 'wav' : 'jpg'}`
  const sample = JSON.stringify([{ title: pdf ? 'Question 1' : 'Item 1', source: text ? 'Your text here' : mediaExample }], null, 2)

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      const items: Item[] = batch ? JSON.parse(json) : [{ title: title.trim(), source: source.trim() }]
      if (!Array.isArray(items) || !items.length) throw new Error('Provide a nonempty JSON array of items.')
      await write('items', { items }, `${items.length} ${items.length === 1 ? 'task' : 'tasks'} created. Assign a worker to get started.`)
      close()
    } catch (problem) {
      setError(problem instanceof SyntaxError ? 'Invalid JSON. Check the quotes, commas and brackets.' : messageOf(problem))
    }
  }
  return (
    <Dialog title="Add items" onClose={() => { if (!busy) close() }}>
      <form onSubmit={submit}>
        <div className="dialog-content import-body">
          <div className="mode-switch">
            <button type="button" aria-pressed={!batch} onClick={() => { setBatch(false); setError('') }}>Single item</button>
            <button type="button" aria-pressed={batch} onClick={() => { setBatch(true); setError('') }}>JSON batch</button>
          </div>
          <p>Each item creates one unassigned task in <strong>{project.name}</strong>.</p>
          {batch ? (
            <>
              <label className="form-control"><strong>Items</strong>
                <textarea className="json-input" required rows={8} value={json} placeholder={sample} onChange={event => setJson(event.target.value)} />
              </label>
              <label className="file-label"><Upload size={15} />Load JSON file
                <input type="file" accept=".json,application/json" onChange={async event => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  try { setJson(await file.text()); setError('') } catch { setError('Could not read this file.') }
                }} />
              </label>
            </>
          ) : (
            <>
              <label className="form-control"><strong>Task title</strong>
                <input required type="text" value={title} onChange={event => setTitle(event.target.value)} placeholder={pdf ? 'Identify the target, e.g. Question 1' : 'Give this item a short name'} />
              </label>
              <label className="form-control"><strong>{pdf ? 'PDF page' : text ? 'Source text' : project.modality === 'image' ? 'Image source' : 'Audio source'}</strong>
                {pdf ? <select aria-label="PDF page" required value={source} onChange={event => setSource(event.target.value)}>
                  <option disabled value="">Select a page in the original PDF</option>
                  {pdf.pages.map(page => <option key={page} value={`${pdf.file}#page=${page}`}>PDF page {page}</option>)}
                </select> : text ? <textarea required rows={6} value={source} onChange={event => setSource(event.target.value)} placeholder="Paste the text to annotate" />
                  : <input required type="text" value={source} onChange={event => setSource(event.target.value)} placeholder="https://… or /local-file" />}
              </label>
            </>
          )}
          {pdf ? <p>Use the page index in the <a href={source || pdf.file} target="_blank" rel="noreferrer">original PDF</a>, not the printed page number. Name one target per task.</p>
            : !text && <p>Use a direct HTTPS media URL or a path served by this app, such as <code>{mediaExample}</code>.</p>}
          {error && <div className="form-error" role="alert">{error}</div>}
        </div>
        <footer className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}><FilePlus2 size={16} />{batch ? 'Create tasks' : 'Create task'}</button>
        </footer>
      </form>
    </Dialog>
  )
}

function Metrics({ tasks }: { tasks: Task[] }) {
  const count = (status: Task['status']) => tasks.filter(task => task.status === status).length
  const passed = count('passed')
  const decisions = tasks.flatMap(task => task.attempts).filter(attempt => attempt.review).length
  return (
    <dl className="metrics">
      <div><dt>All tasks</dt><dd>{tasks.length}</dd><small>{count('unassigned')} unassigned</small></div>
      <div><dt>In review</dt><dd>{count('submitted')}</dd><small>{count('rework')} returned for rework</small></div>
      <div><dt>Progress</dt><dd>{tasks.length ? Math.round(passed / tasks.length * 100) : 0}%</dd><small>{passed} of {tasks.length} passed</small></div>
      <div><dt>Pass rate</dt><dd>{decisions ? `${Math.round(passed / decisions * 100)}%` : '–'}</dd><small>{passed} {passed === 1 ? 'pass' : 'passes'} / {decisions} {decisions === 1 ? 'decision' : 'decisions'}</small></div>
    </dl>
  )
}

export function Admin({ workspace: { project, workers, tasks }, write, busy }: {
  workspace: Workspace; write: Write; busy: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const workerName = (task: Task) => workers.find(worker => worker.id === task.workerId)?.name
  const visible = tasks.filter(task => (!status || task.status === status)
    && `${taskNumber(task.number)} ${task.title} ${workerName(task) ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))

  async function assign(task: Task, workerId: string) {
    setError('')
    try {
      await write(`tasks/${task.id}/assign`, { workerId }, `Assigned ${taskNumber(task.number)} to ${workers.find(worker => worker.id === workerId)?.name}.`)
    } catch (problem) {
      setError(messageOf(problem))
    }
  }

  return (
    <main className="admin">
      <div className="admin-inner">
        <header className="admin-head">
          <div><p className="eyebrow">{project.name}</p><h1>Task management</h1></div>
          <button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} />Add items</button>
        </header>
        <Metrics tasks={tasks} />
        <div className="table-tools">
          <label className="search"><Search size={16} /><input type="search" aria-label="Search tasks" placeholder="Search tasks or workers" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <select value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {error && <div role="alert" className="form-error">{error}</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Task</th><th>Status</th><th>Worker</th><th>Submissions</th></tr></thead>
            <tbody>{visible.map(task => (
              <tr key={task.id}>
                <td><div className="task-cell"><ModalityIcon modality={project.modality} /><span className="task-id">{taskNumber(task.number)}</span>{task.title}</div></td>
                <td><StatusLabel status={task.status} /></td>
                <td>{task.workerId ? workerName(task) : (
                  <select className="assign" value="" disabled={busy} aria-label={`Assign ${task.title}`} onChange={event => assign(task, event.target.value)}>
                    <option disabled value="">Assign worker</option>
                    {workers.map(worker => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
                  </select>
                )}</td>
                <td>{task.attempts.length}</td>
              </tr>
            ))}</tbody>
          </table>
          {!visible.length && <div className="empty-table">{tasks.length ? 'No matching tasks. Try another search or filter.' : 'Add items to create the first tasks.'}</div>}
        </div>
      </div>
      {adding && <ImportItems project={project} example={tasks[0]?.source} busy={busy} write={write} close={() => { setAdding(false); setQuery(''); setStatus('') }} />}
    </main>
  )
}
