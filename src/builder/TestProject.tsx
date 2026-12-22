import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Braces, Check, CircleCheck, Copy, RotateCcw } from 'lucide-react'
import type { Annotation, ProjectFile } from '../../shared/types.ts'
import { initialAnnotation } from '../../shared/validation.ts'
import { AnnotationView, validateEditor } from '../AnnotationView.tsx'
import { Dialog, ModalityIcon } from '../ui.tsx'
import './test-project.css'

interface Props {
  project: ProjectFile
  media: Map<string, File>
  index: number
  select: (index: number) => void
  close: () => void
}

function Output({ annotation }: { annotation: Annotation }) {
  const json = JSON.stringify(annotation, null, 2)
  const [copied, setCopied] = useState<string>()
  const output = useRef<HTMLPreElement>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(json)
    } catch {
      if (output.current) window.getSelection()?.selectAllChildren(output.current)
    }
  }
  return <aside className="test-output" aria-label="Annotation JSON">
    <div><h3>Annotation JSON</h3>
      <button type="button" className="btn quiet" onClick={copy}>
        {copied === json ? <><Check size={15} />Copied</> : <><Copy size={15} />Copy JSON</>}
      </button>
    </div>
    <pre tabIndex={0} ref={output}>{json}</pre>
  </aside>
}

export function TestProject({ project, media, index, select, close }: Props) {
  const editor = useRef<HTMLFormElement>(null)
  // Rows may deliberately share a source. Their practice annotations must stay independent.
  const [samples, setSamples] = useState<Record<number, Annotation>>({})
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<string | null>()
  const [showOutput, setShowOutput] = useState(false)
  const [instructions, setInstructions] = useState(false)
  const item = project.items[index]
  const annotation = samples[index] ?? initialAnnotation(project, item)
  const upload = media.get(project.pdf?.file ?? item.source)
  const [blob, setBlob] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!upload) return setBlob(undefined)
    const url = URL.createObjectURL(upload)
    setBlob({ file: upload, url })
    return () => URL.revokeObjectURL(url)
  }, [upload])
  // Keep the canonical source for page lookup. Only the renderer needs the temporary URL.
  const mediaSource = upload && blob?.file === upload
    ? blob.url + (project.pdf ? item.source.slice(project.pdf.file.length) : '') : undefined
  const loading = !!upload && !mediaSource

  function validate() {
    const issue = validateEditor(editor.current, project, annotation)
    if (issue) return setResult(issue)
    if (!editor.current?.reportValidity()) return setResult('Check the highlighted field.')
    setResult(null)
    setShowOutput(true)
  }

  function reset() {
    const next = { ...samples }
    delete next[index]
    setSamples(next)
    setResult(undefined)
    setRevision(revision + 1)
  }

  const tools = <>
    <span className="test-project-name">{project.name.trim() || 'Untitled project'}</span>
    <small>Test annotations are cleared when you leave.</small>
  </>
  return <Dialog title="Test project" className="test-project" tools={tools} onClose={close}>
    <div className="test-toolbar">
      <label><ModalityIcon modality={project.modality} /><span>Source</span>
        <select aria-label="Test source" value={index} onChange={event => {
          select(Number(event.target.value))
          setResult(undefined)
        }}>
          {project.items.map((entry, position) =>
            <option key={position} value={position}>{position + 1} of {project.items.length} · {entry.title}</option>)}
        </select>
      </label>
      {project.instructions.trim() && <button type="button" className="btn quiet" aria-expanded={instructions}
        onClick={() => setInstructions(!instructions)}><BookOpen size={16} />Instructions</button>}
      <button type="button" className="btn quiet" aria-expanded={showOutput} onClick={() => setShowOutput(!showOutput)}>
        <Braces size={16} />Annotation JSON
      </button>
    </div>
    {instructions && <p className="test-instructions">{project.instructions}</p>}
    <div className="test-body">
      <form ref={editor} className="editor-slot" key={`${index}:${revision}`} onSubmit={event => event.preventDefault()}>
        {loading ? <div className="empty-state" role="status">Opening file…</div> :
          <AnnotationView project={project} task={item} mediaSource={mediaSource} annotation={annotation} readOnly={false}
            onChange={next => { setSamples({ ...samples, [index]: next }); setResult(undefined) }} />}
      </form>
      {showOutput && <Output key={index} annotation={annotation} />}
    </div>
    {result && <div className="form-error task-error" role="alert">{result}</div>}
    <footer className="dialog-actions">
      <button type="button" className="btn quiet test-back" onClick={close} aria-label="Back to builder">
        <ArrowLeft size={16} /><span>Back<span className="test-detail"> to builder</span></span>
      </button>
      {result === null && <span className="test-valid" role="status"><CircleCheck size={16} />Valid annotation</span>}
      <button type="button" className="btn" onClick={reset} disabled={!samples[index] && result === undefined}>
        <RotateCcw size={15} />Reset item
      </button>
      <button type="button" className="btn primary" onClick={validate} disabled={loading} aria-label="Validate annotation">
        <Check size={16} /><span>Validate<span className="test-detail"> annotation</span></span>
      </button>
    </footer>
  </Dialog>
}
