/** Detect transient Gemini/network errors that are worth retrying. */
export function isTransient(err) {
  const s = `${err?.status ?? ''} ${err?.code ?? ''} ${err?.message ?? err ?? ''}`.toLowerCase()
  return (
    /\b(429|500|502|503|504)\b/.test(s) ||
    s.includes('unavailable') ||
    s.includes('overloaded') ||
    s.includes('high demand') ||
    s.includes('resource_exhausted') ||
    s.includes('rate limit') ||
    s.includes('internal error') ||
    s.includes('fetch failed') ||
    s.includes('timeout')
  )
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Run `fn`, retrying on transient errors with linear backoff.
 * @param {() => Promise<T>} fn
 * @param {{ retries?: number, baseMs?: number, onRetry?: (attempt:number)=>void }} [opts]
 */
export async function withRetry(fn, { retries = 3, baseMs = 1200, onRetry } = {}) {
  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt < retries && isTransient(err)) {
        onRetry?.(attempt + 1)
        await sleep(baseMs * (attempt + 1))
        continue
      }
      throw err
    }
  }
  throw lastErr
}
