import type { ProjectSummary, User, Workspace } from '../shared/types.ts'

export type Write = (path: string, body: unknown, success: string) => Promise<void>

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

async function request<Result>(path: string, userId?: string, body?: unknown): Promise<Result> {
  const headers = new Headers()
  if (userId) headers.set('X-User-Id', userId)
  if (body) headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}

export const api = {
  users: () => request<User[]>('users'),
  projects: (userId: string) => request<ProjectSummary[]>('projects', userId),
  workspace: (userId: string, projectId: string) => request<Workspace>(`projects/${projectId}`, userId),
  write: (userId: string, projectId: string, path: string, body: unknown) =>
    request(`projects/${projectId}/${path}`, userId, body),
}
