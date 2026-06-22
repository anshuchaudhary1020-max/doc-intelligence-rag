/**
 * Split text into overlapping chunks, preferring paragraph boundaries.
 * Overlap preserves context across chunk edges so retrieval doesn't cut
 * an answer in half.
 */
export function chunkText(text, size, overlap) {
  const clean = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!clean) return []

  const paragraphs = clean.split(/\n\n+/)
  const chunks = []
  let current = ''

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para
    if (candidate.length > size && current) {
      chunks.push(current.trim())
      // Start the next chunk with a tail of the previous one for overlap.
      const tail = current.slice(-overlap)
      current = `${tail}\n\n${para}`
    } else {
      current = candidate
    }
  }
  if (current.trim()) chunks.push(current.trim())

  // Hard-split any chunk that is still much larger than `size`
  // (e.g. a single enormous paragraph with no blank lines).
  const out = []
  const step = Math.max(1, size - overlap)
  for (const c of chunks) {
    if (c.length <= size * 1.5) {
      out.push(c)
    } else {
      for (let i = 0; i < c.length; i += step) {
        out.push(c.slice(i, i + size).trim())
      }
    }
  }
  return out.filter(Boolean)
}
