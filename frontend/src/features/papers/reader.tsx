import { PaperText } from './paper-text'
import { PaperAuthors } from './paper-authors'
import { PublicationInfo } from './paper-metadata'
import { ArrowUpRight, Copy } from 'lucide-react'
import { Button } from '../../components/controls'
import { useEffect, useState } from 'react'
import { arxivLink, getPaper, type Paper } from '../../lib/data'
import { writeApi } from '../../lib/api'
import { Link } from '../../components/Link'
import { safeReturn } from '../../lib/navigation'
import { Citation } from '../search/search'
import { Icon, Notice } from '../../components/ui'
import './reader.css'

function PaperReader({ paper, back }: { paper: Paper; back: string }) {
  const [citing, setCiting] = useState(false)
  const original = arxivLink(paper)

  return <>
    <div className="reader-width">
      <header className="reader-controls">
        <Button asChild variant="ghost"><Link back href={back} aria-label="Back to results" title="Back to results"><Icon name="back" /><span>Back to results</span></Link></Button>
        {original && <Button asChild variant="ghost"><a href={original} target="_blank" rel="noreferrer" aria-label="View on arXiv" title="View on arXiv"><ArrowUpRight size={16} /><span>View on arXiv</span></a></Button>}
        <Button variant="ghost" onClick={() => setCiting(true)} aria-label="Copy citation" title="Copy citation"><Copy size={15} /><span>Copy citation</span></Button>
      </header>
      <div className="paper-heading">
        <div className="row metadata">
          <PublicationInfo date={paper.date} type={paper.type} venue={paper.venue} arxiv={paper.arxiv} categories={paper.categories} />
        </div>
        <h1><PaperText text={paper.title} /></h1>
        {paper.authors && <p className="authors"><span className="authors-label">By</span><PaperAuthors authors={paper.authors} /></p>}
        <div className="row metadata reader-identifiers">
          {paper.arxiv && <span>arXiv {paper.arxiv}</span>}
          {paper.doi && <span>DOI {paper.doi}</span>}
          {paper.license && <span>License {paper.license}</span>}
        </div>
      </div>
    </div>
    <article className="reader-body reader-width"><section>
      <h2>Abstract</h2><p><PaperText text={paper.abstract || 'Abstract unavailable.'} /></p>
    </section></article>
    <Citation paper={paper} open={citing} close={() => setCiting(false)} />
  </>
}

export function Reader({ id, params }: { id: string; params: URLSearchParams }) {
  const [paper, setPaper] = useState<Paper>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const back = safeReturn(params.get('back'), '/search')
  useEffect(() => {
    const controller = new AbortController()
    getPaper(id, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setPaper(result)
      if (!id.startsWith('demo-')) writeApi('/pages/' + id + '/views', 'POST').catch(() => {})
    }).catch(err => {
      if (!controller.signal.aborted) setError(String(err.message ?? err))
    })
    return () => controller.abort()
  }, [id, retry])
  return <main className="reader">
    {paper ? <PaperReader paper={paper} back={back} /> : <div className="reader-width">
      <header className="reader-controls"><Link back href={back}><Icon name="back" />Back to results</Link></header>
      {error ? <Notice error>{error} <Button type="button" onClick={() => { setError(''); setRetry(retry + 1) }}>Try again</Button></Notice> : <p className="hint" role="status">Loading paper…</p>}
    </div>}
  </main>
}
