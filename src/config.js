import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** Project root (one level above /src). */
export const ROOT = path.resolve(__dirname, '..')

// Load .env from the project root if present (Node >=20.6 built-in — no dotenv dep).
try {
  process.loadEnvFile(path.join(ROOT, '.env'))
} catch {
  // No .env file — rely on real environment variables.
}

/** Gemini model used to answer questions (free tier). */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash'

/** Gemini embedding model used for retrieval. */
export const GEMINI_EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001'

/** Embedding output dimensionality (cosine is magnitude-invariant, so reduced dims are fine). */
export const EMBED_DIM = Number(process.env.EMBED_DIM || 768)

/** Number of chunks retrieved per question. */
export const TOP_K = Number(process.env.TOP_K || 5)

/** Target chunk size (characters) and overlap between chunks. */
export const CHUNK_SIZE = Number(process.env.CHUNK_SIZE || 1200)
export const CHUNK_OVERLAP = Number(process.env.CHUNK_OVERLAP || 200)

/** Where the local vector store is persisted. */
export const STORE_PATH = path.join(ROOT, 'data', 'store.json')

/** Web server port. */
export const PORT = Number(process.env.PORT || 3000)
