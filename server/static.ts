import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { check } from './errors.ts'
import type { openStore } from './store.ts'

const root = resolve('dist') + sep
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
  '.webm': 'audio/webm', '.flac': 'audio/flac', '.aac': 'audio/aac', '.woff2': 'font/woff2',
}

export async function serveStatic(request: IncomingMessage, response: ServerResponse, path: string) {
  check(request.method === 'GET' || request.method === 'HEAD', 405, 'Expected GET or HEAD.')
  const target = resolve(root, path === '/' ? 'index.html' : `.${path}`)
  check(target.startsWith(root), 404, 'File not found.')
  const file = await realpath(target).catch(() => null)
  check(file && file.startsWith(root), 404, 'File not found.')
  const info = await stat(file).catch(() => null)
  check(info && info.isFile(), 404, 'File not found.')

  const { start, end } = sendHeaders(request, response, info.size, types[extname(file).toLowerCase()] ?? 'application/octet-stream')
  if (request.method === 'HEAD' || !info.size) return response.end()
  await pipeline(createReadStream(file, { start, end }), response)
}

export function serveUpload(request: IncomingMessage, response: ServerResponse, path: string, store: ReturnType<typeof openStore>) {
  check(request.method === 'GET' || request.method === 'HEAD', 405, 'Expected GET or HEAD.')
  const media = store.mediaInfo(path)
  check(media, 404, 'Uploaded file not found.')
  const { start, end } = sendHeaders(request, response, Number(media.size), String(media.mime))
  if (request.method === 'HEAD') return response.end()
  response.end(store.mediaBytes(path, start, end - start + 1))
}

function sendHeaders(request: IncomingMessage, response: ServerResponse, size: number, type: string) {
  const range = request.headers.range
  let start = 0
  let end = size - 1
  response.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    response.setHeader('Content-Range', `bytes */${size}`)
    check(match && (match[1] || match[2]), 416, 'Expected a single byte range.')
    if (match[1]) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    } else {
      start = Math.max(0, size - Number(match[2]))
    }
    check(start <= end, 416, 'Range outside this file.')
    response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  response.writeHead(range ? 206 : 200, {
    'Content-Type': type,
    'Content-Length': end - start + 1,
    'X-Content-Type-Options': 'nosniff',
  })
  return { start, end }
}
