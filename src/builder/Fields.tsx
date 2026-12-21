import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ListChecks, Plus, Star, TextCursorInput, Trash2, X } from 'lucide-react'
import type { BoxesField, Field, FormField } from '../../shared/types.ts'

const titles = { boxes: 'Bounding boxes', turns: 'Speaker turns', choice: 'Choice', rating: 'Rating', text: 'Text' }

export function newField(type: Field['type'], fields: Field[]): Field {
  let id: string = type
  for (let suffix = 2; fields.some(field => field.id === id); suffix++) id = `${type}-${suffix}`
  switch (type) {
    case 'boxes': return { type, id, label: 'Regions', min: 1, classes: ['Object'] }
    case 'turns': return { type, id, label: 'Transcript', min: 1, speakers: ['Speaker A', 'Speaker B'] }
    case 'choice': return { type, id, label: 'Choice', options: ['Yes', 'No'] }
    case 'rating': return { type, id, label: 'Rating', max: 5, low: 'Poor', high: 'Excellent' }
    case 'text': return { type, id, label: 'Response', minLength: 1 }
  }
}

export function NumberInput({ label, min, value, onChange }: {
  label: string; min: number; value: number; onChange: (next: number) => void
}) {
  const [empty, setEmpty] = useState(false)
  return <input aria-label={label} type="number" min={min} value={empty ? '' : value} onBlur={() => setEmpty(false)}
    onChange={event => {
      setEmpty(event.target.value === '')
      if (event.target.value !== '') onChange(event.target.valueAsNumber)
    }} />
}

type InputProps = { label: string } & (
  | { value: string; onChange: (next: string) => void; placeholder?: string; min?: undefined }
  | { value: number; onChange: (next: number) => void; min: number }
)

export function Input(props: InputProps) {
  return (
    <label className="form-control"><strong>{props.label}</strong>
      {props.min === undefined ? <input type="text" value={props.value} placeholder={props.placeholder}
        onChange={event => props.onChange(event.target.value)} /> : <NumberInput {...props} />}
    </label>
  )
}

export function Entries({ name, values, onChange }: { name: string; values: string[]; onChange: (values: string[]) => void }) {
  return (
    <div className="entry-list">
      {values.map((value, index) => {
        const label = `${name} ${index + 1}`
        const props = { 'aria-label': label, placeholder: label, value,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(values.with(index, event.target.value)) }
        return (
          <div className="entry-row" key={index}>
            {name === 'Review check' ? <textarea {...props} rows={2} /> : <input type="text" {...props} />}
            <button type="button" className="icon-btn" aria-label={`Remove ${label}`} onClick={() => onChange(values.toSpliced(index, 1))}><X size={16} /></button>
          </div>
        )
      })}
      <button type="button" className="btn quiet" onClick={() => onChange([...values, ''])}><Plus size={15} />Add {name.toLowerCase()}</button>
    </div>
  )
}

function Classes({ field, update }: { field: BoxesField; update: (field: BoxesField) => void }) {
  function change(index: number, value?: string) {
    const rename = (rules?: string[]) => {
      const names = rules?.flatMap(name => name !== field.classes[index] ? [name] : value === undefined ? [] : [value])
      return names?.length ? names : undefined
    }
    const classes = value === undefined ? field.classes.toSpliced(index, 1) : field.classes.with(index, value)
    update({ ...field, classes, requiredClasses: rename(field.requiredClasses), uniqueClasses: rename(field.uniqueClasses) })
  }
  return (
    <div className="entry-list">
      <strong>Box classes</strong>
      {field.classes.map((name, index) => (
        <div className="entry-row class-row" key={index}>
          <input type="text" aria-label={`Class ${index + 1}`} value={name} placeholder="Class name" onChange={event => change(index, event.target.value)} />
          {(['requiredClasses', 'uniqueClasses'] as const).map(rule => {
            const selected = field[rule] ?? []
            const label = rule === 'requiredClasses' ? 'Required' : 'Only one'
            return <label key={rule}><input type="checkbox" aria-label={`${label} for class ${index + 1}`} checked={selected.includes(name)}
              onChange={event => {
                const next = event.target.checked ? [...selected, name] : selected.filter(other => other !== name)
                update({ ...field, [rule]: next.length ? next : undefined })
              }} />{label}</label>
          })}
          <button type="button" className="icon-btn" aria-label={`Remove class ${index + 1}`} onClick={() => change(index)}><X size={16} /></button>
        </div>
      ))}
      <button type="button" className="btn quiet" onClick={() => update({ ...field, classes: [...field.classes, ''] })}><Plus size={15} />Add class</button>
    </div>
  )
}

function FieldSettings({ field, update }: { field: Field; update: (field: Field) => void }) {
  return (
    <div className="builder-stack field-settings">
      <div className="builder-pair">
        <Input label="Field label" value={field.label} onChange={label => update({ ...field, label })} />
        <Input label="Field ID" value={field.id} onChange={id => update({ ...field, id })} />
      </div>
      <Input label="Help text" value={field.help ?? ''} placeholder="Optional guidance for workers" onChange={help => update({ ...field, help: help || undefined })} />
      {field.type === 'choice' && <div className="entry-list"><strong>Options</strong><Entries name="Option" values={field.options} onChange={options => update({ ...field, options })} /></div>}
      {field.type === 'rating' && <>
        <Input label="Maximum rating" min={1} value={field.max} onChange={max => update({ ...field, max })} />
        <div className="builder-pair">
          <Input label="Low label" value={field.low} onChange={low => update({ ...field, low })} />
          <Input label="High label" value={field.high} onChange={high => update({ ...field, high })} />
        </div>
      </>}
      {field.type === 'text' && <div className="builder-pair">
        <Input label="Minimum characters" min={0} value={field.minLength} onChange={minLength => update({ ...field, minLength })} />
        <Input label="Placeholder" value={field.placeholder ?? ''} onChange={placeholder => update({ ...field, placeholder })} />
      </div>}
      {(field.type === 'boxes' || field.type === 'turns') && <Input label={field.type === 'boxes' ? 'Minimum boxes' : 'Minimum turns'} min={0}
        value={field.min} onChange={min => update({ ...field, min })} />}
      {field.type === 'boxes' && <Classes field={field} update={update} />}
      {field.type === 'turns' && <div className="entry-list"><strong>Speakers</strong><Entries name="Speaker" values={field.speakers} onChange={speakers => update({ ...field, speakers })} /></div>}
    </div>
  )
}

export function Fields({ fields, onChange, active, select }: {
  fields: Field[]; onChange: (fields: Field[]) => void; active: number; select: (index: number) => void
}) {
  function add(type: FormField['type']) {
    onChange([...fields, newField(type, fields)])
    select(fields.length)
  }
  function move(index: number, target: number) {
    onChange(fields.with(index, fields[target]).with(target, fields[index]))
    select(target)
  }
  return (
    <div className="builder-stack">
      <div><h3>Annotation fields</h3><p>Workers fill in these fields. Each ID becomes a key in the saved annotation.</p></div>
      <div className="field-buttons">
        <button className="btn" type="button" onClick={() => add('choice')}><ListChecks size={16} />Add choice</button>
        <button className="btn" type="button" onClick={() => add('rating')}><Star size={16} />Add rating</button>
        <button className="btn" type="button" onClick={() => add('text')}><TextCursorInput size={16} />Add text</button>
      </div>
      {fields.map((field, index) => {
        const media = field.type === 'boxes' || field.type === 'turns'
        return (
          <section className="field-editor" key={index} data-field={index}>
            <div className="field-title">
              <button type="button" aria-expanded={active === index} onClick={() => select(active === index ? -1 : index)}>
                <ChevronDown size={16} /><strong>{field.label || 'Untitled field'}</strong><small>{titles[field.type]}</small>
              </button>
              {!media && <>
                <button type="button" className="icon-btn" aria-label={`Move field ${index + 1} up`} disabled={index === 0 || ['turns', 'boxes'].includes(fields[index - 1].type)} onClick={() => move(index, index - 1)}><ArrowUp size={16} /></button>
                <button type="button" className="icon-btn" aria-label={`Move field ${index + 1} down`} disabled={index === fields.length - 1 || ['turns', 'boxes'].includes(fields[index + 1].type)} onClick={() => move(index, index + 1)}><ArrowDown size={16} /></button>
                <button type="button" className="icon-btn" aria-label={`Remove field ${index + 1}`} onClick={() => { onChange(fields.toSpliced(index, 1)); select(Math.max(0, index - 1)) }}><Trash2 size={15} /></button>
              </>}
            </div>
            {active === index && <FieldSettings field={field} update={next => onChange(fields.with(index, next))} />}
          </section>
        )
      })}
    </div>
  )
}
