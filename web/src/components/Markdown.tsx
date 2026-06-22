import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Renders an assistant answer as styled Markdown (lists, tables, code, etc.). */
export function Markdown({ children }: { children: string }) {
  return (
    <div
      className="prose prose-invert prose-sm max-w-none
        prose-headings:text-slate-100 prose-p:text-slate-200 prose-li:text-slate-200
        prose-strong:text-white prose-a:text-amber-400
        prose-code:text-amber-300 prose-code:before:content-[''] prose-code:after:content-['']
        prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800
        prose-table:text-slate-200 prose-th:text-slate-100"
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  )
}
