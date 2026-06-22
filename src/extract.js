import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFParse } from 'pdf-parse'
import mammoth from 'mammoth'

/** File extensions we know how to read. */
export const SUPPORTED = ['.pdf', '.docx', '.txt', '.md']

/**
 * Extract plain text from a document. The extension is taken from `filePath`,
 * so callers that work with temp files must give the temp file the right ext.
 */
export async function extractText(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.pdf': {
      const buf = await readFile(filePath)
      const parser = new PDFParse({ data: buf })
      try {
        // pageJoiner: '\n\n' separates pages with a paragraph break instead of
        // the default "-- N of M --" marker, keeping chunk text and citations clean.
        const result = await parser.getText({ pageJoiner: '\n\n' })
        return result.text
      } finally {
        await parser.destroy()
      }
    }
    case '.docx': {
      const { value } = await mammoth.extractRawText({ path: filePath })
      return value
    }
    case '.txt':
    case '.md':
      return readFile(filePath, 'utf8')
    default:
      throw new Error(`unsupported file type "${ext}"`)
  }
}
