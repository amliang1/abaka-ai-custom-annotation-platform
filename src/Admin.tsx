import { useState, type FormEvent } from 'react'
import { Database, FilePlus2, Plus, Search } from 'lucide-react'
import type { ProjectDefinition, Task, Workspace } from '../shared/types.ts'
import { messageOf, type Write } from './api.ts'
import { importForm, newBatch, selectedItems } from './imports.ts'
import { SourceInputs } from './SourceInputs.tsx'
import { Dialog, ModalityIcon, statuses, StatusLabel, taskNumber } from './ui.tsx'

function ImportItems({ userId, project, write, busy, close }: {
  userId: string; project: ProjectDefinition; write: Write; busy: boolean; close: () => void
}) {
  const [batch, setBatch] = useState(newBatch)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const items = selectedItems(batch)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || reading || !items.length) return
    try {
      const form = importForm({ ...project, items }, batch)
      await write('items', form, `${items.length} ${items.length === 1 ? 'task' : 'tasks'} created. Assign a worker to get started.`)
      close()
    } catch (problem) {
      setError(messageOf(problem))
    }
  }
  return (
    <Dialog title="Add items" onClose={() => { if (!busy) close() }}>
      <form onSubmit={submit}>
        <div className="dialog-content import-body" inert={busy || reading}>
          <SourceInputs userId={userId} project={project} batch={batch} reading={reading} setReading={setReading} setError={setError}
            onChange={next => { setBatch(next); setError('') }} />
          {error && <div className="form-error" role="alert">{error}</div>}
        </div>
        <footer className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy || reading || !items.length}><FilePlus2 size={16} />
            {busy ? 'Creating…' : items.length ? `Create ${items.length} ${items.length === 1 ? 'task' : 'tasks'}` : 'Create tasks'}
          </button>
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

export function Admin({ userId, workspace: { project, workers, tasks, datasets }, write, busy }: {
  userId: string; workspace: Workspace; write: Write; busy: boolean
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
        {!!datasets?.length && <details className="project-datasets">
          <summary><Database size={14} />{datasets.length === 1 ? `${datasets[0].name} · v${datasets[0].version}` : `${datasets.length} pinned imports`}</summary>
          {datasets.map(pin => <div key={pin.firstTask}>
            <span>{pin.name} · v{pin.version}</span>
            <span>{taskNumber(pin.firstTask)}{pin.count > 1 && ` to ${taskNumber(pin.firstTask + pin.count - 1)}`}</span>
          </div>)}
        </details>}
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
      {adding && <ImportItems userId={userId} project={project} busy={busy} write={write} close={() => { setAdding(false); setQuery(''); setStatus('') }} />}
    </main>
  )
}
