import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import type { ProjectSummary, User, Workspace } from '../shared/types.ts'
import { api, messageOf, type Write } from './api.ts'
import { Header } from './Header.tsx'
import { Admin } from './Admin.tsx'
import { Workbench } from './Workbench.tsx'
import './styles.css'
import './review.css'

const appName = document.title

interface Session {
  user: User
  users: User[]
  projects: ProjectSummary[]
  workspace: Workspace
}

function App() {
  const [session, setSession] = useState<Session>()
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [view, setView] = useState(0)

  useEffect(() => {
    void navigate(sessionStorage.getItem('user'), sessionStorage.getItem('project'))
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice(undefined), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function navigate(userId: string | null, projectId: string | null) {
    if (busy || (dirty && !window.confirm('Discard your unsaved changes?'))) return
    setBusy(true)
    setNotice(undefined)
    try {
      const users = session?.users ?? await api.users()
      const user = users.find(person => person.id === userId) ?? users[0]
      const projects = await api.projects(user.id)
      const first = projects.find(project => project.modality === 'image') ?? projects[0]
      const selected = projects.find(project => project.id === projectId) ?? first
      if (!selected) throw new Error(`${user.name} has no accessible projects.`)
      const workspace = await api.workspace(user.id, selected.id)
      setSession({ user, users, projects, workspace })
      setDirty(false)
      setView(previous => previous + 1)
      sessionStorage.setItem('user', user.id)
      sessionStorage.setItem('project', selected.id)
      document.title = `${appName} · ${selected.name}`
    } catch (error) {
      setNotice({ text: messageOf(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function refreshQueue() {
    if (!session || busy) throw new Error('Another operation is in progress.')
    setBusy(true)
    try {
      const workspace = await api.workspace(session.user.id, session.workspace.project.id)
      setSession({ ...session, workspace })
      setDirty(false)
      setNotice(undefined)
    } finally {
      setBusy(false)
    }
  }

  const write: Write = async (path, body, success) => {
    if (!session || busy) throw new Error('Another operation is in progress.')
    setBusy(true)
    const { user, workspace: { project } } = session
    try {
      const result = await api.write(user.id, project.id, path, body)
      const text = typeof success === 'string' ? success : success(result)
      setDirty(false)
      try {
        const workspace = await api.workspace(user.id, project.id)
        setSession({ ...session, workspace })
        setNotice({ text })
      } catch {
        setSession(undefined)
        setNotice({ text: `${text} Refresh to load the updated queue.`, error: true })
      }
    } finally {
      setBusy(false)
    }
  }

  if (!session) return (
    <div className="boot" role="status">
      <img src="/mark.svg" width="36" alt={appName} />
      {notice ? <><p>{notice.text}</p><button className="btn primary" onClick={() => navigate(null, null)}>Reload workspace</button></> : 'Loading workspace…'}
    </div>
  )

  const { workspace, users } = session
  return (
    <div className="app" aria-busy={busy}>
      <Header {...session} navigate={navigate} />
      {workspace.role === 'admin'
        ? <Admin key={view} userId={session.user.id} users={session.users} workspace={workspace} write={write} busy={busy} />
        : <Workbench key={view} workspace={workspace} users={users} write={write} busy={busy}
            dirty={dirty} setDirty={setDirty} refreshQueue={refreshQueue}
            refreshWorkspace={() => navigate(session.user.id, workspace.project.id)} />}
      {notice && (
        <div className={`notice ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.error ? <CircleAlert size={18} /> : <CircleCheck size={18} />}
          {notice.text}<button aria-label="Dismiss message" onClick={() => setNotice(undefined)}><X size={16} /></button>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
