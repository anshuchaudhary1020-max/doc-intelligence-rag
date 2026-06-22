import { GoogleGenAI } from '@google/genai'
import { GEMINI_EMBED_MODEL, EMBED_DIM } from './config.js'
import { withRetry } from './util.js'

const BATCH_SIZE = 100 // Gemini batch-embed limit per request.

let client
function getClient() {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY is not set (add it to .env)')
  client ??= new GoogleGenAI({ apiKey: key })
  return client
}

/**
 * Embed an array of texts with Gemini.
 * @param {string[]} texts
 * @param {'RETRIEVAL_DOCUMENT'|'RETRIEVAL_QUERY'} taskType
 * @returns {Promise<number[][]>} one vector per input, in the same order
 */
async function embed(texts, taskType) {
  const ai = getClient()
  const vectors = []
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE)
    const res = await withRetry(() =>
      ai.models.embedContent({
        model: GEMINI_EMBED_MODEL,
        contents: batch,
        config: { taskType, outputDimensionality: EMBED_DIM },
      }),
    )
    // res.embeddings is returned in the same order as the inputs.
    for (const e of res.embeddings) vectors.push(e.values)
  }
  return vectors
}

// Documents and queries use different task types for better retrieval quality.
export const embedDocuments = (texts) => embed(texts, 'RETRIEVAL_DOCUMENT')
export const embedQuery = async (query) => (await embed([query], 'RETRIEVAL_QUERY'))[0]
