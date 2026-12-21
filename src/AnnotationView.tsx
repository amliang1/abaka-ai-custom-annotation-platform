import { FileText } from 'lucide-react'
import { pdfPage } from '../shared/pdf.ts'
import type { Annotation, Box, FormField, ProjectDefinition, Task, Turn } from '../shared/types.ts'
import { AudioEditor } from './editors/AudioEditor.tsx'
import { ImageEditor } from './editors/ImageEditor.tsx'

interface ViewProps {
  project: ProjectDefinition
  task: Task
  annotation: Annotation
  onChange: (annotation: Annotation) => void
  readOnly: boolean
}

function FormControl({ field, value, onChange, readOnly }: {
  field: FormField
  value: Annotation[string] | undefined
  onChange: (value: string | number) => void
  readOnly: boolean
}) {
  if (field.type === 'text') {
    const text = typeof value === 'string' ? value : ''
    return (
      <label className="form-control">
        <strong>{field.label}</strong>
        {field.help && <span>{field.help}</span>}
        <textarea rows={5} value={text} readOnly={readOnly} placeholder={field.placeholder}
          onChange={event => onChange(event.target.value)} />
        {!readOnly && text.trim().length < field.minLength && <small>At least {field.minLength} characters</small>}
      </label>
    )
  }
  const options = field.type === 'rating'
    ? Array.from({ length: field.max }, (_, index) => index + 1)
    : field.options
  return (
    <fieldset className="form-control" disabled={readOnly}>
      <legend>{field.label}</legend>
      {field.help && <span>{field.help}</span>}
      <div className="choices">
        {options.map(option => (
          <label key={option}>
            <input type="radio" name={field.id} value={option} checked={value === option} onChange={() => onChange(option)} />
            {option}
          </label>
        ))}
      </div>
      {field.type === 'rating' && <div className="anchors"><small>{field.low}</small><small>{field.high}</small></div>}
    </fieldset>
  )
}

function Passage({ source }: { source: string }) {
  return (
    <article className="passage">
      <div className="passage-paper">
        <h3><FileText size={16} /> Source text</h3>
        {source.split(/\n\s*\n/).map((paragraph, index) => {
          const [first, ...rest] = paragraph.split('\n')
          return rest.length && first.length <= 40
            ? <section key={index}><h4>{first}</h4><p>{rest.join('\n')}</p></section>
            : <p key={index}>{paragraph}</p>
        })}
      </div>
    </article>
  )
}

export function AnnotationView({ project, task, annotation, onChange, readOnly }: ViewProps) {
  const media = project.fields.find(field => field.type === 'boxes' || field.type === 'turns')
  const fields = project.fields.filter((field): field is FormField => field.type !== 'boxes' && field.type !== 'turns')
  const update = (id: string, value: Annotation[string]) => onChange({ ...annotation, [id]: value })
  const mediaProps = { readOnly, source: task.source, title: task.title }
  const controls = fields.length > 0 && (
    <div className="form-fields">
      {fields.map(field => <FormControl key={field.id} field={field} value={annotation[field.id]}
        onChange={value => update(field.id, value)} readOnly={readOnly} />)}
    </div>
  )

  if (!media) return <div className="text-work"><Passage source={task.source} />{controls}</div>
  return (
    <div className={fields.length ? 'media-work with-fields' : 'media-work'}>
      <div className="media-area">
        {media.type === 'boxes'
          ? <ImageEditor {...mediaProps} page={pdfPage(project.pdf, task.source)} field={media} value={(annotation[media.id] ?? []) as Box[]}
              onChange={value => update(media.id, value)} />
          : <AudioEditor {...mediaProps} field={media} value={(annotation[media.id] ?? []) as Turn[]}
              onChange={value => update(media.id, value)} />}
      </div>
      {controls}
    </div>
  )
}
