import express from 'express'
import multer from 'multer'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rename, unlink } from 'node:fs/promises'
import { ingestFile } from './ingest.js'
import { answerQuestion } from './ask.js'
import { loadStore, saveStore } from './store.js'
import { PORT } from './config.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const upload = multer({ dest: path.join(os.tmpdir(), 'rag-uploads') })

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '..', 'public')))

// --- Ingest uploaded files ---
app.post('/api/ingest', upload.array('files'), async (req, res) => {
  const tempPaths = []
  try {
    let files = 0
    let chunks = 0
    let total = 0
    for (const f of req.files || []) {
      // multer strips the extension; restore it so extraction can detect the type.
      const dest = f.path + path.extname(f.originalname)
      await rename(f.path, dest)
      tempPaths.push(dest)
      const r = await ingestFile(dest, f.originalname)
      if (r.chunks) {
        files += 1
        chunks += r.chunks
        total = r.total
      }
    }
    res.json({ ok: true, files, chunks, total })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  } finally {
    for (const p of tempPaths) {
      try {
        await unlink(p)
      } catch {
        /* best effort */
      }
    }
  }
})

// --- Ask a question (streamed answer + citations via SSE) ---
app.post('/api/ask', async (req, res) => {
  const question = req.body?.question?.trim()
  if (!question) {
    res.status(400).json({ error: 'question is required' })
    return
  }
  const k = Number(req.body?.k) || undefined
  const model = req.body?.model || undefined

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  const send = (type, data) => res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`)

  try {
    const { sources } = await answerQuestion(question, {
      k,
      model,
      onText: (text) => send('text', { text }),
    })
    send('done', { sources })
  } catch (err) {
    send('error', { error: err.message })
  } finally {
    res.end()
  }
})

// --- Index stats ---
app.get('/api/stats', async (_req, res) => {
  const store = await loadStore()
  const sources = {}
  for (const r of store.records) sources[r.source] = (sources[r.source] || 0) + 1
  res.json({ total: store.records.length, sources })
})

// --- Delete one document's chunks from the index ---
app.delete('/api/sources/:name', async (req, res) => {
  const name = req.params.name
  const store = await loadStore()
  const before = store.records.length
  store.records = store.records.filter((r) => r.source !== name)
  await saveStore(store)
  res.json({ ok: true, removed: before - store.records.length, total: store.records.length })
})

// --- Clear the whole index ---
app.post('/api/reset', async (_req, res) => {
  await saveStore({ records: [] })
  res.json({ ok: true })
})

app.listen(PORT, () => {
  console.log(`\n  Document Intelligence / RAG Q&A`)
  console.log(`  Open  http://localhost:${PORT}\n`)
})
