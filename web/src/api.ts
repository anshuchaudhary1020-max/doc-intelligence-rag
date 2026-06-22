export type Source = {
  n: number
  source: string
  chunkIndex: number
  score: number
  snippet: string
}

export type Stats = { total: number; sources: Record<string, number> }

export type IngestResult = {
  ok: boolean
  files: number
  chunks: number
  total: number
  error?: string
}

/** Gemini models selectable from the UI. */
export const MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', hint: 'Balanced · free' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', hint: 'Smartest' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', hint: 'Fastest' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', hint: 'Legacy' },
]

export async function getStats(): Promise<Stats> {
  const res = await fetch('/api/stats')
  return res.json()
}

export async function ingestFiles(files: File[]): Promise<IngestResult> {
  const form = new FormData()
  for (const f of files) form.append('files', f)
  const res = await fetch('/api/ingest', { method: 'POST', body: form })
  return res.json()
}

export async function deleteSource(name: string): Promise<void> {
  await fetch(`/api/sources/${encodeURIComponent(name)}`, { method: 'DELETE' })
}

export async function resetIndex(): Promise<void> {
  await fetch('/api/reset', { method: 'POST' })
}

type AskParams = { question: string; k?: number; model?: string }
type AskHandlers = {
  onText: (text: string) => void
  onDone: (sources: Source[]) => void
  onError: (error: string) => void
}

/** POST the question and consume the Server-Sent-Events stream from /api/ask. */
export async function askStream(params: AskParams, handlers: AskHandlers): Promise<void> {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  if (!res.body) {
    handlers.onError('No response stream from server')
    return
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      const line = part.split('\n').find((l) => l.startsWith('data: '))
      if (!line) continue
      const msg = JSON.parse(line.slice(6))
      if (msg.type === 'text') handlers.onText(msg.text)
      else if (msg.type === 'done') handlers.onDone(msg.sources ?? [])
      else if (msg.type === 'error') handlers.onError(msg.error)
    }
  }
}
