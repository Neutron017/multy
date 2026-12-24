import React, { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
GlobalWorkerOptions.workerSrc = worker
export default function Pdf({ source }) {
  const ref = useRef(),
    [doc, set] = useState(null),
    [num, page] = useState(1),
    [error, fail] = useState(false)
  useEffect(() => {
    let cancel = false
    const job = getDocument({ url: source, isEvalSupported: false, maxImageSize: 24000000 })
    job.promise
      .then((d) => {
        if (!cancel) set(d)
      })
      .catch(() => {
        if (!cancel) fail(true)
      })
    return () => {
      cancel = true
      job.destroy()
    }
  }, [source])
  useEffect(() => {
    if (!doc) return
    let cancelled = false,
      task
    doc
      .getPage(num)
      .then((p) => {
        if (cancelled) return
        const c = ref.current,
          v = p.getViewport({ scale: 1 }),
          viewport = p.getViewport({ scale: Math.min(3, 1500 / v.width, 3000 / v.height) })
        c.width = viewport.width
        c.height = viewport.height
        c.parentElement.scrollTop = 0
        task = p.render({ canvasContext: c.getContext('2d'), viewport })
        return task.promise
      })
      .catch(() => {
        if (!cancelled) fail(true)
      })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, num])
  if (error) return <p>Не удалось показать PDF. Скачайте его и откройте на устройстве.</p>
  return (
    <>
      {!doc && <p>Открываем PDF…</p>}
      <div style={{ maxHeight: '52dvh', overflow: 'auto', border: '1px solid #e6e9ef' }}>
        <canvas ref={ref} style={{ width: '100%', display: 'block' }} />
      </div>
      {doc?.numPages > 1 && (
        <div className="row">
          <button className="lib-btn" disabled={num === 1} onClick={() => page(num - 1)}>
            Назад
          </button>
          {num} / {doc.numPages}
          <button className="lib-btn" disabled={num === doc.numPages} onClick={() => page(num + 1)}>
            Далее
          </button>
        </div>
      )}
    </>
  )
}
