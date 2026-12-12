import { useEffect, useRef } from 'react'
import { ArrowLeft, Pencil } from 'lucide-react'
import { Link } from './Link'
import { safeReturn } from './navigation'
import { pageViews, readPages } from './pages'
import { writeStore } from './storage'

export function PublishedPage({ id, back, staff }: { id: string; back: string | null; staff: boolean }) {
  const page = readPages().find(item => item.id === id && item.status === 'Published')
  const counted = useRef(false)
  useEffect(() => {
    if (!page || counted.current) return
    counted.current = true
    writeStore('folio-views-' + id, pageViews(id) + 1, true)
  }, [id, page])
  const results = safeReturn(back, '/')
  return <main className="reader">
    <div className="reader-width">
      <header className="row between reader-controls">
        <Link className="page-back" href={results}><ArrowLeft size={17} />{results === '/' ? 'Search' : 'Back to results'}</Link>
        {staff && page && <Link className="page-back" href={'/staff/pages/' + id}><Pencil size={16} />Edit page</Link>}
      </header>
      {page ? <article className="published-page panel"><h1>{page.title}</h1><p>{page.text}</p></article>
        : <h1>Page not found</h1>}
    </div>
  </main>
}
