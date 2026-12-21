import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { z } from 'zod'
import type { ProjectSummary, Workspace } from '../shared/types.ts'
import { users } from '../shared/users.ts'
import { check, RequestError } from './errors.ts'
import { annotationSchema, itemSchema, loadProjects, reviewSchema, workerSchema } from './projects.ts'
import { serveStatic } from './static.ts'
import { assign, openStore, review, submit } from './store.ts'

const store = openStore(loadProjects())

async function readBody(request: IncomingMessage): Promise<unknown> {
  check(request.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json', 415, 'Send application/json.')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    check(size <= 2 * 1024 * 1024, 413, 'Request body exceeds 2 MiB.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, 'Invalid JSON body.')
  }
}

async function api(request: IncomingMessage, path: string) {
  if (path === '/api/users') {
    check(request.method === 'GET', 405, 'Expected GET.')
    return users
  }
  const user = users.find(user => user.id === request.headers['x-user-id'])
  check(user, 401, 'Select a valid user with X-User-Id.')
  if (path === '/api/projects') {
    check(request.method === 'GET', 405, 'Expected GET.')
    const accessible: ProjectSummary[] = []
    for (const { id, name, modality, members } of store.projects.values()) {
      const role = members[user.id]
      if (role) accessible.push({ id, name, modality, role })
    }
    return accessible
  }

  const route = /^\/api\/projects\/([^/]+)(.*)$/.exec(path)
  check(route, 404, 'Unknown endpoint.')
  const [, projectId, suffix] = route
  const project = store.projects.get(projectId)
  check(project, 404, 'Project not found.')
  const role = project.members[user.id]
  check(role, 403, 'You are not a member of this project.')
  if (!suffix) {
    check(request.method === 'GET', 405, 'Expected GET.')
    const workers = users.filter(user => project.members[user.id] === 'worker')
    return { project, role, workers, tasks: store.tasks(projectId, role, user.id) } satisfies Workspace
  }

  check(request.method === 'POST', 405, 'Expected POST.')
  if (suffix === '/items') {
    check(role === 'admin', 403, 'Only admins can import items.')
    const schema = z.strictObject({ items: z.array(itemSchema(project)).min(1, 'Supply at least one item.') })
    const { items } = schema.parse(await readBody(request))
    store.importItems(projectId, items)
  } else {
    const taskRoute = /^\/tasks\/([^/]+)\/(assign|submit|review)$/.exec(suffix)
    check(taskRoute, 404, 'Unknown task action.')
    const [, taskId, action] = taskRoute
    const requiredRole = action === 'assign' ? 'admin' : action === 'submit' ? 'worker' : 'reviewer'
    check(role === requiredRole, 403, `Only a project ${requiredRole} can ${action} tasks.`)
    const body = await readBody(request)
    store.update(projectId, taskId, task => {
      if (action === 'assign') {
        const { workerId } = z.strictObject({ workerId: workerSchema(project) }).parse(body)
        assign(task, workerId)
      } else if (action === 'submit') {
        const { annotation } = z.strictObject({ annotation: annotationSchema(project) }).parse(body)
        submit(task, user.id, annotation)
      } else {
        const { decision, comment } = reviewSchema.parse(body)
        review(task, user.id, decision, comment)
      }
    })
  }
  return { ok: true }
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0])
    check(path.startsWith('/') && !path.includes('\0'), 400, 'Invalid request path.')
    if (path === '/api' || path.startsWith('/api/')) json(response, 200, await api(request, path))
    else await serveStatic(request, response, path)
  } catch (error) {
    if (response.headersSent || response.destroyed) return response.destroy()
    if (error instanceof RequestError) return json(response, error.status, { error: error.message })
    if (error instanceof URIError) return json(response, 400, { error: 'Invalid request path.' })
    if (error instanceof z.ZodError) {
      const issue = error.issues[0]
      const prefix = issue.path.length ? `${issue.path.join('.')}: ` : ''
      return json(response, 422, { error: prefix + issue.message })
    }
    console.error(error)
    json(response, 500, { error: 'Unexpected server error.' })
  }
})

server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
  const address = server.address()
  if (address && typeof address === 'object') console.log(`Relay listening at http://127.0.0.1:${address.port}`)
})
