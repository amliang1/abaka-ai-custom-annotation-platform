import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, ChevronDown, ChevronsUpDown, Code2, Copy, Database, Download, Plus, RefreshCw, Upload } from 'lucide-react'
import type { ProjectDefinition, ProjectSummary, User, Workspace } from '../shared/types.ts'
import { reviewModes } from './Rubric.tsx'
import { ProjectBuilder, type BuilderStart } from './builder/ProjectBuilder.tsx'
import { DatasetLibrary } from './DatasetLibrary.tsx'
import { ExportProject } from './ExportProject.tsx'
import { Avatar, Checklist, Dialog, ModalityIcon } from './ui.tsx'

interface HeaderProps {
  user: User
  users: User[]
  workspace: Workspace
  projects: ProjectSummary[]
  navigate: (userId: string, projectId: string) => void
}

function Picker({ label, trigger, children }: { label: string; trigger: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const picker = ref.current!
    function outside(event: Event) {
      if (!picker.contains(event.target as Node)) picker.open = false
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [])
  return (
    <details ref={ref} className="picker" onKeyDown={event => {
      if (event.key === 'Escape') {
        ref.current!.open = false
        ref.current!.querySelector('summary')?.focus()
      }
    }}>
      <summary aria-label={label}>{trigger}</summary>
      <div className="picker-panel" onClick={() => { ref.current!.open = false }}>
        <p className="eyebrow">{label}</p>{children}
      </div>
    </details>
  )
}

function Brief({ project, onClose }: { project: ProjectDefinition; onClose: () => void }) {
  const mode = reviewModes[project.review.mode ?? 'simple']
  return (
    <Dialog title="Project brief" onClose={onClose}>
      <div className="dialog-content brief">
        <h3>{project.name}</h3>
        <p>{project.instructions}</p>
        <h3>{mode.label} review</h3>
        <p>{mode.description}</p>
        <h3>Review criteria</h3>
        <Checklist checks={project.review.checks} />
        <details>
          <summary><Code2 size={16} /> Project definition <ChevronDown size={15} /></summary>
          <p>Settings are locked after creation. An admin can duplicate this project to change them without affecting existing work.</p>
          <pre>{JSON.stringify(project, null, 2)}</pre>
        </details>
      </div>
    </Dialog>
  )
}

export function Header({ user, users, workspace, projects, navigate }: HeaderProps) {
  const [brief, setBrief] = useState(false)
  const [action, setAction] = useState<BuilderStart | 'export' | 'library'>()
  const { project, role } = workspace

  function duplicate() {
    let number = 1
    let id = `${project.id}-copy`
    while (projects.some(candidate => candidate.id === id)) id = `${project.id}-copy-${++number}`
    const name = `${project.name} (copy${number === 1 ? '' : ` ${number}`})`
    setAction({
      file: { ...structuredClone(project), id, name },
      sources: workspace.tasks.map(({ title, source }) => ({ title, source })),
      pin: workspace.datasets?.length === 1 && workspace.datasets[0].canReuse ? workspace.datasets[0] : undefined,
    })
  }

  return (
    <header className="masthead">
      <div className="brand">
        <img src="/mark.svg" width="30" height="30" alt="" />
        <span>Abaka AI <small>Custom Annotation Platform</small></span>
      </div>
      <div className="project-picker">
        <Picker label="Switch project" trigger={<><ModalityIcon modality={project.modality} /><span>{project.name}</span><ChevronsUpDown size={15} /></>}>
          {projects.map(option => (
            <button key={option.id} onClick={() => navigate(user.id, option.id)}>
              <ModalityIcon modality={option.modality} size={18} />
              <span>{option.name}<small>{option.role}</small></span>
              {option.id === project.id && <Check size={16} />}
            </button>
          ))}
          {role === 'admin' && <div className="project-actions">
            <button onClick={() => setAction('new')}><Plus size={17} />New project</button>
            <button onClick={duplicate}><Copy size={16} />Duplicate project</button>
            <button onClick={() => setAction('import')}><Upload size={16} />Import project</button>
            <button onClick={() => setAction('export')}><Download size={16} />Export project</button>
          </div>}
        </Picker>
      </div>
      <div className="head-tools">
        {role === 'admin' && <button className="btn quiet" aria-label="Dataset library" title="Dataset library" onClick={() => setAction('library')}>
          <Database size={16} /><span>Dataset library</span>
        </button>}
        <button className="btn quiet brief-btn" aria-label="Project brief" title="Project brief" onClick={() => setBrief(true)}>
          <BookOpen size={16} /><span>Project brief</span>
        </button>
        <button className="icon-btn refresh" title="Refresh workspace" aria-label="Refresh workspace" onClick={() => navigate(user.id, project.id)}>
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="user-picker">
        <Picker label="Switch demo user" trigger={<><Avatar user={user} /><span>{user.name}<small>{role}</small></span><ChevronDown size={15} /></>}>
          {users.map(person => (
            <button key={person.id} onClick={() => navigate(person.id, project.id)}>
              <Avatar user={person} /><span>{person.name}<small>{project.members[person.id] ?? 'Other projects'}</small></span>
              {person.id === user.id && <Check size={16} />}
            </button>
          ))}
        </Picker>
      </div>
      {brief && <Brief project={project} onClose={() => setBrief(false)} />}
      {action === 'export' && <ExportProject userId={user.id} project={project} close={() => setAction(undefined)} />}
      {action === 'library' && <DatasetLibrary userId={user.id} mediaAliases={workspace.mediaAliases}
        close={() => setAction(undefined)} start={dataset => setAction({ dataset })} />}
      {action && action !== 'export' && action !== 'library' && <ProjectBuilder userId={user.id} users={users} start={action} mediaAliases={workspace.mediaAliases}
        close={() => setAction(undefined)} open={id => navigate(user.id, id)} />}
    </header>
  )
}
