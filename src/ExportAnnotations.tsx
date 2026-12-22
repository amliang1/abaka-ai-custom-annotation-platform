import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Download } from 'lucide-react'
import type { AnnotationFormat, AnnotationPreview, ProjectDefinition } from '../shared/types.ts'
import { api, ApiError, messageOf } from './api.ts'
import { download } from './download.ts'
import { Dialog, taskNumber } from './ui.tsx'

interface Props {
  userId: string
  project: ProjectDefinition
  close: () => void
}

export function ExportAnnotations({ userId, project, close }: Props) {
  const [format, setFormat] = useState<AnnotationFormat>('json')
  const [preview, setPreview] = useState<AnnotationPreview | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const transfer = useRef<AbortController>(null)

  useEffect(() => {
    let active = true
    api.previewAnnotations(userId, project.id).then(
      data => { if (active) setPreview(data) },
      problem => {
        if (!active) return
        setPreview(null)
        setError(messageOf(problem))
      },
    )
    return () => {
      active = false
      transfer.current?.abort()
    }
  }, [userId, project.id, refresh])

  function reload() {
    setPreview(undefined)
    setError('')
    setRefresh(value => value + 1)
  }

  function cancel() {
    transfer.current?.abort()
    close()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !preview?.count) return
    const controller = new AbortController()
    transfer.current = controller
    setBusy(true)
    setError('')
    try {
      const file = await api.exportAnnotations(userId, project.id, format, preview.count, controller.signal)
      if (controller.signal.aborted) return
      download(file, `${project.id}-approved.${format}`)
      close()
    } catch (problem) {
      if (controller.signal.aborted) return
      if (problem instanceof ApiError && problem.status === 409) reload()
      setError(messageOf(problem))
    } finally {
      transfer.current = null
      setBusy(false)
    }
  }

  return (
    <Dialog title="Export annotations" className="annotation-export" onClose={cancel}>
      <form onSubmit={submit}>
        <div className="dialog-content import-body">
          <div className="export-summary" aria-live="polite">
            <h3>{project.name}</h3>
            {preview && <span className={preview.count ? 'status status-passed' : 'status'}>{preview.count} approved</span>}
          </div>
          {preview === undefined && <p role="status">Checking approved tasks…</p>}
          {preview && !preview.count && <p>No approved annotations yet. Tasks become available here when a reviewer marks them as passed.</p>}
          {preview?.first && <>
            <p>All passed tasks in this project, regardless of table filters. Each record includes the source, dataset version and row, final annotation and review decision.
              {project.modality !== 'text' && ' Media are linked by path or URL.'}</p>
            <fieldset className="form-control" disabled={busy}>
              <legend>File format</legend>
              <div className="choices">
                {(['json', 'jsonl'] as const).map(value => (
                  <label key={value}>
                    <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} />
                    {value.toUpperCase()}
                    <small>{value === 'json' ? 'One array' : 'One record per line'}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <p>Excludes drafts, earlier submissions, user identities and reviewer notes.</p>
            <details>
              <summary>Preview first record · {taskNumber(preview.first.taskNumber)}</summary>
              <pre tabIndex={0} aria-label="First approved record">{JSON.stringify(preview.first, null, 2)}</pre>
            </details>
          </>}
          {error && <div className="form-error" role="alert">{error}</div>}
        </div>
        <footer className="dialog-actions">
          <button className="btn" type="button" onClick={cancel}>Cancel</button>
          {preview === null ? <button className="btn primary" type="button" onClick={reload}>Retry preview</button> : (
            <button className="btn primary" type="submit" disabled={busy || !preview?.count}>
              <Download size={16} />{busy ? 'Preparing…' : `Download ${format.toUpperCase()}`}
            </button>
          )}
        </footer>
      </form>
    </Dialog>
  )
}
