#!/usr/bin/env node
import { ingestPath } from './ingest.js'
import { answerQuestion } from './ask.js'
import { loadStore, saveStore } from './store.js'

const [, , command, ...rest] = process.argv

function printHelp() {
  console.log(`Document Intelligence / RAG Q&A

Usage:
  node src/cli.js ingest <file-or-folder>   Index PDF / DOCX / TXT / MD documents
  node src/cli.js ask "<question>"          Ask a question over the index
  node src/cli.js stats                     Show what's indexed
  node src/cli.js reset                     Clear the index

Setup:
  Put ANTHROPIC_API_KEY and VOYAGE_API_KEY in a .env file (see .env.example).`)
}

async function main() {
  switch (command) {
    case 'ingest': {
      const target = rest[0]
      if (!target) {
        console.error('Usage: node src/cli.js ingest <file-or-folder>')
        process.exit(1)
      }
      const result = await ingestPath(target, { onProgress: (m) => console.log(m) })
      console.log(
        `\nDone. Indexed ${result.files} file(s), ${result.chunks} chunk(s). ` +
          `Index now holds ${result.total} chunk(s).`,
      )
      break
    }

    case 'ask': {
      const question = rest.join(' ').trim()
      if (!question) {
        console.error('Usage: node src/cli.js ask "your question"')
        process.exit(1)
      }
      process.stdout.write('\n')
      const { sources } = await answerQuestion(question, {
        onText: (t) => process.stdout.write(t),
      })
      process.stdout.write('\n')

      if (sources.length) {
        console.log('\nSources:')
        for (const s of sources) {
          console.log(`  [${s.n}] ${s.source} (chunk ${s.chunkIndex}, score ${s.score})`)
        }
      }
      break
    }

    case 'stats': {
      const store = await loadStore()
      const bySource = {}
      for (const r of store.records) bySource[r.source] = (bySource[r.source] || 0) + 1
      console.log(`Indexed chunks: ${store.records.length}`)
      for (const [source, n] of Object.entries(bySource)) {
        console.log(`  • ${source}: ${n} chunk(s)`)
      }
      break
    }

    case 'reset':
      await saveStore({ records: [] })
      console.log('Index cleared.')
      break

    default:
      printHelp()
  }
}

main().catch((err) => {
  console.error('\nError:', err.message)
  process.exit(1)
})
