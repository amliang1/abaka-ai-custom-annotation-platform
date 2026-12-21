import { useEffect, useRef, type ReactNode } from 'react'
import { AudioLines, FileText, Image, X } from 'lucide-react'
import type { Modality, Status, User } from '../shared/types.ts'

export function ModalityIcon({ modality, size = 17 }: { modality: Modality; size?: number }) {
  const Icon = { image: Image, audio: AudioLines, text: FileText }[modality]
  return <Icon size={size} aria-hidden="true" />
}

export const statuses: Record<Status, string> = {
  unassigned: 'Unassigned', assigned: 'Assigned', submitted: 'Submitted', rework: 'Rework', passed: 'Passed',
}

export function StatusLabel({ status }: { status: Status }) {
  return <span className={`status status-${status}`}>{statuses[status]}</span>
}

export function taskNumber(number: number) {
  return `#${String(number).padStart(3, '0')}`
}

export function Avatar({ user }: { user: User }) {
  return <span aria-hidden="true" className="avatar">{user.name.split(' ').map(part => part[0]).join('').slice(0, 2)}</span>
}

export function Dialog({ title, onClose, children }: {
  title: string; onClose: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === ref.current) onClose() }}>
      <div className="dialog-frame">
        <header className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Checklist({ checks }: { checks: string[] }) {
  return <ul className="checklist">{checks.map(check => <li key={check}>{check}</li>)}</ul>
}
