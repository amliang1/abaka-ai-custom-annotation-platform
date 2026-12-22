import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import type { AnnotationPreview, ProjectSummary, Workspace } from '../shared/types.ts'
import { users } from '../shared/users.ts'
import { check, RequestError } from './errors.ts'
import { bundledMedia } from './bundledMedia.ts'
import { annotationSchema, reviewRequestSchema, workerSchema } from '../shared/projects.ts'
import { readBody, readImport, readPublication } from './imports.ts'
import { serveStatic, serveUpload } from './static.ts'
import { encodeAnnotations } from './annotations.ts'
import { assign, openStore, review, saveDraft, submit } from './store.ts'

const store = openStore()
const editVersion = z.strictObject({ attempts: z.int().nonnegative(), draft: z.int().nonnegative() })

async function api(request: IncomingMessage, response: ServerResponse, path: string) {
  if (path === '/api/users') {
    check(request.method === 'GET', 405, 'Expected GET.')
    return users
  }
  const user = users.find(user => user.id === request.headers['x-user-id'])
  check(user, 401, 'Select a valid user with X-User-Id.')
  if (path === '/api/datasets' || path.startsWith('/api/datasets/')) {
    check(store.projects().some(project => project.members[user.id] === 'admin'), 403, 'Only admins can access the dataset library.')
    if (path === '/api/datasets') {
      if (request.method === 'GET') return store.listDatasets(user.id)
      check(request.method === 'POST', 405, 'Expected GET or POST.')
      return store.publishDataset(user.id, await readPublication(request))
    }
    const match = /^\/api\/datasets\/([\w-]+)\/versions\/([1-9]\d*)$/.exec(path)
    check(match, 404, 'Unknown dataset endpoint.')
    check(request.method === 'GET', 405, 'Expected GET.')
    return store.dataset(user.id, { datasetId: match[1], version: Number(match[2]) })
  }
  if (path === '/api/projects') {
    check(request.method === 'GET' || request.method === 'POST', 405, 'Expected GET or POST.')
    const accessible: ProjectSummary[] = []
    for (const { id, name, modality, members } of store.projects()) {
      const role = members[user.id]
      if (role) accessible.push({ id, name, modality, role })
    }
    if (request.method === 'GET') return accessible
    check(accessible.some(project => project.role === 'admin'), 403, 'Only admins can create projects.')
    const input = await readImport(request)
    check(input.file.members[user.id] === 'admin', 422, `Include ${user.id} as an admin in members.`)
    store.importSources(user.id, input, 'create')
    return { id: input.file.id }
  }

  const route = /^\/api\/projects\/([^/]+)(.*)$/.exec(path)
  check(route, 404, 'Unknown endpoint.')
  const [, projectId, suffix] = route
  const project = store.project(projectId)
  check(project, 404, 'Project not found.')
  const role = project.members[user.id]
  check(role, 403, 'You are not a member of this project.')
  if (!suffix) {
    check(request.method === 'GET', 405, 'Expected GET.')
    const workers = users.filter(user => project.members[user.id] === 'worker')
    const datasets = role === 'admin' ? store.pins(projectId, user.id) : undefined
    const mediaAliases = role === 'admin' ? bundledMedia : undefined
    return { project, role, workers, datasets, mediaAliases, tasks: store.tasks(projectId, role, user.id) } satisfies Workspace
  }
  if (suffix === '/export') {
    check(request.method === 'GET', 405, 'Expected GET.')
    check(role === 'admin', 403, 'Only admins can export projects.')
    const includeItems = new URLSearchParams(request.url?.split('?')[1]).get('items') === 'true'
    return { ...project, items: includeItems ? store.sources(projectId) : [] }
  }
  if (suffix === '/annotations/export' || suffix === '/annotations/preview') {
    check(request.method === 'GET', 405, 'Expected GET.')
    check(role === 'admin', 403, 'Only project admins can export annotations.')
    const { count, records } = store.approved(project, user.id)
    if (suffix === '/annotations/preview') {
      return { count, first: records.next().value ?? null } satisfies AnnotationPreview
    }
    const params = new URL(request.url!, 'http://localhost').searchParams
    const format = z.enum(['json', 'jsonl']).parse(params.get('format') ?? 'json')
    // A passed task cannot be edited or removed, so an equal count means the same set.
    if (params.has('expectedCount')) {
      const expected = z.string().regex(/^(0|[1-9]\d*)$/).parse(params.get('expectedCount'))
      check(expected === String(count), 409, 'New tasks passed review. Check the updated preview and download again.')
    }
    response.writeHead(200, {
      'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'application/x-ndjson; charset=utf-8',
      'Content-Disposition': `attachment; filename="${project.id}-approved.${format}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    return pipeline(encodeAnnotations(records, format), response)
  }

  check(request.method === 'POST', 405, 'Expected POST.')
  if (suffix === '/items') {
    check(role === 'admin', 403, 'Only admins can import items.')
    return { ok: true, ...store.importSources(user.id, await readImport(request, project), 'append') }
  } else {
    const taskRoute = /^\/tasks\/([^/]+)\/(assign|draft|submit|review)$/.exec(suffix)
    check(taskRoute, 404, 'Unknown task action.')
    const [, taskId, action] = taskRoute
    const requiredRole = action === 'assign' ? 'admin' : action === 'review' ? 'reviewer' : 'worker'
    check(role === requiredRole, 403, `Only a project ${requiredRole} can ${action} tasks.`)
    const body = await readBody(request)
    store.update(projectId, taskId, task => {
      if (action === 'assign') {
        const { workerId } = z.strictObject({ workerId: workerSchema(project) }).parse(body)
        assign(task, workerId)
      } else if (action === 'submit' || action === 'draft') {
        const { annotation, expected } = z.strictObject({
          annotation: annotationSchema(project, action), expected: editVersion.optional(),
        }).parse(body)
        if (action === 'draft') saveDraft(task, user.id, annotation, expected)
        else submit(task, user.id, annotation, expected)
      } else {
        review(task, user.id, reviewRequestSchema(project).parse(body))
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
    if (path === '/api' || path.startsWith('/api/')) {
      const result = await api(request, response, path)
      if (!response.headersSent) json(response, 200, result)
    } else if (path.startsWith('/uploads/')) serveUpload(request, response, path, store)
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
  if (address && typeof address === 'object') console.log(`Abaka AI Custom Annotation Platform listening at http://127.0.0.1:${address.port}`)
})
