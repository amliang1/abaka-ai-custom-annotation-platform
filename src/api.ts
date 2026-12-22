import type {
  AnnotationFormat, AnnotationPreview, DatasetRef, DatasetSummary, DatasetVersion, ProjectFile, ProjectSummary, User, Workspace,
} from '../shared/types.ts'

type WriteResult = { ok: true; created?: number; skipped?: number }
export type Write = (path: string, body: unknown, success: string | ((result: WriteResult) => string)) => Promise<void>

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

async function fetchApi(path: string, userId?: string, body?: unknown, signal?: AbortSignal) {
  const headers = new Headers()
  if (userId) headers.set('X-User-Id', userId)
  const multipart = body instanceof FormData
  if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers, body: multipart ? body : JSON.stringify(body), signal,
  })
  if (!response.ok) {
    const data = await response.json()
    throw new ApiError(response.status, data.error || `Request failed (${response.status})`)
  }
  return response
}

async function request<Result>(path: string, userId?: string, body?: unknown): Promise<Result> {
  return (await fetchApi(path, userId, body)).json()
}

export const api = {
  users: () => request<User[]>('users'),
  projects: (userId: string) => request<ProjectSummary[]>('projects', userId),
  datasets: (userId: string) => request<DatasetSummary[]>('datasets', userId),
  dataset: (userId: string, { datasetId, version }: DatasetRef) =>
    request<DatasetVersion>(`datasets/${datasetId}/versions/${version}`, userId),
  publish: (userId: string, form: FormData) => request<DatasetRef>('datasets', userId, form),
  createProject: (userId: string, form: FormData) => request<{ id: string }>('projects', userId, form),
  exportProject: (userId: string, projectId: string, items: boolean) =>
    request<ProjectFile>(`projects/${projectId}/export?items=${items}`, userId),
  previewAnnotations: (userId: string, projectId: string) =>
    request<AnnotationPreview>(`projects/${projectId}/annotations/preview`, userId),
  exportAnnotations: async (userId: string, projectId: string, format: AnnotationFormat, count: number, signal: AbortSignal) => {
    const path = `projects/${projectId}/annotations/export?format=${format}&expectedCount=${count}`
    return (await fetchApi(path, userId, undefined, signal)).blob()
  },
  workspace: (userId: string, projectId: string) => request<Workspace>(`projects/${projectId}`, userId),
  write: (userId: string, projectId: string, path: string, body: unknown) =>
    request<WriteResult>(`projects/${projectId}/${path}`, userId, body),
}
