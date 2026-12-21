import { useState, type FormEvent } from 'react'
import { Download } from 'lucide-react'
import type { ProjectDefinition } from '../shared/types.ts'
import { api, messageOf } from './api.ts'
import { Dialog } from './ui.tsx'

interface Props {
  userId: string
  project: ProjectDefinition
  close: () => void
}

export function ExportProject({ userId, project, close }: Props) {
  const [includeItems, setIncludeItems] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const file = await api.exportProject(userId, project.id, includeItems)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }))
      link.download = `${project.id}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      close()
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Export project" onClose={() => { if (!busy) close() }}>
      <form onSubmit={submit}>
        <div className="dialog-content import-body">
          <h3>{project.name}</h3>
          <p>Download the instructions, fields, review criteria and member roles as a reusable JSON definition. Assignments, annotations and review history stay in the original project.</p>
          <label className="export-items"><input type="checkbox" checked={includeItems} onChange={event => setIncludeItems(event.target.checked)} />Include source items</label>
          <p>{includeItems ? 'Includes item titles and source text or media paths. Media files are not embedded.' : 'The new project will start with an empty queue.'}</p>
          {error && <div className="form-error" role="alert">{error}</div>}
        </div>
        <footer className="dialog-actions">
          <button className="btn" type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="btn primary" type="submit" disabled={busy}>
            <Download size={16} />Download JSON
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
