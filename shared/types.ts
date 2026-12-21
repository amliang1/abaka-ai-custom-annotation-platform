export type Role = 'admin' | 'worker' | 'reviewer'
export type Modality = 'image' | 'audio' | 'text'
export type Status = 'unassigned' | 'assigned' | 'submitted' | 'rework' | 'passed'
export type Decision = 'pass' | 'fail'

export interface User {
  id: string
  name: string
}

interface BaseField {
  id: string
  label: string
  help?: string
}

export type BoxesField = BaseField & {
  type: 'boxes'
  classes: string[]
  min: number
  requiredClasses?: string[]
  uniqueClasses?: string[]
}
export type TurnsField = BaseField & { type: 'turns'; speakers: string[]; min: number }
export type FormField = BaseField & (
  | { type: 'choice'; options: string[] }
  | { type: 'rating'; max: number; low: string; high: string }
  | { type: 'text'; minLength: number; placeholder?: string }
)
export type Field = BoxesField | TurnsField | FormField

export interface Box {
  x: number
  y: number
  width: number
  height: number
  label: string
}

export interface Turn {
  start: number
  end: number
  speaker: string
  text: string
}

export type Annotation = Record<string, string | number | Box[] | Turn[]>

export interface ProjectSummary {
  id: string
  name: string
  modality: Modality
  role: Role
}

export interface ProjectDefinition {
  id: string
  name: string
  modality: Modality
  pdf?: { file: string; pages: number[] }
  instructions: string
  fields: Field[]
  review: { checks: string[] }
  members: Record<string, Role>
}

export interface Item {
  title: string
  source: string
}

export interface SeedItem extends Item {
  seed?: {
    workerId: string
    annotation?: Annotation
    review?: { decision: Decision; comment: string }
  }
}

export type ProjectFile = ProjectDefinition & { items: SeedItem[] }

export interface Attempt {
  annotation: Annotation
  submittedAt: string
  review: { reviewerId: string; decision: Decision; comment: string; reviewedAt: string } | null
}

export interface Task extends Item {
  id: string
  number: number
  workerId: string | null
  status: Status
  attempts: Attempt[]
}

export interface Workspace {
  project: ProjectDefinition
  role: Role
  workers: User[]
  tasks: Task[]
}

export interface EditorProps<Control, Value> {
  field: Control
  source: string
  title: string
  value: Value
  onChange: (value: Value) => void
  readOnly: boolean
}
