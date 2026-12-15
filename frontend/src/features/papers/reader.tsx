import { PaperText } from './paper-text'
import { ArrowUpRight, CalendarDays, Copy, Tag } from 'lucide-react'
import { Button } from '../../components/controls'
import { useEffect, useState } from 'react'
import { arxivLink, getPaper, subjectName, type Paper } from '../../lib/data'
import { writeApi } from '../../lib/api'
import { Link } from '../../components/Link'
import { safeReturn } from '../../lib/navigation'
import { Citation } from '../search/search'
import { Icon, Notice } from '../../components/ui'
import './reader.css'

function PaperReader({ paper, back }: { paper: Paper; back: string }) {
  const [citing, setCiting] = useState(false)
  const original = arxivLink(paper)
  const primary = paper.categories?.split(/\s+/)[0]
  const date = paper.date ? new Date(paper.date) : undefined
  const dateLabel = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
    : paper.date

  return <>
    <div className="reader-width">
      <header className="reader-controls">
        <Button asChild variant="ghost"><Link back href={back} aria-label="Back to results" title="Back to results"><Icon name="back" /><span>Back to results</span></Link></Button>
        {original && <Button asChild variant="ghost"><a href={original} target="_blank" rel="noreferrer" aria-label="View on arXiv" title="View on arXiv"><ArrowUpRight size={16} /><span>View on arXiv</span></a></Button>}
        <Button variant="ghost" onClick={() => setCiting(true)} aria-label="Copy citation" title="Copy citation"><Copy size={15} /><span>Copy citation</span></Button>
      </header>
      <div className="paper-heading">
        <div className="row metadata">
          {primary && <span><Tag size={14} />Subject <strong>{subjectName(primary)}</strong> {primary !== subjectName(primary) && <>({primary})</>}</span>}
          {paper.type && <span><Icon name="file" size={15} />{paper.type}</span>}
          {paper.date && <span><CalendarDays size={14} />Date <time dateTime={paper.date}>{dateLabel}</time></span>}
        </div>
        <h1><PaperText text={paper.title} /></h1>
        {paper.authors && <p className="authors">By {paper.authors.split(',').map((name, index, people) =>
          <span key={index}><strong>{name.trim()}</strong>{index < people.length - 1 ? ', ' : ''}</span>)}</p>}
        <div className="row metadata">{paper.arxiv && <span>arXiv {paper.arxiv}</span>}{paper.doi && <span>DOI {paper.doi}</span>}{paper.license && <span>License {paper.license}</span>}</div>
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
