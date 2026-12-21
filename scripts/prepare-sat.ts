import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const filename = 'sat-practice-test-5-digital.pdf'
const destination = `public/booklets/${filename}`
const expected = '1dc2a1f5cbae120433b84417306d68b4f1917f5a0283838f95aad145a86d269f'

async function download() {
  const url = `https://satsuite.collegeboard.org/media/pdf/${filename}`
  console.log(`Fetching the original SAT practice booklet from ${url}`)
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
  } catch (cause) {
    throw new Error(`Could not download the booklet. Set SAT_TEST_PDF to a local copy of ${filename}.`, { cause })
  }
}

if (existsSync('projects/sat-layout.json')) {
  const cached = existsSync(destination)
  const path = cached ? destination : process.env.SAT_TEST_PDF
  const bytes = path ? readFileSync(path) : await download()
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error(`Unexpected PDF at ${path ?? 'the download URL'}. Use the original SAT Practice Test 5 booklet; the boxes require this exact edition.`)
  }
  if (!cached) {
    mkdirSync('public/booklets', { recursive: true })
    writeFileSync(destination, bytes, { flag: 'wx' })
  }
}
