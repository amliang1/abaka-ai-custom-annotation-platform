import { useState } from 'react'
import { Database, FileUp, Files, Table2, Trash2, Upload } from 'lucide-react'
import type { RowSelection } from '../shared/duplicates.ts'
import { extensions, maxItems, readDataset, sourceType } from '../shared/imports.ts'
import type { MediaAliases, SourceConfig } from '../shared/types.ts'
import { messageOf } from './api.ts'
import { DatasetCatalog } from './DatasetCatalog.tsx'
import { documentName, libraryBatch, newBatch, prepareFiles, type Batch } from './imports.ts'

interface Props {
  project: SourceConfig & { name?: string }
  batch: Batch
  selection: RowSelection
  mediaAliases?: MediaAliases
  onChange: (batch: Batch, pdf: SourceConfig['pdf']) => void
  reading: boolean
  setReading: (reading: boolean) => void
  setError: (error: string) => void
  userId?: string
  original?: Batch
  building?: boolean
}

function DatasetGuide({ project }: { project: SourceConfig }) {
  const { pdf, modality } = project
  const example = pdf ? { title: `Page ${pdf.pages[0]}`, page: pdf.pages[0] } : {
    title: 'Example', source: { text: 'Please reply by 5 pm today.', image: '/scenes/cafe-corner.svg', audio: '/audio/meeting-receipts.wav' }[modality],
  }
  return <p className="dataset-guide">
    {pdf ? <>Use <code>page</code> for the PDF page index and an optional <code>title</code>.</>
      : <>Use <code>title</code> and <code>source</code> for each row. The source is {modality === 'text' ? 'the text to annotate' : 'a local media path or direct HTTPS URL'}.</>}
    {' '}CSV needs a header. JSON accepts an array or a project export. JSONL uses one record per line.{' '}
    <a download="example.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify([example], null, 2))}`}>Download example</a>
  </p>
}

function FileInputs({ project, batch, onChange, reading, setReading, setError, original, building, mediaAliases, dataset, reset }: Props & {
  dataset: boolean; reset: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const { pdf } = project
  const { rows, media } = batch
  const type = sourceType(project)
  const formats = extensions[dataset ? 'dataset' : type]
  const limit = dataset || type === 'text' ? 2 : 32
  const prompt = dataset ? 'Choose a dataset' : pdf ? 'Choose a PDF' : 'Choose files'

  async function stage(files: File[]) {
    if (reading || !files.length) return
    setError('')
    setReading(true)
    try {
      if (dataset && files.length !== 1) throw new Error('Choose one dataset at a time.')
      const incoming = dataset ? { rows: await readDataset(files[0], project), media: [], pdf } : await prepareFiles(files, project, mediaAliases)
      if (rows.length + incoming.rows.length > maxItems) throw new Error(`Stage at most ${maxItems} rows at a time.`)
      const name = batch.name ?? (building && project.name ? project.name : files[0].name).slice(0, 160)
      onChange({ ...batch, rows: [...rows, ...incoming.rows], media: new Map([...media, ...incoming.media]), name }, incoming.pdf)
    } catch (error) {
      setError(messageOf(error))
    } finally {
      setReading(false)
    }
  }

  return <>
    {pdf?.file && <div className="batch-tools">
      <p>{documentName(pdf.file, media)} · {pdf.pages.length} allowed {pdf.pages.length === 1 ? 'page' : 'pages'}</p>
      {building && <button type="button" className="btn quiet" onClick={() => {
        if (!rows.length || window.confirm('Remove this PDF and its staged rows from the draft?')) {
          onChange(newBatch(), { ...pdf, file: '', pages: [1] })
          reset()
        }
      }}>Change PDF</button>}
    </div>}
    {dataset && !rows.length && !!original?.rows.length && <button type="button" className="btn" onClick={() => onChange(original, pdf)}>
      <Files size={16} />Import original dataset ({original.rows.length})
    </button>}
    {dataset && pdf && !pdf.file ? <p>Upload a PDF first, then import a dataset of pages from that document.</p>
      : !dataset && pdf && rows.length > 0 && media.has(pdf.file) ? <p>Each selected page becomes one source item.</p> : <>
      <label className={`file-drop${rows.length ? ' compact' : ''}${dragging ? ' dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); void stage(Array.from(event.dataTransfer.files)) }}>
        <input type="file" aria-label={prompt} accept={formats.map(format => `.${format}`).join(',')} multiple={!dataset && !pdf}
          disabled={reading} onChange={event => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            void stage(files)
          }} />
        <FileUp size={24} />
        <span>{reading ? 'Checking files…' : <><strong>{prompt}</strong> or drop here</>}</span>
        <small>{formats.join(', ').toUpperCase()} · Up to {limit} MiB per batch</small>
      </label>
      {dataset ? <DatasetGuide project={project} /> : !rows.length && <p>{pdf
        ? `${pdf.file ? 'Use the same PDF. ' : ''}Choose which pages to include after upload.`
        : 'Each file becomes one source item with the filename as its title.'}</p>}
    </>}
  </>
}

export function DuplicateOptions({ batch, count, onChange, disabled }: {
  batch: Batch; count: number; onChange: (batch: Batch) => void; disabled?: boolean
}) {
  if (!count && !batch.includeDuplicates) return null
  return <div className="duplicate-options">
    <strong aria-live="polite">{count} {count === 1 ? 'duplicate' : 'duplicates'} {batch.includeDuplicates ? 'included' : 'skipped'}</strong>
    <label><input type="checkbox" disabled={disabled} checked={!!batch.includeDuplicates}
      onChange={event => onChange({ ...batch, includeDuplicates: event.target.checked })} />Include duplicates</label>
  </div>
}

export function SourceInputs(props: Props) {
  const { project, batch, onChange, setReading, setError, building, userId, selection, mediaAliases } = props
  const [input, setInput] = useState<'files' | 'dataset' | 'library'>(batch.library ? 'library' : 'files')
  const { pdf } = project
  const { rows, media, excluded, library } = batch
  const { items, duplicates } = selection

  function switchInput(value: typeof input) {
    setInput(value)
    setError('')
  }

  function toggle(index: number) {
    const next = new Set(excluded)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    onChange({ ...batch, excluded: next }, pdf)
  }

  function pickSource() {
    if (input !== 'library' || !userId) return <FileInputs {...props} dataset={input === 'dataset'} reset={() => switchInput('files')} />
    if (rows.length || media.size) return <div className="batch-tools">
      <p>Clear the staged files to choose a library version.</p>
      <button type="button" className="btn" onClick={() => {
        if (window.confirm('Remove these staged files and rows?')) {
          onChange(newBatch(), pdf && media.has(pdf.file) && building ? { ...pdf, file: '', pages: [1] } : pdf)
        }
      }}>Clear files</button>
    </div>
    return <DatasetCatalog userId={userId} project={project} mediaAliases={mediaAliases} building={building} setReading={setReading} onPick={entry => {
      const document = entry.pdf && !pdf?.file ? { ...entry.pdf, groupByProblem: pdf?.groupByProblem ?? false } : pdf
      onChange(libraryBatch(entry, pdf), document)
    }} />
  }

  return <div className="source-inputs">
    {library ? <div className="pinned-source">
      <Database size={17} /><div><strong>{library.name} · v{library.version}</strong>
        <p>Only selected rows become tasks. New versions won’t change this project.</p></div>
      <button type="button" className="btn" onClick={() => { onChange(newBatch(), library.previousPdf); switchInput('library') }}>Change</button>
    </div> : <>
      <div className="mode-switch" role="group" aria-label="Source input">
        <button type="button" aria-pressed={input === 'files'} onClick={() => switchInput('files')}><Upload size={15} />Upload files</button>
        <button type="button" aria-pressed={input === 'dataset'} onClick={() => switchInput('dataset')}><Table2 size={15} />Import dataset</button>
        {userId && <button type="button" aria-pressed={input === 'library'} onClick={() => switchInput('library')}><Database size={15} />Library</button>}
      </div>
      {pickSource()}
      {userId && !!rows.length && <div className="form-control">
        <label htmlFor="batch-name"><strong>Dataset name</strong></label>
        <input id="batch-name" type="text" maxLength={160} placeholder="Defaults to project name" value={batch.name ?? project.name?.slice(0, 160) ?? ''}
          onChange={event => onChange({ ...batch, name: event.target.value }, pdf)} />
        <small>Saving adds the selected rows to the library as version 1 for this project’s admins.</small>
      </div>}
    </>}
    {!!rows.length && <div className="batch-preview">
      <DuplicateOptions batch={batch} count={duplicates.size} onChange={next => onChange(next, pdf)} />
      <div className="batch-tools">
        <strong aria-live="polite">{items.length} of {rows.length} selected</strong>
        {(!!items.length || !!excluded.size) && <button className="btn quiet" type="button"
          onClick={() => onChange({ ...batch, excluded: excluded.size ? new Set() : new Set(rows.keys()) }, pdf)}>
          {excluded.size ? 'Select all' : 'Select none'}
        </button>}
        <button className="icon-btn" type="button" aria-label="Clear batch" title="Clear batch" onClick={() => {
          if (library) {
            onChange(newBatch(), library.previousPdf)
            switchInput('files')
            return
          }
          const cleared = newBatch()
          if (pdf && building) cleared.media = media
          onChange(cleared, pdf)
        }}><Trash2 size={15} /></button>
      </div>
      <div className="batch-rows" role="group" aria-label="Rows to import">
        {rows.map((row, index) => {
          const match = duplicates.get(index)
          const skipped = match !== undefined && !batch.includeDuplicates
          return <label key={index}>
            {rows.length > 1 && <small className="row-number" aria-hidden="true">{index + 1}</small>}
            <input type="checkbox" disabled={skipped} checked={!excluded.has(index) && !skipped} aria-label={row.title}
              aria-describedby={match !== undefined ? `match-${index}` : undefined} onChange={() => toggle(index)} />
            <span><strong>{row.title}</strong>
              {project.modality === 'text' ? <small>{row.source.slice(0, 150)}</small> : !pdf && !media.has(row.source) && <small>{row.source}</small>}
            </span>
            {match !== undefined && <small id={`match-${index}`} className="row-match">
              {match === 'project' ? 'Already in project' : `Same as row ${match + 1}`}
            </small>}
          </label>
        })}
      </div>
    </div>}
  </div>
}
