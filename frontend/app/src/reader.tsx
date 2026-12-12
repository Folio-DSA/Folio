import { ArrowUpRight, CalendarDays, Copy, Tag } from 'lucide-react'
import { Button } from './components/controls'
import { useEffect, useRef, useState } from 'react'
import { arxivLink, getPaper, subjectName, type Paper } from './data'
import { Link } from './Link'
import { safeReturn } from './navigation'
import { Citation } from './search'
import { Icon, Notice } from './ui'
import './reader.css'

const sectionId = (index: number) => 'paper-section-' + index

function PaperReader({ paper, back }: { paper: Paper; back: string }) {
  const [citing, setCiting] = useState(false)
  const [current, setCurrent] = useState(0)
  const [progress, setProgress] = useState(0)
  const article = useRef<HTMLElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const sections = [{ title: 'Abstract', body: paper.abstract || 'The abstract is not available.' }, ...(paper.sections ?? [])]
  const original = paper.original || arxivLink(paper)
  const pdf = paper.pdf || arxivLink(paper, true)
  const isDemo = String(paper.id).startsWith('demo-')
  const primary = paper.categories?.split(/\s+/)[0]
  const date = paper.date ? new Date(paper.date) : undefined
  const dateLabel = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
    : paper.date

  useEffect(() => {
    let frame: number | undefined
    const update = () => {
      frame = undefined
      if (!article.current) return
      const stick = (tabs.current?.offsetHeight ?? 44) + 18
      const reader = article.current.getBoundingClientRect()
      const distance = reader.height - window.innerHeight + stick
      const amount = distance > 0 ? (stick - reader.top) / distance * 100 : reader.bottom <= window.innerHeight ? 100 : 0
      setProgress(Math.max(0, Math.min(100, amount)))
      let index = 0
      for (const element of article.current.querySelectorAll('section[data-index]')) {
        if (element.getBoundingClientRect().top <= stick + 12) index = Number((element as HTMLElement).dataset.index)
      }
      setCurrent(distance > 0 && amount >= 99.9 ? article.current.querySelectorAll('section[data-index]').length - 1 : index)
    }
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(update) }
    update()
    addEventListener('scroll', schedule, { passive: true })
    addEventListener('resize', schedule)
    const observer = new ResizeObserver(schedule)
    if (article.current) observer.observe(article.current)
    return () => {
      removeEventListener('scroll', schedule)
      removeEventListener('resize', schedule)
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [paper.id])
  useEffect(() => {
    const tab = tabs.current?.querySelector<HTMLAnchorElement>('[aria-current="location"]')
    const track = tabs.current?.querySelector<HTMLElement>('.reader-tab-list')
    if (!tab || !track) return
    const tabBounds = tab.getBoundingClientRect()
    const trackBounds = track.getBoundingClientRect()
    if (tabBounds.left < trackBounds.left) track.scrollLeft += tabBounds.left - trackBounds.left
    if (tabBounds.right > trackBounds.right) track.scrollLeft += tabBounds.right - trackBounds.right
  }, [current])

  return <>
    <div className="reader-width">
      <header className="reader-controls">
        <Button asChild variant="ghost"><Link href={back} aria-label="Back to results" title="Back to results"><Icon name="back" /><span>Back to results</span></Link></Button>
        {pdf && <Button asChild variant="ghost"><a href={pdf} target="_blank" rel="noreferrer" aria-label="View PDF" title="View PDF"><Icon name="file" /><span>View PDF</span></a></Button>}
        {original && <Button asChild variant="ghost"><a href={original} target="_blank" rel="noreferrer" aria-label="Read original" title="Read original"><ArrowUpRight size={16} /><span>Read original</span></a></Button>}
        <Button variant="ghost" onClick={() => setCiting(true)} aria-label="Copy citation" title="Copy citation"><Copy size={15} /><span>Copy citation</span></Button>
      </header>
      <div className="paper-heading">
        <div className="row metadata">
          {primary && <span><Tag size={14} />Subject <strong>{subjectName(primary)}</strong> {primary !== subjectName(primary) && <>({primary})</>}</span>}
          {paper.type && <span><Icon name="file" size={15} />{paper.type}</span>}
          {paper.date && <span><CalendarDays size={14} />Submitted <time dateTime={paper.date}>{dateLabel}</time></span>}
        </div>
        <h1>{paper.title}</h1>
        {paper.authors && <p className="authors">By {paper.authors.split(',').map((name, index, people) =>
          <span key={index}><strong>{name.trim()}</strong>{index < people.length - 1 ? ', ' : ''}</span>)}</p>}
        <div className="row metadata">{paper.arxiv && <span>arXiv {paper.arxiv}</span>}{paper.doi && <span>DOI {paper.doi}</span>}{paper.license && <span>License {paper.license}</span>}</div>
      </div>
    </div>
    <nav className="reader-tabs reader-width" aria-label="Paper sections" ref={tabs}>
      <div className="reader-tab-list">{sections.map((section, index) =>
        <a href={'#' + sectionId(index)} key={section.title} aria-current={current === index ? 'location' : undefined}
          onClick={event => {
            event.preventDefault()
            const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
            document.getElementById(sectionId(index))?.scrollIntoView({ behavior })
          }}>{section.title}</a>)}</div>
      <div className="reading-track" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <div style={{ transform: 'scaleX(' + progress / 100 + ')' }} />
      </div>
    </nav>
    <article className="reader-width reader-body" ref={article}>
      {isDemo && <p className="source-note">Demo record</p>}
      {sections.map((section, index) => <section key={section.title} id={sectionId(index)} data-index={index}>
        <h2>{section.title}</h2><p>{section.body}</p>
        {section.title === 'Empirical study' && paper.arxiv === '2401.15444v1' && <>
          <table className="metrics-table"><caption>Selected test accuracy (%)</caption><thead><tr><th>Model</th><th>NCI1</th><th>Cora</th><th>Reddit-B</th></tr></thead>
            <tbody>{[['GCN','80.68','79.74','91.25'],['GAT','79.54','83.03','90.85'],['GCN-CAL','81.07','80.21','91.15'],['GAT-CAL','80.49','83.16','91.30']].map(row =>
              <tr key={row[0]}><th scope="row">{row[0]}</th>{row.slice(1).map(value => <td key={value}>{value}</td>)}</tr>)}</tbody>
          </table>
          <p className="hint">Selected values from Table II. See the original paper for all datasets.</p>
        </>}
        {section.title === 'References' && original && <a href={original} target="_blank" rel="noreferrer">See all references on arXiv <Icon name="external" size={14} /></a>}
      </section>)}
    </article>
    <Citation paper={paper} open={citing} close={() => setCiting(false)} />
  </>
}

export function Reader({ id, params, staff }: { id: string; params: URLSearchParams; staff: boolean }) {
  const [paper, setPaper] = useState<Paper>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const back = safeReturn(params.get('back'), staff ? '/staff/search' : '/search')
  useEffect(() => {
    const controller = new AbortController()
    getPaper(id, controller.signal).then(result => {
      if (!controller.signal.aborted) setPaper(result)
    }).catch(err => {
      if (!controller.signal.aborted) setError(String(err.message ?? err))
    })
    return () => controller.abort()
  }, [id, retry])
  return <main className="reader">
    {paper ? <PaperReader paper={paper} back={back} /> : <div className="reader-width">
      <header className="reader-controls"><Link href={back}><Icon name="back" />Back to results</Link></header>
      {error ? <Notice error>{error} <Button type="button" onClick={() => { setError(''); setRetry(retry + 1) }}>Try again</Button></Notice> : <p className="hint" role="status">Loading paper…</p>}
    </div>}
  </main>
}
