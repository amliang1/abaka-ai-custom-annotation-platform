import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Code2, Eye, FilePlus2, PanelsTopLeft, Play, Plus } from 'lucide-react'
import { ZodError } from 'zod'
import { sourceType } from '../../shared/imports.ts'
import { groupsByProblem, pdfPage } from '../../shared/pdf.ts'
import { parseProject } from '../../shared/projects.ts'
import type { DatasetPin, DatasetVersion, Item, MediaAliases, ProjectDefinition, ProjectFile, User } from '../../shared/types.ts'
import { emptyRubric, reviewModes, Rubric } from '../Rubric.tsx'
import { FormControl } from '../AnnotationView.tsx'
import { api, messageOf } from '../api.ts'
import { documentName, importForm, libraryBatch, newBatch, selectBatch } from '../imports.ts'
import { DuplicateOptions, SourceInputs } from '../SourceInputs.tsx'
import { Dialog, JsonFile, ModalityIcon } from '../ui.tsx'
import { Entries, Fields, newField } from './Fields.tsx'
import { Details, Team } from './Settings.tsx'
import { TestProject } from './TestProject.tsx'
import './builder.css'

const sections = ['Details', 'Fields', 'Review', 'Team', 'Items'] as const
type Section = typeof sections[number]

function blankProject(userId: string, dataset?: DatasetVersion): ProjectDefinition {
  const modality = dataset?.modality ?? 'text'
  const pdf = dataset?.pdf ? { ...dataset.pdf, groupByProblem: false } : undefined
  const fields = modality === 'text' ? [] : [newField(modality === 'audio' ? 'turns' : 'boxes', [])]
  return { name: '', id: '', modality, pdf, instructions: '', fields, review: { checks: [] }, members: { [userId]: 'admin' } }
}

function describe(error: unknown, visual = false) {
  if (error instanceof SyntaxError) return `Invalid JSON. ${error.message}`
  if (!(error instanceof ZodError)) return messageOf(error)
  const { path, message } = error.issues[0]
  if (visual) {
    const [key, index, property, entry] = path
    if (key === 'review') return `Review ${index === 'mode' ? 'mode' : 'checklist'}: ${message}`
    if (key === 'members') return `Team members: ${message}`
    if (key === 'items') return index === undefined ? message : `Item ${Number(index) + 1} ${property === 'title' ? 'title' : 'source'}: ${message}`
    if (key === 'fields') {
      if (index === undefined) return message
      const setting = String(property ?? '').replace(/[A-Z]/g, match => ` ${match.toLowerCase()}`)
      return `Field ${Number(index) + 1}${setting ? ` ${setting}` : ''}${entry === undefined ? '' : ` ${Number(entry) + 1}`}: ${message}`
    }
    if (key === 'id') return `Project ID: ${message}`
    if (key === 'name') return 'Enter a project name.'
    if (key === 'instructions') return 'Enter worker instructions.'
    if (key === 'pdf') return `PDF ${index === 'pages' ? 'pages' : 'path'}: ${message}`
  }
  return path.length ? `${path.join('.')}: ${message}` : message
}

function readDraft(raw: string | null, project: ProjectDefinition, items: Item[], hasRows: boolean) {
  if (raw === null) return { file: { ...project, items } }
  if (!raw.trim()) return {}
  try {
    const settings = JSON.parse(raw)
    if (settings?.items?.length) throw new Error('Use Load JSON file or Items → Import dataset to add sources. The editor accepts settings only.')
    const file = parseProject(settings, 'draft')
    if ((file.pdf?.file ?? '') !== (project.pdf?.file ?? '')) throw new Error('Use Items to change the PDF, or load a project file.')
    if (hasRows && sourceType(file) !== sourceType(project)) throw new Error('Clear the batch in Items before changing the source type.')
    return { file: { ...file, items } }
  } catch (error) {
    return { error: describe(error) }
  }
}

function ReviewPreview({ checks }: { checks: string[] }) {
  const [rubric, setRubric] = useState(() => emptyRubric(checks))
  return <div className="rubric-preview">
    <strong>Structured review</strong>
    {checks.length ? <>
      <small>Try the criteria. Practice reviews are never saved.</small>
      <Rubric checks={checks} value={rubric} onChange={setRubric} />
    </> : <small>Add a check to try the review criteria.</small>}
  </div>
}

function Preview({ file, media, reviewing, add, index, select }: {
  file: ProjectFile; media: Map<string, File>; reviewing: boolean; add?: () => void; index: number; select: (index: number) => void
}) {
  const item = file.items[index]
  const upload = item && media.get(item.source)
  const page = item && pdfPage(file.pdf, item.source)
  return (
    <aside className="builder-preview" aria-label="Project preview">
      <p className="eyebrow"><Eye size={15} />{reviewing ? 'Reviewer' : 'Worker'} preview</p>
      <div className="preview-sheet">
        <div className="preview-heading"><ModalityIcon modality={file.modality} /><h2>{file.name || 'Untitled project'}</h2></div>
        <p>{file.instructions || 'Your instructions will appear here.'}</p>
        {item && <div className="preview-source">
          {file.items.length > 1 ? <select aria-label="Preview source" value={index}
            onChange={event => select(Number(event.target.value))}>
            {file.items.map((entry, index) => <option key={index} value={index}>{entry.title}</option>)}
          </select> : <strong>{item.title}</strong>}
          <p>{page && file.pdf ? `${documentName(file.pdf.file, media)} · Page ${page}`
            : upload ? `${upload.name} · ${Math.ceil(upload.size / 1024)} KiB` : item.source}</p>
        </div>}
        {reviewing && (file.review.mode === 'structured'
          ? <ReviewPreview key={JSON.stringify([index, file.review.checks])} checks={file.review.checks} />
          : <div className="entry-list">
              <strong>Simple review</strong>
              <small>One decision and a comment</small>
              <ul className="checklist">{file.review.checks.map((check, index) => <li key={index}>{check || `Check ${index + 1}`}</li>)}</ul>
            </div>)}
        {file.fields.map((field, index) => field.type === 'boxes' || field.type === 'turns'
          ? <section key={index} className="preview-media">
              <strong>{field.label}</strong><p>{field.help}</p>
              <div>{(field.type === 'boxes' ? field.classes : field.speakers).map((name, position) => <span key={position}>{name || '…'}</span>)}</div>
              <small>{field.type === 'turns' ? 'Minimum turns' : groupsByProblem(file) ? 'Minimum boxes per problem' : 'Minimum boxes'}: {field.min}</small>
            </section>
          : <FormControl key={index} field={field} value={undefined} readOnly onChange={() => {}} />)}
        {!file.fields.length && <div className="preview-empty">
          <p>No annotation fields yet.</p>
          {add && <button className="btn quiet" type="button" onClick={add}><Plus size={15} />Add a field</button>}
        </div>}
      </div>
    </aside>
  )
}

export type BuilderStart = 'new' | 'import' | { file: ProjectDefinition; sources: Item[]; pin?: DatasetPin } | { dataset: DatasetVersion }

interface Props {
  userId: string
  mediaAliases?: MediaAliases
  users: User[]
  start: BuilderStart
  close: () => void
  open: (id: string) => void
}

export function ProjectBuilder({ userId, users, start, mediaAliases, close, open }: Props) {
  const copy = typeof start === 'object' && 'file' in start ? start : undefined
  const dataset = typeof start === 'object' && 'dataset' in start ? start.dataset : undefined
  const title = copy ? 'Duplicate project' : start === 'import' ? 'Import project' : 'New project'
  const [project, setProject] = useState(() => copy?.file ?? blankProject(userId, dataset))
  const [raw, setRaw] = useState<string | null>(start === 'import' ? '' : null)
  const [autoId, setAutoId] = useState(start === 'new' || !!dataset)
  const [section, setSection] = useState<Section>('Details')
  const [field, setField] = useState(0)
  const [batch, setBatch] = useState(() => dataset ? libraryBatch(dataset) : newBatch())
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [testing, setTesting] = useState<ProjectFile>()
  const [sample, setSample] = useState<Item>()
  const reviewModeId = useId()
  const reviewMode = project.review.mode ?? 'simple'
  const testButton = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const json = raw !== null
  const selection = useMemo(() => selectBatch(project, batch, mediaAliases), [project, batch, mediaAliases])
  const draft = useMemo(() => readDraft(raw, project, selection.items, !!batch.rows.length), [project, raw, selection, batch.rows.length])
  const sampleIndex = sample ? Math.max(0, selection.items.indexOf(sample)) : 0
  const selectSample = (index: number) => setSample(selection.items[index])
  const original = copy && sourceType(project) === sourceType(copy.file) && project.pdf?.file === copy.file.pdf?.file
    ? newBatch(copy.sources, copy.pin && { ...copy.pin, previousPdf: project.pdf }) : undefined
  const next = sections[sections.indexOf(section) + 1]

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0)
    body.current?.querySelector('.builder-preview')?.scrollTo(0, 0)
  }, [section, json])

  function selectField(index: number) {
    setField(index)
    if (index < 0) return
    requestAnimationFrame(() => {
      body.current?.querySelector(`[data-field="${index}"]`)?.scrollIntoView({ block: 'nearest' })
    })
  }

  function cancel() {
    if (!busy && (!dirty || window.confirm('Discard this unsaved project?'))) close()
  }

  function change(patch: Partial<ProjectDefinition>) {
    if (project.pdf && 'pdf' in patch && !patch.pdf) setBatch(newBatch())
    setProject({ ...project, ...patch })
    if (patch.modality) setField(0)
    setDirty(true)
    setError('')
  }

  function changeJson(text: string) {
    setRaw(text)
    setDirty(true)
    setError('')
  }

  function loadProject(text: string) {
    try {
      const { items, ...settings } = parseProject(JSON.parse(text), 'draft')
      if (dirty && !window.confirm('Replace your project settings and staged items with this file?')) return
      setProject(settings)
      setBatch(newBatch(items))
      setAutoId(false)
      changeJson(JSON.stringify(settings, null, 2))
    } catch (problem) {
      setError(describe(problem))
    }
  }

  function switchMode() {
    if (raw === null) setRaw(JSON.stringify(project, null, 2))
    else {
      if (!draft.file && (raw.trim() || dirty)) {
        setError(draft.error || 'Enter a project definition before switching to Visual.')
        return
      }
      if (draft.file) {
        const { items, ...settings } = draft.file
        if (settings.id !== project.id) setAutoId(false)
        setProject(settings)
        setField(0)
      }
      setRaw(null)
    }
    setError('')
  }

  function prepare(mode: 'preview' | 'import') {
    if (busy || reading) return
    if (!draft.file) return setError(draft.error || 'Load or paste a project definition.')
    if (draft.file.pdf && !draft.file.pdf.file) {
      if (!json) setSection('Items')
      return setError('Upload a PDF or choose one from the library in Visual → Items.')
    }
    if (!draft.file.items.length && (batch.library || mode === 'preview')) {
      if (!json) setSection('Items')
      return setError(mode === 'preview' ? 'Select a source in Visual → Items to test this project.' : 'Select at least one dataset row or clear the batch.')
    }
    try {
      const file = parseProject(draft.file, mode)
      if (mode === 'import' && file.members[userId] !== 'admin') {
        if (!json) setSection('Team')
        return setError(`Include ${userId} as an admin in members.`)
      }
      setError('')
      return file
    } catch (problem) {
      if (!json && problem instanceof ZodError) {
        const [key, index] = problem.issues[0].path
        const target: Record<string, Section> = { fields: 'Fields', review: 'Review', members: 'Team', items: 'Items' }
        setSection(target[String(key)] ?? 'Details')
        if (key === 'fields') selectField(Number(index) || 0)
      }
      setError(describe(problem, !json))
    }
  }

  function test() {
    const file = prepare('preview')
    if (file) setTesting(file)
  }

  async function create() {
    const file = prepare('import')
    if (!file) return
    setBusy(true)
    try {
      const { id } = await api.createProject(userId, importForm(file, batch, selection.indices, true))
      open(id)
      close()
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
    }
  }

  const tools = <div className="mode-switch" role="group" aria-label="Editor mode">
    <button type="button" aria-pressed={!json} disabled={busy || reading} onClick={() => json && switchMode()}><PanelsTopLeft size={15} />Visual</button>
    <button type="button" aria-pressed={json} disabled={busy || reading} onClick={() => !json && switchMode()}><Code2 size={16} />JSON</button>
  </div>
  const problem = error || draft.error
  return <>
    <Dialog title={title} className="project-builder" tools={tools} onClose={cancel}>
      <div className="builder-body" ref={body} inert={busy || reading}>
        <div className="builder-editor">
          {raw !== null ? <div className="builder-json">
            <div className="entry-row">
              <label htmlFor="project-json"><strong>Project JSON</strong></label>
              <JsonFile onLoad={loadProject} onError={setError} setReading={setReading} />
            </div>
            <p>Edit settings only. Use a new ID and keep <code>{userId}</code> as an admin. Load a project file to include its dataset, or add files in Visual → Items.</p>
            <textarea id="project-json" className="json-input" value={raw} spellCheck={false} autoCapitalize="off"
              placeholder="Paste a definition or load a JSON file" onChange={event => changeJson(event.target.value)} />
          </div> : <>
            <nav aria-label="Project settings">{sections.map(name => <button type="button" key={name} aria-current={name === section ? 'step' : undefined}
              onClick={() => setSection(name)}>{name}</button>)}</nav>
            <div key={section} className="builder-settings">
              {section === 'Details' && <>
                <p className="builder-note">{batch.library ? `Using ${batch.library.name} · v${batch.library.version}. Choose which rows to include in Items.`
                  : copy ? 'This copy leaves the original untouched. Use Items to bring over sources without work history.' : 'Settings lock when you create the project. You can still add tasks or duplicate it to change the setup.'}</p>
                <Details project={project} change={change} autoId={autoId} hasRows={!!batch.rows.length} showItems={() => setSection('Items')}
                  editId={id => { setAutoId(false); change({ id }) }} />
              </>}
              {section === 'Fields' && <Fields fields={project.fields} onChange={fields => change({ fields })} active={field} select={selectField} />}
              {section === 'Review' && <div className="builder-stack">
                <fieldset className="form-control" aria-describedby={reviewModeId}>
                  <legend>Review mode</legend>
                  <div className="choices">
                    {(['simple', 'structured'] as const).map(mode => <label key={mode}>
                      <input type="radio" name={reviewModeId} value={mode} checked={reviewMode === mode}
                        onChange={() => change({ review: { ...project.review, mode } })} />
                      {reviewModes[mode].label}
                    </label>)}
                  </div>
                  <p id={reviewModeId} aria-live="polite">{reviewModes[reviewMode].description}</p>
                </fieldset>
                <div><h3>Review checklist</h3><p>What should reviewers verify before passing a task?</p></div>
                <Entries name="Review check" values={project.review.checks} onChange={checks => change({ review: { ...project.review, checks } })} />
              </div>}
              {section === 'Team' && <Team project={project} change={change} users={users} userId={userId} />}
              {section === 'Items' && <div className="builder-stack">
                <div><h3>Source items</h3><p>Each selected row starts unassigned. You can also import items after creation.</p></div>
                <SourceInputs userId={userId} project={project} mediaAliases={mediaAliases} batch={batch} selection={selection} original={original} building reading={reading} setReading={setReading}
                  setError={setError} onChange={(next, pdf) => { setBatch(next); change({ pdf }) }} />
              </div>}
              {next && <button type="button" className="btn quiet builder-next" onClick={() => setSection(next)}>Next: {next}<ArrowRight size={15} /></button>}
            </div>
          </>}
        </div>
        {draft.file ? <Preview file={draft.file} media={batch.media} reviewing={!json && section === 'Review'} index={sampleIndex} select={selectSample}
          add={json ? undefined : () => setSection('Fields')} /> : <aside className="builder-preview empty-state"><Eye size={22} />{raw?.trim() ? 'Fix the JSON to preview this project.' : 'Load a project to see the worker preview.'}</aside>}
      </div>
      {(json || section !== 'Items') && <DuplicateOptions batch={batch} count={selection.duplicates.size} disabled={busy || reading}
        onChange={next => { setBatch(next); setDirty(true); setError('') }} />}
      {problem && <div className="form-error" role="alert">{problem}</div>}
      <footer className="dialog-actions">
        {draft.file && <small>{draft.file.fields.length} {draft.file.fields.length === 1 ? 'field' : 'fields'} · {draft.file.items.length} {draft.file.items.length === 1 ? 'item' : 'items'}</small>}
        <button type="button" className="btn" disabled={busy} onClick={cancel}>Cancel</button>
        <button type="button" className="btn" ref={testButton} disabled={busy || reading} onClick={test}><Play size={15} />Test project</button>
        <button type="button" className="btn primary" disabled={busy || reading} onClick={create}><FilePlus2 size={16} />{busy ? 'Creating…' : 'Create project'}</button>
      </footer>
    </Dialog>
    {testing && <TestProject project={testing} media={batch.media} index={sampleIndex} select={selectSample}
      close={() => { setTesting(undefined); requestAnimationFrame(() => testButton.current?.focus()) }} />}
  </>
}
