import type { DatasetRef, DatasetSummary, DatasetVersion, ProjectFile, ProjectSummary, User, Workspace } from '../shared/types.ts'

export type Write = (path: string, body: unknown, success: string) => Promise<void>

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

async function request<Result>(path: string, userId?: string, body?: unknown): Promise<Result> {
  const headers = new Headers()
  if (userId) headers.set('X-User-Id', userId)
  const multipart = body instanceof FormData
  if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers, body: multipart ? body : JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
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
  workspace: (userId: string, projectId: string) => request<Workspace>(`projects/${projectId}`, userId),
  write: (userId: string, projectId: string, path: string, body: unknown) =>
    request(`projects/${projectId}/${path}`, userId, body),
}
