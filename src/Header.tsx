import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, ChevronDown, ChevronsUpDown, Code2, RefreshCw } from 'lucide-react'
import type { ProjectDefinition, ProjectSummary, User, Workspace } from '../shared/types.ts'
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
  return (
    <Dialog title="Project brief" onClose={onClose}>
      <div className="dialog-content brief">
        <h3>{project.name}</h3>
        <p>{project.instructions}</p>
        <h3>Review criteria</h3>
        <Checklist checks={project.review.checks} />
        <details>
          <summary><Code2 size={16} /> Project definition <ChevronDown size={15} /></summary>
          <p>Loaded from <code>projects/{project.id}.json</code>. Seed items are omitted.</p>
          <pre>{JSON.stringify(project, null, 2)}</pre>
        </details>
      </div>
    </Dialog>
  )
}

export function Header({ user, users, workspace, projects, navigate }: HeaderProps) {
  const [brief, setBrief] = useState(false)
  const { project, role } = workspace
  return (
    <header className="masthead">
      <div className="brand"><img src="/relay.svg" width="30" height="30" alt="" /><span>Relay</span></div>
      <div className="project-picker">
        <Picker label="Switch project" trigger={<><ModalityIcon modality={project.modality} /><span>{project.name}</span><ChevronsUpDown size={15} /></>}>
          {projects.map(option => (
            <button key={option.id} onClick={() => navigate(user.id, option.id)}>
              <ModalityIcon modality={option.modality} size={18} />
              <span>{option.name}<small>{option.role}</small></span>
              {option.id === project.id && <Check size={16} />}
            </button>
          ))}
        </Picker>
      </div>
      <div className="head-tools">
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
    </header>
  )
}
