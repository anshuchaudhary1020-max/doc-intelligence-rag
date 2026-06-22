import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Upload,
  Trash2,
  SlidersHorizontal,
  Send,
  Copy,
  Check,
  FileText,
  Sparkles,
  Database,
  Loader2,
  Plus,
  MessageSquare,
  Quote,
} from 'lucide-react'
import {
  askStream,
  deleteSource,
  getStats,
  ingestFiles,
  resetIndex,
  MODELS,
  type Source,
  type Stats,
} from './api'
import { Markdown } from './components/Markdown'

type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  sources?: Source[]
  error?: string
  pending?: boolean
}

type Conversation = {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
}

const SUGGESTIONS = [
  'Summarize the key points of these documents.',
  'What are the main risks or warnings mentioned?',
  'List the most important dates and deadlines.',
  'What action items can you find?',
]

const LS_KEY = 'docintel.chats.v1'
const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)
const newConv = (): Conversation => ({ id: uid(), title: 'New chat', messages: [], createdAt: Date.now() })

function loadConversations(): Conversation[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations())
  const [currentId, setCurrentId] = useState<string>(() => loadConversations()[0]?.id ?? '')
  const [switching, setSwitching] = useState(false)

  const [stats, setStats] = useState<Stats>({ total: 0, sources: {} })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)

  const [model, setModel] = useState(MODELS[0].id)
  const [topK, setTopK] = useState(5)
  const [showSettings, setShowSettings] = useState(false)

  const [ingestMsg, setIngestMsg] = useState('')
  const [ingestOk, setIngestOk] = useState(false)
  const [ingestBusy, setIngestBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)

  const fileRef = useRef<HTMLInputElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  // Ensure there is always exactly one valid active conversation.
  useEffect(() => {
    if (conversations.length === 0) {
      const c = newConv()
      setConversations([c])
      setCurrentId(c.id)
    } else if (!conversations.some((c) => c.id === currentId)) {
      setCurrentId(conversations[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    localStorage.setItem(LS_KEY, JSON.stringify(conversations))
  }, [conversations])

  const refresh = () => getStats().then(setStats).catch(() => {})
  useEffect(() => {
    refresh()
  }, [])

  const current = conversations.find((c) => c.id === currentId)
  const messages = current?.messages ?? []

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, switching])

  const docEntries = Object.entries(stats.sources)

  // ---- Conversation management ----
  function newChat() {
    const c = newConv()
    setConversations((cs) => [c, ...cs])
    setCurrentId(c.id)
  }

  async function selectConversation(id: string) {
    if (id === currentId || switching) return
    setSwitching(true) // brief premium loading transition
    await sleep(550)
    setCurrentId(id)
    setSwitching(false)
  }

  function deleteConversation(id: string) {
    const rest = conversations.filter((c) => c.id !== id)
    if (rest.length === 0) {
      const c = newConv()
      setConversations([c])
      setCurrentId(c.id)
      return
    }
    setConversations(rest)
    if (id === currentId) setCurrentId(rest[0].id)
  }

  // ---- Documents ----
  async function handleFiles(files: File[]) {
    if (!files.length) return
    setIngestBusy(true)
    setIngestOk(false)
    setIngestMsg(`Indexing ${files.length} file(s)…`)
    try {
      const r = await ingestFiles(files)
      if (!r.ok) throw new Error(r.error || 'ingest failed')
      setIngestOk(true)
      setIngestMsg(`Indexed ${r.files} file(s) · ${r.chunks} chunks`)
      refresh()
    } catch (e) {
      setIngestMsg('Error: ' + (e as Error).message)
    } finally {
      setIngestBusy(false)
    }
  }

  async function handleDelete(name: string) {
    await deleteSource(name)
    await sleep(400)
    refresh()
  }

  async function handleClearIndex() {
    setClearing(true)
    await resetIndex()
    await sleep(500)
    setClearing(false)
    setIngestMsg('')
    refresh()
  }

  // ---- Ask ----
  async function send(text?: string) {
    const q = (text ?? input).trim()
    if (!q || busy) return
    const convId = currentId
    const aId = uid()
    setConversations((cs) =>
      cs.map((c) => {
        if (c.id !== convId) return c
        const title = c.messages.length === 0 ? q.slice(0, 42) : c.title
        return {
          ...c,
          title,
          messages: [
            ...c.messages,
            { id: uid(), role: 'user', text: q },
            { id: aId, role: 'assistant', text: '', sources: [], pending: true },
          ],
        }
      }),
    )
    setInput('')
    setBusy(true)

    const patch = (fn: (m: ChatMessage[]) => ChatMessage[]) =>
      setConversations((cs) => cs.map((c) => (c.id === convId ? { ...c, messages: fn(c.messages) } : c)))

    try {
      await askStream(
        { question: q, k: topK, model },
        {
          onText: (t) =>
            patch((m) => m.map((x) => (x.id === aId ? { ...x, text: x.text + t, pending: false } : x))),
          onDone: (s) => patch((m) => m.map((x) => (x.id === aId ? { ...x, sources: s, pending: false } : x))),
          onError: (e) => patch((m) => m.map((x) => (x.id === aId ? { ...x, error: e, pending: false } : x))),
        },
      )
    } catch (e) {
      patch((m) => m.map((x) => (x.id === aId ? { ...x, error: (e as Error).message, pending: false } : x)))
    } finally {
      setBusy(false)
    }
  }

  async function copy(id: string, text: string) {
    await navigator.clipboard?.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500)
  }

  return (
    <div className="flex h-screen flex-col text-slate-100">
      {/* Header */}
      <header className="glass flex shrink-0 items-center justify-between px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 shadow-lg shadow-amber-500/30">
            <Sparkles className="h-5 w-5 text-amber-950" />
          </div>
          <div>
            <h1 className="bg-gradient-to-r from-white to-slate-300 bg-clip-text text-[15px] font-semibold leading-tight tracking-tight text-transparent">
              Document Intelligence
            </h1>
            <p className="text-xs text-slate-400">RAG Q&amp;A · Gemini</p>
          </div>
        </div>
        <button
          onClick={() => setShowSettings((s) => !s)}
          className={
            'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-all ' +
            (showSettings
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
              : 'border-white/10 text-slate-300 hover:bg-white/5')
          }
        >
          <SlidersHorizontal className="h-4 w-4" /> Settings
        </button>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-white/[0.015] p-4">
          <button
            onClick={newChat}
            className="mb-4 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 py-2.5 text-sm font-semibold text-amber-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110"
          >
            <Plus className="h-4 w-4" /> New chat
          </button>

          {/* Chat history */}
          <div className="mb-5">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
              <MessageSquare className="h-3.5 w-3.5" /> Chats
            </div>
            <div className="space-y-1">
              <AnimatePresence initial={false}>
                {conversations.map((c) => (
                  <motion.div
                    key={c.id}
                    layout
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    className={
                      'group flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 transition ' +
                      (c.id === currentId
                        ? 'border-amber-400/40 bg-amber-400/10'
                        : 'border-transparent hover:border-white/10 hover:bg-white/5')
                    }
                    onClick={() => selectConversation(c.id)}
                  >
                    <MessageSquare
                      className={'h-3.5 w-3.5 shrink-0 ' + (c.id === currentId ? 'text-amber-400' : 'text-slate-500')}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-slate-200">{c.title || 'New chat'}</div>
                      <div className="text-[10px] text-slate-500">{timeAgo(c.createdAt)}</div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        deleteConversation(c.id)
                      }}
                      className="text-slate-500 opacity-0 transition hover:text-red-400 group-hover:opacity-100"
                      title="Delete chat"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </div>

          {/* Documents */}
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
            <Database className="h-3.5 w-3.5" /> Documents
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              handleFiles([...e.dataTransfer.files])
            }}
            className={
              'flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-5 text-center text-sm transition ' +
              (dragging
                ? 'border-amber-400 bg-amber-400/10 text-slate-100'
                : 'border-white/15 text-slate-400 hover:border-amber-400/50 hover:bg-white/5')
            }
          >
            {ingestBusy ? (
              <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
            ) : (
              <Upload className="h-5 w-5 text-amber-400" />
            )}
            <span>
              Drop files or <b className="text-amber-400">browse</b>
            </span>
            <span className="text-[11px] text-slate-500">PDF · DOCX · TXT · MD</span>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={(e) => handleFiles([...(e.target.files ?? [])])}
            />
          </div>
          {ingestMsg && (
            <p className={'mt-2 text-xs ' + (ingestOk ? 'text-emerald-400' : 'text-slate-400')}>{ingestMsg}</p>
          )}
          <div className="mt-3 space-y-1.5">
            <AnimatePresence initial={false}>
              {docEntries.length === 0 ? (
                <p className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-500">
                  No documents yet
                </p>
              ) : (
                docEntries.map(([name, n]) => (
                  <motion.div
                    key={name}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, height: 0 }}
                    className="group flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-slate-200" title={name}>
                        {name}
                      </div>
                      <div className="text-[10px] text-slate-500">{n} chunks</div>
                    </div>
                    <button
                      onClick={() => handleDelete(name)}
                      title="Remove"
                      className="text-slate-500 opacity-0 transition hover:text-red-400 group-hover:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </motion.div>
                ))
              )}
            </AnimatePresence>
          </div>
          {docEntries.length > 0 && (
            <button
              onClick={handleClearIndex}
              disabled={clearing}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 py-1.5 text-xs text-slate-400 transition hover:border-red-400/40 hover:text-red-400 disabled:opacity-50"
            >
              {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Clear all ({stats.total} chunks)
            </button>
          )}

          {/* Settings */}
          <AnimatePresence>
            {showSettings && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-5 overflow-hidden"
              >
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                  <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Settings
                  </div>
                  <label className="mb-1 block text-xs text-slate-400">Model</label>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="mb-4 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:outline focus:outline-2 focus:outline-amber-400"
                  >
                    {MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — {m.hint}
                      </option>
                    ))}
                  </select>
                  <label className="mb-1 flex items-center justify-between text-xs text-slate-400">
                    <span>Sources retrieved (Top-K)</span>
                    <span className="font-mono text-amber-300">{topK}</span>
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={topK}
                    onChange={(e) => setTopK(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </aside>

        {/* Chat */}
        <main className="relative flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
            <div className="mx-auto max-w-3xl">
              {/* switching loader */}
              <AnimatePresence>
                {switching && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex h-64 items-center justify-center"
                  >
                    <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                  </motion.div>
                )}
              </AnimatePresence>

              {!switching && messages.length === 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-10 text-center"
                >
                  <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber-400/20 to-orange-600/20 ring-1 ring-amber-400/30">
                    <Sparkles className="h-7 w-7 text-amber-400" />
                  </div>
                  <h2 className="text-lg font-semibold">Ask anything about your documents</h2>
                  <p className="mt-1 text-sm text-slate-400">
                    {stats.total > 0
                      ? `${stats.total} chunks indexed · pick a question to start`
                      : 'Upload a document on the left, then ask a question.'}
                  </p>
                  <div className="mx-auto mt-6 grid max-w-xl gap-2 sm:grid-cols-2">
                    {SUGGESTIONS.map((s, i) => (
                      <motion.button
                        key={s}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 * i }}
                        onClick={() => send(s)}
                        disabled={stats.total === 0 || busy}
                        className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-left text-sm text-slate-300 transition hover:border-amber-400/40 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {s}
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}

              {!switching && messages.length > 0 && (
                <div className="space-y-5">
                  {messages.map((m) =>
                    m.role === 'user' ? (
                      <motion.div
                        key={m.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex justify-end"
                      >
                        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-amber-500 to-orange-600 px-4 py-2.5 text-[15px] text-amber-950 shadow-lg shadow-amber-500/10">
                          {m.text}
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key={m.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-col gap-2"
                      >
                        {m.pending && !m.text ? (
                          // Only the dots while waiting — no bubble/notch.
                          <div className="flex items-center gap-1.5 py-1 pl-1">
                            {[0, 1, 2].map((i) => (
                              <span
                                key={i}
                                className="typing-dot h-2 w-2 rounded-full bg-amber-400"
                                style={{ animationDelay: `${i * 0.18}s` }}
                              />
                            ))}
                          </div>
                        ) : (
                          <div className="glass rounded-2xl rounded-bl-md px-4 py-3">
                            {m.error ? (
                              <p className="text-sm text-red-400">⚠ {m.error}</p>
                            ) : (
                              <Markdown>{m.text}</Markdown>
                            )}
                            {!m.error && m.text && (
                              <button
                                onClick={() => copy(m.id, m.text)}
                                className="mt-2 flex items-center gap-1 text-xs text-slate-500 transition hover:text-slate-300"
                              >
                                {copiedId === m.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" /> Copy
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}

                        {m.sources && m.sources.length > 0 && (
                          <details className="group glass rounded-xl">
                            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-medium text-slate-400">
                              <Quote className="h-3.5 w-3.5 text-amber-400" />
                              {m.sources.length} source{m.sources.length > 1 ? 's' : ''}
                              <span className="ml-auto text-slate-600 group-open:hidden">show</span>
                              <span className="ml-auto hidden text-slate-600 group-open:inline">hide</span>
                            </summary>
                            <div className="grid gap-1.5 px-3 pb-3">
                              {m.sources.map((s) => (
                                <div
                                  key={s.n}
                                  className="rounded-md border-l-2 border-amber-500/70 bg-slate-900/60 px-3 py-2 text-xs"
                                >
                                  <div className="font-semibold text-amber-300">
                                    [{s.n}] {s.source} · chunk {s.chunkIndex}{' '}
                                    <span className="font-normal text-slate-500">(score {s.score})</span>
                                  </div>
                                  {s.snippet && <div className="mt-0.5 italic text-slate-400">“{s.snippet}…”</div>}
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </motion.div>
                    ),
                  )}
                  <div ref={bottomRef} />
                </div>
              )}
            </div>
          </div>

          {/* Composer */}
          <div className="glass shrink-0 px-4 py-3 md:px-8">
            <div className="mx-auto flex max-w-3xl items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                rows={1}
                placeholder={
                  stats.total > 0
                    ? 'Ask a question…  (Enter to send, Shift+Enter for new line)'
                    : 'Upload a document first…'
                }
                className="max-h-40 min-h-[48px] flex-1 resize-none rounded-xl border border-white/10 bg-slate-900/80 px-4 py-3 text-[15px] text-slate-100 placeholder:text-slate-500 focus:outline focus:outline-2 focus:outline-amber-400"
              />
              <button
                onClick={() => send()}
                disabled={busy || !input.trim()}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-amber-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </div>
            <p className="mx-auto mt-1.5 max-w-3xl text-center text-[11px] text-slate-600">
              Answers come from your indexed documents · {MODELS.find((m) => m.id === model)?.label}
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}
