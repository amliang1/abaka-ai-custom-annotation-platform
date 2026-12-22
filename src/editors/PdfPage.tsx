import { useEffect, useRef } from 'react'
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

interface Props {
  source: string
  page: number
  title: string
  onReady: (size: { width: number; height: number }) => void
  onError: (failed: boolean) => void
}

let cached: { file: string; task: PDFDocumentLoadingTask } | undefined

async function openCachedDocument(file: string, pdf: typeof import('pdfjs-dist')) {
  if (cached?.file !== file) {
    void cached?.task.destroy()
    cached = { file, task: pdf.getDocument({ url: file }) }
  }
  const { task } = cached
  try {
    return await task.promise
  } catch (error) {
    if (cached?.task === task) cached = undefined
    throw error
  }
}

export function PdfPage({ source, page, title, onReady, onError }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let staged: PDFDocumentLoadingTask | undefined
    let render: RenderTask | undefined
    let disposed = false
    async function draw() {
      const pdf = await import('pdfjs-dist')
      if (disposed) return
      pdf.GlobalWorkerOptions.workerSrc = workerUrl
      const file = source.split('#')[0]
      // Staged documents belong to this preview and must never enter the shared cache.
      if (file.startsWith('blob:')) staged = pdf.getDocument({ url: file })
      const booklet = staged ? await staged.promise : await openCachedDocument(file, pdf)
      if (disposed) return
      const sheet = await booklet.getPage(page)
      const canvas = ref.current
      if (disposed || !canvas) return
      const viewport = sheet.getViewport({ scale: 3 })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      render = sheet.render({ canvas, viewport })
      await render.promise
      if (!disposed) onReady({ width: canvas.width, height: canvas.height })
    }
    void draw().catch(() => { if (!disposed) onError(true) })
    return () => {
      disposed = true
      render?.cancel()
      void staged?.destroy()
    }
  }, [source, page, onReady, onError])
  return <canvas ref={ref} role="img" aria-label={`${title}, PDF page ${page}`} />
}
