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

export interface Problem {
  number: number
  boxes: Box[]
}

export interface Turn {
  start: number
  end: number
  speaker: string
  text: string
}

export type Annotation = Record<string, string | number | Box[] | Problem[] | Turn[]>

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
  pdf?: { file: string; pages: number[]; groupByProblem?: boolean }
  instructions: string
  fields: Field[]
  review: { checks: string[] }
  members: Record<string, Role>
}

export interface Item {
  title: string
  source: string
}

export type SourceConfig = Pick<ProjectDefinition, 'modality' | 'pdf'>

export interface DatasetRef {
  datasetId: string
  version: number
}

export interface DatasetSelection extends DatasetRef {
  indices?: number[]
}

export interface DatasetSummary extends DatasetRef, SourceConfig {
  name: string
  count: number
  createdAt: string
}

export interface DatasetVersion extends DatasetSummary {
  items: Item[]
}

export interface DatasetPin extends DatasetSelection {
  name: string
  firstTask: number
  count: number
  canReuse: boolean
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
  draft?: { annotation: Annotation; savedAt: string }
}

export interface Workspace {
  project: ProjectDefinition
  role: Role
  workers: User[]
  tasks: Task[]
  datasets?: DatasetPin[]
}

export interface EditorProps<Control, Value> {
  field: Control
  source: string
  title: string
  value: Value
  onChange: (value: Value) => void
  readOnly: boolean
}
