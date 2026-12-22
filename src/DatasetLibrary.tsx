import { useState } from 'react'
import { ArrowLeft, FilePlus2, Plus } from 'lucide-react'
import { sourceType } from '../shared/imports.ts'
import type { DatasetSummary, DatasetVersion, MediaAliases, SourceConfig } from '../shared/types.ts'
import { api, messageOf } from './api.ts'
import { DatasetCatalog, sourceLabels } from './DatasetCatalog.tsx'
import { newBatch, publicationForm, selectBatch } from './imports.ts'
import { SourceInputs } from './SourceInputs.tsx'
import { Dialog } from './ui.tsx'

type View = { kind: 'browse'; notice?: string } | { kind: 'preview'; dataset: DatasetVersion; latest: DatasetSummary }
  | { kind: 'publish'; base?: DatasetSummary }

function sourceConfig(type: string): SourceConfig {
  if (type === 'pdf') return { modality: 'image', pdf: { file: '', pages: [1] } }
  return { modality: type === 'audio' || type === 'image' ? type : 'text' }
}

function PublishDataset({ userId, base, back, setBusy, mediaAliases }: {
  userId: string; base?: DatasetSummary; back: (notice?: string) => void; setBusy: (value: boolean) => void; mediaAliases?: MediaAliases
}) {
  const [name, setName] = useState(base?.name ?? '')
  const [config, setConfig] = useState<SourceConfig>(() => base ? { modality: base.modality, pdf: base.pdf } : sourceConfig('text'))
  const [batch, setBatch] = useState(newBatch)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const selection = selectBatch(config, batch, mediaAliases)
  const count = selection.items.length

  async function publish() {
    if (!count || !name.trim() || saving || reading) return
    setBusy(true)
    setSaving(true)
    setError('')
    try {
      const result = await api.publish(userId, publicationForm(config, batch, selection.items, name, base))
      back(`${name.trim()} · v${result.version} saved. ${base ? 'Existing projects still use their pinned versions.' : 'Ready to use in a project.'}`)
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
      setSaving(false)
    }
  }

  return <>
    <div className="dialog-content import-body" inert={reading || saving}>
      {base ? <div><h3>{name} · v{base.version + 1}</h3>
        <p>Upload the complete {sourceLabels[sourceType(config)].toLowerCase()} dataset for this version. Previous versions and their projects won’t change.</p>
      </div> : <>
        <div className="library-fields">
          <label className="form-control"><strong>Dataset name</strong><input type="text" maxLength={160} value={name}
            placeholder="e.g. SAT practice test 5" onChange={event => setName(event.target.value)} /></label>
          <label className="form-control"><strong>Source type</strong><select disabled={!!batch.rows.length || !!batch.media.size}
            value={sourceType(config)} onChange={event => { setConfig(sourceConfig(event.target.value)); setError('') }}>
            {Object.entries(sourceLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
        </div>
        <p>Save sources once and reuse them across projects you administer. No tasks are created here.</p>
      </>}
      <SourceInputs project={config} batch={batch} selection={selection} mediaAliases={mediaAliases} building reading={reading} setReading={setReading} setError={setError}
        onChange={(next, pdf) => { setBatch(next); setConfig({ modality: config.modality, pdf }); setError('') }} />
      {error && <div className="form-error" role="alert">{error}</div>}
    </div>
    <footer className="dialog-actions">
      <button className="btn" disabled={saving} onClick={() => back()}>Cancel</button>
      <button className="btn primary" onClick={publish} disabled={reading || saving || !name.trim() || !count}>
        {saving ? 'Saving…' : base ? `Publish v${base.version + 1}` : 'Create dataset'}
      </button>
    </footer>
  </>
}

export function DatasetLibrary({ userId, mediaAliases, close, start }: {
  userId: string; close: () => void; start: (dataset: DatasetVersion) => void; mediaAliases?: MediaAliases
}) {
  const [view, setView] = useState<View>({ kind: 'browse' })
  const [busy, setBusy] = useState(false)
  const title = view.kind !== 'publish' ? 'Dataset library' : view.base ? 'New version' : 'New dataset'
  const back = (notice?: string) => setView({ kind: 'browse', notice })
  return <Dialog title={title} className="dataset-dialog" onClose={() => { if (!busy) close() }}>
    {view.kind === 'browse' && <div className="dialog-content import-body" inert={busy}>
      <div className="library-toolbar"><p>Reuse source data without copying annotations or review history.</p>
        <button className="btn primary" onClick={() => setView({ kind: 'publish' })}><Plus size={16} />New dataset</button></div>
      {view.notice && <div className="library-notice" role="status">{view.notice}</div>}
      <DatasetCatalog userId={userId} setReading={setBusy} onPick={(dataset, latest) => setView({ kind: 'preview', dataset, latest })} />
    </div>}
    {view.kind === 'preview' && <>
      <div className="dialog-content import-body">
        <div className="library-toolbar"><button className="btn quiet" onClick={() => back()}><ArrowLeft size={15} />All datasets</button>
          <button className="btn" onClick={() => setView({ kind: 'publish', base: view.latest })}><Plus size={15} />New version</button></div>
        <div><h3>{view.dataset.name} · v{view.dataset.version}</h3>
          <p>{sourceLabels[sourceType(view.dataset)]} · {view.dataset.count} {view.dataset.count === 1 ? 'item' : 'items'} · Saved {new Date(view.dataset.createdAt).toLocaleString()}</p>
        </div>
        <ol className="dataset-rows">{view.dataset.items.map(({ title, source }, index) => <li key={index}>
          <strong>{title}</strong><p>{view.dataset.pdf ? `Page ${source.split('#page=')[1]}` : source}</p>
        </li>)}</ol>
      </div>
      <footer className="dialog-actions"><button className="btn primary" onClick={() => start(view.dataset)}>
        <FilePlus2 size={16} />New project from v{view.dataset.version}
      </button></footer>
    </>}
    {view.kind === 'publish' && <PublishDataset userId={userId} mediaAliases={mediaAliases} base={view.base} setBusy={setBusy} back={back} />}
  </Dialog>
}
