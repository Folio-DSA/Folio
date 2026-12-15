import { PaperText } from '../papers/paper-text'
import { PaperAuthors } from '../papers/paper-authors'
import { PublicationInfo } from '../papers/paper-metadata'
import { Atom, BookOpen, BrainCircuit, ChevronDown, Eye, Network, Orbit } from 'lucide-react'
import { authorNames, decodeLatex } from '../../lib/latex'
import { categoryLabel } from '../../lib/arxiv-categories'
import { Badge, Button, NativeSelect, Textarea } from '../../components/controls'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  arxivLink, citation, examples, filterKeys, filterLabels, getSearchCapabilities, matchTerms, pageSize,
  paperLink, getPaperDetails, runSearchTitles, searchLink, searchOptions, sortOptions, stem, subjects, words,
  type FilterKey, type Filters, type Mode, type Paper, type ResultSet, type SearchOptions, type Sort,
} from '../../lib/data'
import { writeApi } from '../../lib/api'
import { navigate, restoreListScroll } from '../../lib/navigation'
import { Link } from '../../components/Link'
import { SearchFilters } from './filters'
import { Icon, Modal, Notice } from '../../components/ui'
import { SearchBar } from './search-bar'
import './search.css'

const subjectIcons = { 'cs.LG': Network, 'cs.AI': BrainCircuit, 'quant-ph': Atom, 'astro-ph': Orbit }

export function Home({ staff, signOut, search }: { staff: boolean; signOut: () => void; search?: string }) {
  const route = useRef(search)
  const [options, setOptions] = useState(() => search
    ? searchOptions(new URL(search, window.location.origin).searchParams) : undefined)
  const [mode, setMode] = useState<Mode>(options?.mode ?? 'keyword')
  const [value, setValue] = useState(options?.query ?? '')
  const [semanticAvailable, setSemanticAvailable] = useState(true)
  const title = useRef<HTMLHeadingElement>(null)
  const header = useRef<HTMLElement>(null)
  const shortcuts = useRef<HTMLDivElement>(null)
  const previous = useRef<DOMRect[]>([])
  const active = Boolean(options)
  useEffect(() => {
    const controller = new AbortController()
    getSearchCapabilities(controller.signal)
      .then(capabilities => {
        setSemanticAvailable(capabilities.semantic)
        if (!capabilities.semantic) {
          setMode(current => current === 'semantic' ? 'keyword' : current)
        }
      })
      .catch(() => { /* Keep the default mode available if the check fails. */ })
    return () => controller.abort()
  }, [])
  const capture = () => {
    previous.current = [title.current!, header.current!].map(element => element.getBoundingClientRect())
  }
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = []
    if (!before.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const group = header.current!
    const heading = title.current!
    const [oldHeading, oldGroup] = before
    const target = group.getBoundingClientRect()
    // Keep the title aligned within the same live, resizing header.
    const start = oldHeading.left - oldGroup.left
    const end = heading.getBoundingClientRect().left - target.left
    const timing = { duration: 380, easing: 'cubic-bezier(.25, .85, .3, 1)' }
    const animations = [
      group.animate([
        { width: `${oldGroup.width}px`, transform: `translateY(${oldGroup.top - target.top}px)` },
        { width: `${target.width}px`, transform: 'none' },
      ], timing),
      heading.animate([
        { marginLeft: `${start}px` },
        { marginLeft: `${end}px` },
      ], timing),
    ]
    animations[0].addEventListener('finish', () => {
      group.dispatchEvent(new Event('search-layout-settled', { bubbles: true }))
    }, { once: true })
    return () => animations.forEach(animation => animation.cancel())
  }, [active])

  // Keep one live header across history entries so Back and Forward can
  // capture its old geometry before switching between home and results.
  useLayoutEffect(() => {
    const next = search ? searchOptions(new URL(search, window.location.origin).searchParams) : undefined
    if (next?.mode === 'semantic' && !semanticAvailable) {
      navigate(searchLink({ ...next, mode: 'keyword' }), true)
      return
    }
    if (route.current === search) return
    route.current = search
    if (active !== Boolean(next)) {
      capture()
      const discovery = shortcuts.current!
      discovery.style.setProperty('--exit-top', discovery.getBoundingClientRect().top + window.scrollY + 'px')
    }
    setOptions(next)
    setValue(next?.query ?? '')
    setMode(next?.mode ?? 'keyword')
  }, [search, semanticAvailable, active])

  function start(next: Partial<SearchOptions>) {
    navigate(searchLink({ mode, ...next }))
  }

  function submit(query: string) {
    if (!query && !active) return
    setValue(query)
    start({ ...options, query, mode, page: 1 })
  }

  return <main className={active ? 'search-screen showing-results' : 'search-screen home'}>
    <div className="home-search">
      <header className="search-header" ref={header}>
        <h1 ref={title} className="home-heading"><button type="button" onClick={() => navigate('/')}>Folio</button></h1>
        <div className="search-field">
          <SearchBar query={options?.query} value={value} onValue={setValue} mode={mode}
            semanticAvailable={semanticAvailable}
            onMode={next => { setMode(next); if (options) start({ ...options, mode: next, page: 1 }) }} onSubmit={submit} />
        </div>
      </header>
      <div ref={shortcuts} className="discovery" inert={active}>
        <section aria-label="Example queries"><div className="examples">
          {examples.map(query => <Button variant="outline" key={query} onClick={() => submit(query.toLowerCase())}>{query}</Button>)}
        </div></section>
        <section aria-label="arXiv subjects"><div className="subjects">
          {subjects.map(([name, code]) => {
            const Glyph = subjectIcons[code]
            return <Button variant="outline" key={code} onClick={() => start({ filters: { subject: code } })}>
              <Glyph size={16} strokeWidth={1.65} /><strong>{name}</strong><span>{code}</span>
            </Button>
          })}
        </div></section>
      </div>
    </div>
    {options && <Results options={options} onChange={start} />}
    <footer className="search-screen-footer">{staff ? <><Link href="/staff">Staff workspace</Link><Button variant="ghost" onClick={signOut}>Sign out</Button></> :
      <Link href="/staff">Staff sign in</Link>}</footer>
  </main>
}

function filterValue(key: FilterKey, filters: Filters) {
  const value = filters[key]
  if (key === 'subject') {
    const code = value?.trim().split(/\s+/).pop() ?? ''
    return categoryLabel(code) !== code ? categoryLabel(code) : value ?? ''
  }
  if (key !== 'year') return value
  if (filters.yearMatch === 'before') return 'Through ' + value
  if (filters.yearMatch === 'after') return 'From ' + value
  return filters.endYear ? value + '–' + filters.endYear : value
}

function Conditions({ filters, remove, clear }: { filters: Filters; remove: (key: FilterKey) => void; clear: () => void }) {
  const active = filterKeys.filter(key => filters[key])
  if (!active.length) return null
  return <div className="conditions" role="group" aria-label="Active filters">
    {active.map(key => <Badge key={key} className="condition"><span className="condition-label">{key === 'type' ? 'Type' : filterLabels[key]}</span>
      <span className="condition-value">{filterValue(key, filters)}</span>
      <Button type="button" variant="ghost" size="icon" onClick={() => remove(key)} aria-label={'Remove ' + filterLabels[key]}><Icon name="close" size={14} /></Button>
    </Badge>)}
    <Button type="button" variant="ghost" className="clear" onClick={clear}>Clear all</Button>
  </div>
}

function withoutFilter(filters: Filters, key: FilterKey) {
  const next = { ...filters }
  delete next[key]
  if (key === 'year') { delete next.endYear; delete next.yearMatch }
  return next
}

export function Citation({ paper, close, open }: { paper: Paper; close: () => void; open: boolean }) {
  return <Modal title="Cite paper" open={open} onClose={close}>
    <CitationForm key={paper.id} paper={paper} />
  </Modal>
}

function CitationForm({ paper }: { paper: Paper }) {
  const [status, setStatus] = useState('')
  const value = citation(paper)
  return <>
    <label>Citation<Textarea readOnly value={value} rows={4} onFocus={event => event.target.select()} /></label>
    <div className="dialog-actions"><span aria-live="polite">{status}</span>
      <Button onClick={async () => {
        try { await navigator.clipboard.writeText(value); setStatus('Citation copied.') }
        catch { setStatus('Select the citation and copy it manually.') }
      }}>{status === 'Citation copied.' && <Icon name="check" size={16} />}{status === 'Citation copied.' ? 'Copied' : 'Copy citation'}</Button>
    </div>
  </>
}

function SemanticMatchTable({ paper, id, open }: { paper: Paper; id: string; open: boolean }) {
  const terms = paper.semantic_match ?? []
  const score = Math.round((paper.score ?? 0) * 100)
  return <div className="match-breakdown semantic-match" id={id} inert={!open}>
    <div>
      <p className="semantic-match-summary">
        <strong>{score}% meaning match</strong>
      </p>
      {terms.length ? <table>
        <caption>Related words found in this paper only</caption>
        <thead><tr><th scope="col">Search term</th><th scope="col">Related Terms</th></tr></thead>
        <tbody>{terms.map(item => <tr key={item.term}>
          <th scope="row">{item.term}</th>
          <td>{!item.known
            ? <span className="semantic-none">Not in the embedding vocabulary — ignored</span>
            : item.related.length
              ? <span className="semantic-related-list">{item.related.map(related => <span key={related.term} className="semantic-related"
                data-exact={related.exact || undefined}
                title={related.exact ? 'Exact match in this paper' : `Word-vector similarity ${Math.round(related.score * 100)}%`}>
                {related.term}<small>{related.exact ? 'exact' : Math.round(related.score * 100) + '%'}</small>
              </span>)}</span>
              : <span className="semantic-none">No closely related words found in this paper</span>}</td>
        </tr>)}</tbody>
      </table> : <p className="semantic-none">No query words are in the embedding vocabulary.</p>}
    </div>
  </div>
}

function MatchDetails({ paper, query, mode }: { paper: Paper; query: string; mode: Mode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (mode === 'semantic') {
    return <>
      <button type="button" className="result-action match-toggle" aria-expanded={open}
        aria-controls={id} onClick={() => setOpen(!open)}>
        Match details <ChevronDown size={16} aria-hidden="true" />
      </button>
      <SemanticMatchTable paper={paper} id={id} open={open} />
    </>
  }
  const terms = [...new Set(words(query).map(stem))]
  if (!terms.length) return null
  const title = words(decodeLatex(paper.title)).map(stem)
  const abstract = words(decodeLatex(paper.abstract || '')).map(stem)
  return <>
    <button type="button" className="result-action match-toggle" aria-expanded={open}
      aria-controls={id} onClick={() => setOpen(!open)}>
      Match details <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div className="match-breakdown" id={id} inert={!open}>
      <div><table>
        <caption>Occurrences in this paper’s title and abstract</caption>
        <thead><tr><th scope="col">Search term</th><th scope="col">Title</th><th scope="col">Abstract</th></tr></thead>
        <tbody>{terms.map(term => {
          const label = words(query).find(word => stem(word) === term)
          const inTitle = title.filter(word => word === term).length
          const inAbstract = abstract.filter(word => word === term).length
          return <tr key={term}><th scope="row">{label}</th>
            <td>{inTitle || '—'}</td><td>{inAbstract || '—'}</td></tr>
        })}</tbody>
      </table></div>
    </div>
  </>
}

function AbstractPreview({ id, text, query, open }: { id: string; text: string; query: string; open: boolean }) {
  const preview = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const node = preview.current!
    if (open === node.hasAttribute('data-expanded')) return
    // Measure the live height first so reversing a transition never jumps.
    const start = node.getBoundingClientRect().height
    node.getAnimations().forEach(animation => animation.cancel())
    node.toggleAttribute('data-expanded', open)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const end = node.getBoundingClientRect().height
    if (start === end) return
    // Keep all lines laid out while closing. Restore the ellipsis on finish.
    node.animate([
      { height: start + 'px', display: 'block' },
      { height: end + 'px', display: 'block' },
    ], { duration: 320, easing: 'cubic-bezier(.22,.8,.28,1)' })
  }, [open])

  const terms = new Set(words(query).map(stem))
  if (!terms.size) return <p className="snippet abstract-preview" ref={preview} id={id}><PaperText text={text} /></p>
  const counts = new Map<string, number>()
  for (const word of words(decodeLatex(text))) {
    if (terms.has(stem(word))) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  return <p className="snippet abstract-preview" ref={preview} id={id}>
    <PaperText text={text} renderText={part => part.split(/([\p{L}\p{N}]+)/gu).map((word, i) => {
      const count = counts.get(word.toLowerCase())
      return count ? <mark key={i} className="query-match" title={count + (count === 1 ? ' occurrence' : ' occurrences') + ' in abstract'}>{word}</mark> : word
    })} />
  </p>
}

type PaperResultProps = {
  paper: Paper
  index: number
  href: string
  query: string
  mode?: Mode
  open: boolean
  toggleAbstract: () => void
  detailsPending?: boolean
  metadata?: ReactNode
  status?: ReactNode
  actions?: ReactNode
}

export function PaperResult({ paper, index, href, query, mode = 'keyword', open, toggleAbstract, detailsPending = false, metadata, status, actions }: PaperResultProps) {
  const source = arxivLink(paper)
  const abstractId = 'result-abstract-' + paper.id
  const [citing, setCiting] = useState<boolean>()
  const [previewing, setPreviewing] = useState<boolean>()
  const authorTitle = authorNames(paper.authors).join(', ')
  return <article className="paper-result" style={{ '--result-order': Math.min(index, 5) } as CSSProperties}>
    <div className="result-top">
      <div>
        <div className="metadata">
          {metadata ?? <PublicationInfo {...paper} />}
        </div>
        <h2>
          <Button type="button" variant="ghost" size="icon" className="paper-preview-trigger" aria-haspopup="dialog"
            aria-label={'Preview ' + decodeLatex(paper.title)} onClick={() => setPreviewing(true)}>
            <Eye size={18} aria-hidden="true" />
          </Button>
          <Link href={source || href} target={source ? '_blank' : undefined} rel={source ? 'noopener noreferrer' : undefined}
            title={decodeLatex(paper.title)}><PaperText text={paper.title} /></Link>
          <button className="abstract-toggle" disabled={detailsPending} aria-expanded={open} aria-controls={abstractId}
            aria-label={(open ? 'Collapse' : 'Expand') + ' abstract for ' + decodeLatex(paper.title)} onClick={toggleAbstract}>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
        </h2>
      </div>
    </div>
    <p className="result-authors" data-loading={detailsPending || undefined} title={authorTitle || undefined}>
      {detailsPending ? 'Loading authors…' : <PaperAuthors authors={paper.authors} compact />}
    </p>
    {detailsPending ? (
      <p id={abstractId} className="snippet abstract-preview abstract-loading">
        <BookOpen size={20} aria-hidden="true" />
        Loading abstract…
      </p>
    ) : (
      <AbstractPreview id={abstractId} text={paper.abstract || paper.snippet || 'Abstract unavailable.'} query={query} open={open} />
    )}
    <div className="result-actions row">
      {source && <a className="result-action" href={source}><Icon name="external" size={16} />arXiv</a>}
      <button type="button" className="result-action" disabled={detailsPending} onClick={() => setCiting(true)}><Icon name="cite" size={16} />Cite</button>
      {status}
      {query && (detailsPending
        ? <button type="button" className="result-action match-toggle" disabled>Match details <ChevronDown size={16} aria-hidden="true" /></button>
        : <MatchDetails paper={paper} query={query} mode={mode} />)}
    </div>
    {actions}
    {previewing !== undefined && <Modal className="paper-preview" open={previewing}
      title={<PaperText text={paper.title} />} onClose={() => setPreviewing(false)}>
      {paper.authors && <PaperAuthors authors={paper.authors} />}
      <section>
        <h3>Abstract</h3>
        <p><PaperText text={detailsPending ? 'Loading abstract…' : paper.abstract || 'Abstract unavailable.'} /></p>
      </section>
      {source && <div className="dialog-actions">
        <Button asChild variant="outline"><a href={source} target="_blank" rel="noopener noreferrer">View on arXiv <Icon name="external" size={16} /></a></Button>
      </div>}
    </Modal>}
    {citing !== undefined && <Citation paper={paper} open={citing} close={() => setCiting(false)} />}
  </article>
}

export function QueryRun({ query, mode, results, elapsed, demo }: {
  query: string; mode: Mode; results: Paper[]; elapsed: number; demo?: boolean
}) {
  const termCount = new Set(words(query)).size
  const recognized = new Set(results.flatMap(paper => matchTerms(query, paper.title + ' ' + (paper.abstract || paper.snippet || '')))).size

  return <div className="query-run">
    <span>{mode === 'keyword' ? 'Keyword' : 'Meaning'}</span>
    <span>{Math.round(elapsed)} ms{demo ? ' demo' : ''}</span>
    {termCount > 0 && <span title="Terms found in titles and abstracts on this page">{recognized}/{termCount} {termCount === 1 ? 'term' : 'terms'}</span>}
  </div>
}

function Results({ options, onChange }: { options: SearchOptions; onChange: (options: SearchOptions) => void }) {
  const location = searchLink(options)
  const [loaded, setLoaded] = useState<{ key: string; data: ResultSet; pending: boolean }>()
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ key: string; message: string }>()
  const [expanded, setExpanded] = useState<Set<Paper['id']>>(() => new Set())
  const [filtersOpen, setFiltersOpen] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const restoreHeading = useRef(false)
  const stateKey = location + ':' + retry
  const data = loaded?.key === stateKey ? loaded.data : undefined
  const detailsPending = Boolean(data && loaded?.pending)
  useLayoutEffect(() => {
    if (data && !detailsPending) restoreListScroll()
  }, [data, detailsPending])
  const error = failure?.key === stateKey ? failure.message : ''
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const titles = await runSearchTitles(options, signal)
      if (signal.aborted) return
      setExpanded(new Set())
      const pending = !titles.demo && titles.results.length > 0
      setLoaded({ key: stateKey, data: titles, pending })
      if (!pending) return

      try {
        const details = await getPaperDetails(titles.results.map(paper => paper.id), signal)
        if (signal.aborted) return
        const results = titles.results.map(paper => ({ ...paper, ...details[String(paper.id)] }))
        setLoaded({ key: stateKey, data: { ...titles, results }, pending: false })
      } catch {
        // Keep titles and links available if the second request fails.
        if (!signal.aborted) setLoaded({ key: stateKey, data: titles, pending: false })
      }
    }
    load().catch(err => {
      if (!signal.aborted) setFailure({ key: stateKey, message: String(err.message ?? err) })
    })
    return () => controller.abort()
  }, [options, stateKey])
  useEffect(() => {
    if (data && restoreHeading.current) { heading.current?.focus(); restoreHeading.current = false }
  }, [data])

  const update = (next: Partial<SearchOptions>) => {
    onChange({ ...options, page: 1, ...next })
  }
  const clear = (focusHeading = false) => { restoreHeading.current = focusHeading; update({ filters: {} }) }
  const pageCount = Math.ceil((data?.total ?? 0) / pageSize)
  const filterCount = filterKeys.filter(key => options.filters[key]).length
  return <div className="results">
    <section aria-label="Search results" aria-busy={!error && (!data || detailsPending)}>
      <header className="result-summary">
        <div className="result-summary-main">
          <h2 ref={heading} tabIndex={-1} aria-live="polite">{data ? options.mode === 'semantic' && options.query
            ? <><strong>Top {data.total.toLocaleString()} {data.total === 1 ? 'match' : 'matches'}</strong>
              <span> for “{options.query}”</span></>
            : <><strong>{data.total.toLocaleString()} {data.total === 1 ? 'result' : 'results'}</strong>
              {options.query && <span> for “{options.query}”</span>}</>
            : error ? 'Search results' : 'Loading…'}</h2>
          {data && <QueryRun query={options.query} mode={options.mode} {...data} />}
          <div className="row result-settings"><label className="sort">Sort by<NativeSelect aria-label="Sort by" value={options.sort} onChange={e => update({ sort: e.target.value as Sort })}>
            {Object.entries(sortOptions).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </NativeSelect></label>
          <Button type="button" variant="outline" className="filter-trigger" aria-label={filterCount ? 'Filters, ' + filterCount + ' active' : 'Filters'}
            aria-haspopup="dialog" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}>
            <Icon name="filter" size={16} />Filters{filterCount > 0 && <Badge>{filterCount}</Badge>}
          </Button></div>
        </div>
        <Conditions filters={options.filters} clear={() => clear()} remove={key => update({ filters: withoutFilter(options.filters, key) })} />
      </header>
      {error && <Notice error>{error} <Button type="button" onClick={() => setRetry(retry + 1)}>Try again</Button></Notice>}
      {data?.demo && <div className="source-note"><span>Demo index{data.fallback ? ' · Search API unavailable' : ''}</span>
        {data.fallback && <Button type="button" variant="ghost" onClick={() => setRetry(retry + 1)}>Retry API</Button>}
        {options.mode === 'semantic' && <span>Meaning mode is simulated.</span>}</div>}
      {data?.sample && !data.demo && <div className="source-note">The API returned sample records. <Button variant="ghost" onClick={() => update({ demo: true })}>Try demo index</Button></div>}
      {data?.total === 0 && <div className="empty">
        <h2>{filterCount ? 'No papers match these filters' : 'No papers match this query'}</h2>
        <p>{filterCount ? 'Clear the filters to search all papers for this query.' : 'Try a broader query or a different search mode.'}</p>
        {filterCount > 0 && <Button onClick={() => clear(true)}>Clear filters</Button>}
      </div>}
      {data?.results.map((paper, index) => {
        const href = paperLink(paper, location)
        const open = expanded.has(paper.id)
        function toggleAbstract() {
          const next = new Set(expanded)
          if (open) next.delete(paper.id)
          else {
            next.add(paper.id)
            if (!String(paper.id).startsWith('demo-')) writeApi('/pages/' + paper.id + '/views', 'POST').catch(() => {})
          }
          setExpanded(next)
        }
        return <PaperResult key={paper.id} paper={paper} index={index} href={href} detailsPending={detailsPending}
          query={options.query} mode={options.mode} open={open} toggleAbstract={toggleAbstract} />
      })}
      {data && data.total > 0 && !data.results.length && <div className="empty"><h2>No papers on this page</h2>
        <Button variant="outline" onClick={() => update({ page: 1 })}>Go to first page</Button>
      </div>}
      {pageCount > 1 && <nav className="pagination" aria-label="Pagination">
        <Button type="button" variant="ghost" size="icon" aria-label="Previous page" disabled={options.page <= 1} onClick={() => update({ page: options.page - 1 })}>‹</Button>
        {Array.from({ length: Math.min(pageCount, 5) }, (_, index) => Math.max(1, Math.min(options.page - 2, pageCount - 4)) + index).map(page =>
          <Button key={page} variant="outline" size="icon" aria-label={'Page ' + page} aria-current={page === options.page ? 'page' : undefined}
            onClick={() => update({ page })}>{page}</Button>)}
        <Button type="button" variant="ghost" size="icon" aria-label="Next page" disabled={options.page >= pageCount} onClick={() => update({ page: options.page + 1 })}>›</Button>
      </nav>}
    </section>
    <SearchFilters options={options} open={filtersOpen} close={() => setFiltersOpen(false)}
      apply={filters => { setFiltersOpen(false); update({ filters }) }} />
  </div>
}
