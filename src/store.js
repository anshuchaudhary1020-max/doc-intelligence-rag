import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { STORE_PATH } from './config.js'

/**
 * The store is a flat list of records:
 *   { id, source, chunkIndex, text, vector }
 * Persisted as JSON. Fine for thousands of chunks; swap for a real vector DB
 * if the corpus grows large.
 */

export async function loadStore() {
  if (!existsSync(STORE_PATH)) return { records: [] }
  try {
    return JSON.parse(await readFile(STORE_PATH, 'utf8'))
  } catch {
    return { records: [] }
  }
}

export async function saveStore(store) {
  await mkdir(path.dirname(STORE_PATH), { recursive: true })
  await writeFile(STORE_PATH, JSON.stringify(store))
}

function cosineSimilarity(a, b) {
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8)
}

/** Return the top-k records most similar to `queryVec`, with a `score`. */
export function search(store, queryVec, k) {
  return store.records
    .map((r) => ({ ...r, score: cosineSimilarity(queryVec, r.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
}
