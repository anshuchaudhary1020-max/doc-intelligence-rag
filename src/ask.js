import { GoogleGenAI } from '@google/genai'
import { GEMINI_MODEL, TOP_K } from './config.js'
import { embedQuery } from './embeddings.js'
import { loadStore, search } from './store.js'
import { isTransient, sleep } from './util.js'

const SYSTEM_PROMPT = `You are a precise document question-answering assistant.
Answer the user's question using ONLY the numbered context excerpts provided.
Cite the excerpts you rely on with their bracketed numbers, e.g. [1], [2].
If the excerpts do not contain the answer, say so clearly instead of guessing.
Lead with the answer, then add brief supporting detail.`

let client
function getClient() {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY is not set (add it to .env)')
  client ??= new GoogleGenAI({ apiKey: key })
  return client
}

/** Embed the question and return the top-k most relevant chunks. */
export async function retrieve(question, k = TOP_K) {
  const store = await loadStore()
  if (store.records.length === 0) return []
  const queryVec = await embedQuery(question)
  return search(store, queryVec, k)
}

/**
 * Answer a question over the indexed documents.
 * Retrieved chunks are numbered and passed to Gemini as context; the model is
 * asked to cite the numbers it uses, and we return the matching source list so
 * the UI/CLI can show exactly which passages backed the answer.
 *
 * @param {string} question
 * @param {{ k?: number, model?: string, onText?: (t:string)=>void }} [opts]
 */
export async function answerQuestion(question, { k = TOP_K, model = GEMINI_MODEL, onText } = {}) {
  const chunks = await retrieve(question, k)
  if (chunks.length === 0) {
    const message = 'No documents have been indexed yet. Ingest some documents first.'
    onText?.(message)
    return { text: message, sources: [] }
  }

  const sources = chunks.map((c, i) => ({
    n: i + 1,
    source: c.source,
    chunkIndex: c.chunkIndex,
    score: Number(c.score.toFixed(4)),
    snippet: c.text.replace(/\s+/g, ' ').slice(0, 240),
  }))

  const context = chunks
    .map((c, i) => `[${i + 1}] (${c.source}, chunk ${c.chunkIndex})\n${c.text}`)
    .join('\n\n---\n\n')

  const prompt = `Context:\n\n${context}\n\n---\n\nQuestion: ${question}`

  const ai = getClient()
  let text = ''

  const config = {
    systemInstruction: SYSTEM_PROMPT,
    maxOutputTokens: 2048,
    // Disable Gemini 2.5 "thinking" — faster and lighter on the free tier.
    thinkingConfig: { thinkingBudget: 0 },
  }

  // Retry transient overload (503) / rate-limit (429) errors, but only while
  // nothing has streamed yet — otherwise we'd duplicate already-sent text.
  const maxAttempts = 4
  for (let attempt = 1; ; attempt++) {
    try {
      const stream = await ai.models.generateContentStream({ model, contents: prompt, config })
      for await (const chunk of stream) {
        const t = chunk.text
        if (t) {
          text += t
          onText?.(t)
        }
      }
      break
    } catch (err) {
      if (text === '' && attempt < maxAttempts && isTransient(err)) {
        await sleep(1200 * attempt)
        continue
      }
      throw err
    }
  }

  return { text, sources }
}
