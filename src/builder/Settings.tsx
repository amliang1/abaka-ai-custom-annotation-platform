import { groupsByProblem } from '../../shared/pdf.ts'
import type { Modality, ProjectDefinition, Role, User } from '../../shared/types.ts'
import { Avatar, ModalityIcon } from '../ui.tsx'
import { Input, newField } from './Fields.tsx'

interface SettingsProps {
  project: ProjectDefinition
  change: (patch: Partial<ProjectDefinition>) => void
}

export function Details({ project, change, autoId, editId, hasRows, showItems }: SettingsProps & {
  autoId: boolean; editId: (id: string) => void; hasRows: boolean; showItems: () => void
}) {
  const { pdf, modality } = project
  function choose(next: Modality) {
    if (modality === next) return
    if (modality !== 'text' && !window.confirm(`Changing the source type removes the ${modality} field${pdf ? ' and PDF settings' : ''}. Other fields will stay. Continue?`)) return
    const fields = project.fields.filter(field => field.type !== 'boxes' && field.type !== 'turns')
    const media = next === 'image' ? 'boxes' : next === 'audio' ? 'turns' : null
    change({ modality: next, pdf: undefined, fields: media ? [newField(media, fields), ...fields] : fields })
  }
  return (
    <div className="builder-stack">
      <div className="builder-pair">
        <Input label="Project name" placeholder="e.g. Support ticket triage" value={project.name}
          onChange={name => change({ name, id: autoId ? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : project.id })} />
        <Input label="Project ID" value={project.id} placeholder="support-ticket-triage" onChange={editId} />
      </div>
      <div className="form-control">
        <strong>Source type</strong>
        <div className="source-types" role="group" aria-label="Source type">
          {(['text', 'image', 'audio'] as const).map(type => (
            <button key={type} type="button" disabled={hasRows && type !== modality} aria-pressed={type === modality} onClick={() => choose(type)}>
              <ModalityIcon modality={type} size={19} />{{text: 'Text', image: 'Image', audio: 'Audio'}[type]}
            </button>
          ))}
        </div>
        <span>{hasRows ? 'Clear the staged batch in Items before changing the source type.' : {text: 'Show written material alongside a custom form.', image: 'Draw bounding boxes on images or original PDF pages.', audio: 'Mark speaker turns and transcribe recordings.'}[modality]}</span>
      </div>
      {modality === 'image' && <>
        <label className="pdf-option"><input type="checkbox" disabled={hasRows} checked={!!pdf} onChange={event => {
          if (event.target.checked) change({ pdf: { file: '', pages: [1], groupByProblem: false } })
          else if (!pdf?.file || window.confirm('Remove the PDF and page list from this draft?')) change({ pdf: undefined })
        }} />Use pages from one PDF</label>
        {pdf && <>
          <div><button type="button" className="btn" onClick={showItems}>{pdf.file ? 'Manage PDF in Items' : 'Upload PDF in Items'}</button></div>
          <label className="pdf-option"><input type="checkbox" checked={groupsByProblem(project)}
            onChange={event => change({ pdf: { ...pdf, groupByProblem: event.target.checked } })} />Group regions by problem (test pages)</label>
          {groupsByProblem(project) && <p>Workers number the problems on each page. Box minimums, required classes and unique classes apply separately to each problem.</p>}
        </>}
      </>}
      <label className="form-control"><strong>Worker instructions</strong>
        <textarea rows={5} placeholder="Describe what to label, what to skip and how to handle edge cases." value={project.instructions}
          onChange={event => change({ instructions: event.target.value })} />
      </label>
    </div>
  )
}

export function Team({ project, change, users, userId }: SettingsProps & { users: User[]; userId: string }) {
  function assign(id: string, role: Role | '') {
    const members = { ...project.members }
    if (role) members[id] = role
    else delete members[id]
    change({ members })
  }
  return (
    <div className="builder-stack">
      <div><h3>Project members</h3><p>Choose at least one worker and one reviewer. You stay an admin.</p></div>
      <div>{users.map(user => (
        <label className="builder-member" key={user.id}>
          <Avatar user={user} /><strong>{user.name}{user.id === userId && ' (you)'}</strong>
          <select value={project.members[user.id] ?? ''} aria-label={`Role for ${user.name}`}
            disabled={user.id === userId && project.members[user.id] === 'admin'} onChange={event => assign(user.id, event.target.value as Role | '')}>
            <option value="" disabled={user.id === userId}>No access</option>
            <option value="worker" disabled={user.id === userId}>Worker</option>
            <option value="reviewer" disabled={user.id === userId}>Reviewer</option>
            <option value="admin">Admin</option>
          </select>
        </label>
      ))}</div>
    </div>
  )
}
