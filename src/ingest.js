import path from 'node:path'
import { stat, readdir } from 'node:fs/promises'
import { extractText, SUPPORTED } from './extract.js'
import { chunkText } from './chunk.js'
import { embedDocuments } from './embeddings.js'
import { loadStore, saveStore } from './store.js'
import { CHUNK_SIZE, CHUNK_OVERLAP } from './config.js'

/** Recursively collect supported files from a file or directory path. */
async function collectFiles(target) {
  const info = await stat(target)
  if (info.isDirectory()) {
    const entries = await readdir(target, { withFileTypes: true })
    const files = []
    for (const entry of entries) {
      const full = path.join(target, entry.name)
      if (entry.isDirectory()) {
        files.push(...(await collectFiles(full)))
      } else if (SUPPORTED.includes(path.extname(entry.name).toLowerCase())) {
        files.push(full)
      }
    }
    return files
  }
  return SUPPORTED.includes(path.extname(target).toLowerCase()) ? [target] : []
}

/**
 * Extract, chunk, embed, and add one file's chunks to `store` (in place).
 * Re-ingesting a file with the same display name replaces its old chunks.
 * @returns number of chunks added
 */
async function processFile(filePath, displayName, store, onProgress) {
  const name = displayName || path.basename(filePath)
  onProgress?.(`Extracting ${name} ...`)

  let text
  try {
    text = await extractText(filePath)
  } catch (err) {
    onProgress?.(`  skipped ${name}: ${err.message}`)
    return 0
  }

  const chunks = chunkText(text, CHUNK_SIZE, CHUNK_OVERLAP)
  if (chunks.length === 0) {
    onProgress?.(`  ${name}: no extractable text`)
    return 0
  }

  onProgress?.(`  embedding ${chunks.length} chunk(s) ...`)
  const vectors = await embedDocuments(chunks)

  // Replace any previous version of this source.
  store.records = store.records.filter((r) => r.source !== name)
  chunks.forEach((c, i) => {
    store.records.push({
      id: `${name}#${i}`,
      source: name,
      chunkIndex: i,
      text: c,
      vector: vectors[i],
    })
  })
  return chunks.length
}

/** Ingest a single file (used by the web upload endpoint). */
export async function ingestFile(filePath, displayName, { onProgress } = {}) {
  const store = await loadStore()
  const added = await processFile(filePath, displayName, store, onProgress)
  await saveStore(store)
  return { files: added ? 1 : 0, chunks: added, total: store.records.length }
}

/** Ingest a file or directory (used by the CLI). */
export async function ingestPath(target, { onProgress } = {}) {
  const files = await collectFiles(target)
  if (files.length === 0) {
    onProgress?.('No supported files found (.pdf, .docx, .txt, .md).')
  }
  const store = await loadStore()
  let chunks = 0
  let fileCount = 0
  for (const file of files) {
    const added = await processFile(file, path.basename(file), store, onProgress)
    if (added) {
      chunks += added
      fileCount += 1
    }
  }
  await saveStore(store)
  return { files: fileCount, chunks, total: store.records.length }
}
