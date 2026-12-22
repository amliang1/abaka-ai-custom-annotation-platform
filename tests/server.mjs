import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

export async function startServer(t) {
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, DB_PATH: ':memory:', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(server, 'close')
  t.after(async () => {
    server.kill()
    await closed
  })
  const output = createInterface({ input: server.stdout })
  const [line] = await Promise.race([once(output, 'line', { signal: AbortSignal.timeout(10000) }), closed])
  const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert.ok(origin, `Server did not start: ${line}`)
  return origin
}

export async function startAdminApi(t) {
  const origin = await startServer(t)
  async function api(path, fields, status = 200) {
    const body = fields && new FormData()
    for (const [key, value] of Object.entries(fields ?? {})) {
      if (key === 'dataset') body.set(key, new File([JSON.stringify(value)], 'items.json'))
      else body.set(key, value instanceof File || typeof value === 'string' ? value : JSON.stringify(value))
    }
    const response = await fetch(origin + '/api' + path, {
      method: body ? 'POST' : 'GET', headers: { 'X-User-Id': 'alex' }, body,
    })
    const result = await response.json()
    assert.equal(response.status, status, result.error ?? path)
    return result
  }
  return { api, origin }
}
