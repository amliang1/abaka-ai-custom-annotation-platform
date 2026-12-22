import { useState } from 'react'
import { Check, CircleCheck, MessageSquarePlus, Minus, RotateCcw, X } from 'lucide-react'
import type { CriterionResult } from '../shared/types.ts'
import { recommendReview } from '../shared/validation.ts'

export const reviewModes = {
  simple: {
    label: 'Simple',
    description: 'Reviewers use the checklist as a guide and explain why they pass a task or return it for rework.',
  },
  structured: {
    label: 'Structured',
    description: 'Mark each check Pass, Fail or N/A. At least one must apply. A failed check suggests rework. Otherwise the app suggests a pass. Overriding either decision requires a reason. Every review needs a comment.',
  },
}

export const markLabels = { pass: 'Pass', fail: 'Fail', na: 'N/A' }

function Criterion({ check, index, result, disabled, change }: {
  check: string; index: number; result: Partial<CriterionResult>; disabled: boolean
  change: (patch: Partial<CriterionResult>) => void
}) {
  const [open, setOpen] = useState(false)
  const number = index + 1
  return <fieldset className="review-check">
    <legend><span>{number}</span>{check}</legend>
    <div className="mark-row">
      <div className="choices">
        {(['pass', 'fail', 'na'] as const).map(mark => {
          const Icon = { pass: Check, fail: X, na: Minus }[mark]
          return <label key={mark} data-mark={mark}>
            <input type="radio" name={`criterion-${index}`} value={mark} checked={result.mark === mark}
              disabled={disabled} onChange={() => change({ mark })} />
            <Icon size={14} />{markLabels[mark]}
          </label>
        })}
      </div>
      <button className="icon-btn" type="button" aria-label={`${open ? 'Hide' : 'Show'} note for criterion ${number}`}
        aria-expanded={open} title={open ? 'Hide note' : result.note ? 'Show note' : 'Add note'} data-filled={!!result.note?.trim()}
        onClick={() => setOpen(!open)}><MessageSquarePlus size={16} /></button>
    </div>
    {open && <textarea rows={2} aria-label={`Note for criterion ${number}`} autoFocus readOnly={disabled}
      placeholder="Optional note for the worker…" value={result.note ?? ''} onChange={event => change({ note: event.target.value })} />}
  </fieldset>
}

interface RubricDraft {
  results: Partial<CriterionResult>[]
  // An empty reason means the reviewer has opted in but still needs to explain.
  overrideReason?: string
}

export function emptyRubric(checks: string[]): RubricDraft {
  return { results: checks.map(() => ({})) }
}

export function Rubric({ checks, value, onChange, disabled = false }: {
  checks: string[]; value: RubricDraft; onChange: (next: RubricDraft) => void; disabled?: boolean
}) {
  const { results, overrideReason } = value
  const suggested = recommendReview(results)
  const override = overrideReason !== undefined

  function update(index: number, patch: Partial<CriterionResult>) {
    const next = results.map((result, i) => i === index ? { ...result, ...patch } : result)
    // An override of a pass must never silently become an override of a return.
    onChange({ results: next, overrideReason: recommendReview(next) === suggested ? overrideReason : undefined })
  }

  return <div className="rubric">
    {checks.map((check, index) => <Criterion key={index} check={check || `Check ${index + 1}`} index={index} result={results[index]}
      disabled={disabled} change={patch => update(index, patch)} />)}
    <div className="review-suggestion" data-decision={suggested} role="status">
      {suggested === 'pass' ? <><CircleCheck size={16} />Suggested decision · Pass</>
        : suggested === 'fail' ? <><RotateCcw size={15} />Suggested decision · Return for rework</>
          : results.some(result => !result.mark) ? 'Mark each criterion to see a suggested decision.' : 'Mark at least one criterion Pass or Fail.'}
    </div>
    {suggested && <label className="override-choice">
      <input type="checkbox" checked={override} disabled={disabled}
        onChange={event => onChange({ results, overrideReason: event.target.checked ? '' : undefined })} />
      Override and {suggested === 'fail' ? 'pass' : 'return for rework'}
    </label>}
    {override && <label className="review-text">Override reason
      <textarea rows={2} required autoFocus readOnly={disabled} value={overrideReason} placeholder="Why does this case need an exception?"
        onChange={event => onChange({ results, overrideReason: event.target.value })} />
    </label>}
  </div>
}
