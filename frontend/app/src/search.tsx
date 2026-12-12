import { Atom, BrainCircuit, Network, Orbit } from 'lucide-react'
import { Badge, Button, Input, NativeSelect, Textarea } from './components/controls'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import {
  citation, examples, filterKeys, filterLabels, getApi, matchTerms, pageSize, paperLink, runSearch,
  searchLink, searchOptions, sortOptions, subjects, words,
  type FilterKey, type Filters, type Mode, type Paper, type ResultSet, type SearchOptions, type Sort,
} from './data'
import { Link } from './Link'
import { readStore, writeStore } from './storage'
import { SearchFilters } from './filters'
import { Tooltip } from './components/tooltip'
import { Icon, Modal, Notice } from './ui'
import './search.css'

const subjectIcons = { 'cs.LG': Network, 'cs.AI': BrainCircuit, 'quant-ph': Atom, 'astro-ph': Orbit }

function SearchBar({ query = '', value, onValue, mode, onMode, onSubmit }: {
  query?: string; value: string; onValue: (value: string) => void; mode: Mode; onMode: (mode: Mode) => void; onSubmit: (query: string) => void
}) {

  const [suggestions, setSuggestions] = useState<string[]>([])
  const suggestionsId = useId()
  useEffect(() => {
    const controller = new AbortController()
    const prefix = value.trim()
    if (prefix.length < 2 || /\s/.test(prefix) || prefix === query) return
    const timer = window.setTimeout(() => {
      getApi<{ suggestions: string[] }>('/suggest?' + new URLSearchParams({ prefix }), controller.signal)
        .then(data => setSuggestions(data.suggestions)).catch(() => {})
    }, 160)
    return () => { clearTimeout(timer); controller.abort() }
  }, [value, query])
  function submit(event: FormEvent) {
    event.preventDefault()
    setSuggestions([])
    onSubmit(value.trim())
  }
  return <form className="search-bar" role="search" onSubmit={submit}>
    <div className="modes" data-mode={mode} role="group" aria-label="Search mode">
      <Tooltip content="Search by keyword">
        <Button variant="ghost" size="icon" type="button" aria-label="Keyword" aria-pressed={mode === 'keyword'} onClick={() => onMode('keyword')}><Icon name="search" size={21} /></Button>
      </Tooltip>
      <Tooltip content="Search by meaning">
        <Button variant="ghost" size="icon" type="button" aria-label="Meaning" aria-pressed={mode === 'semantic'} onClick={() => onMode('semantic')}><Icon name="meaning" size={21} /></Button>
      </Tooltip>
    </div>
    <span aria-hidden="true" className="mode-divider" />
    <Input aria-label="Search papers" placeholder={mode === 'keyword' ? 'Search papers' : 'Describe a topic'} value={value} list={suggestionsId}
      onChange={event => { onValue(event.target.value); setSuggestions([]) }} />
    <datalist id={suggestionsId}>{suggestions.map(item => <option value={item} key={item} />)}</datalist>
    <Button size="icon" className="search-submit" aria-label="Submit search" type="submit"><Icon name="arrow" size={21} /></Button>
  </form>
}

export function Home({ staff, signOut, initialSearch }: { staff: boolean; signOut: () => void; initialSearch?: string }) {
  const [options, setOptions] = useState(() => initialSearch
    ? searchOptions(new URL(initialSearch, window.location.origin).searchParams) : undefined)
  const [mode, setMode] = useState<Mode>(options?.mode ?? 'keyword')
  const [value, setValue] = useState(options?.query ?? '')
  const title = useRef<HTMLHeadingElement>(null)
  const header = useRef<HTMLElement>(null)
  const shortcuts = useRef<HTMLDivElement>(null)
  const previous = useRef<DOMRect[]>([])
  const active = Boolean(options)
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

  function start(next: Partial<SearchOptions>) {
    if (!active) {
      capture()
      const discovery = shortcuts.current!
      discovery.style.setProperty('--exit-top', discovery.getBoundingClientRect().top + window.scrollY + 'px')
    }
    setOptions({ query: '', mode, sort: 'relevance', page: 1, filters: {}, demo: false, ...next })
  }

  function reset() {
    if (!active) return
    window.scrollTo({ top: 0, behavior: 'instant' })
    capture()
    setOptions(undefined)
    setValue('')
  }

  function submit(query: string) {
    if (!query && !active) return
    setValue(query)
    start({ ...options, query, mode, page: 1 })
  }

  return <main className={active ? 'search-screen showing-results' : 'search-screen home'}>
    <div className="home-search">
      <header className="search-header" ref={header}>
        <h1 ref={title} className="home-heading"><button type="button" onClick={reset}>Folio</button></h1>
        <div className="search-field">
          <SearchBar query={options?.query} value={value} onValue={setValue} mode={mode}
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
            return <Button variant="outline" key={code} onClick={() => start({ filters: { subject: code }, demo: true })}>
              <Glyph size={16} strokeWidth={1.65} /><strong>{name}</strong><span>{code}</span>
            </Button>
          })}
        </div></section>
      </div>
    </div>
    {options && <Results options={options} staff={staff} onChange={setOptions} reset={reset} />}
    <footer className="search-screen-footer">{staff ? <><Link href="/staff">Staff workspace</Link><Button variant="ghost" onClick={signOut}>Sign out</Button></> :
      <Link href="/staff">Staff sign in</Link>}</footer>
  </main>
}

function filterValue(key: FilterKey, filters: Filters) {
  const value = filters[key]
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

function MatchDetails({ paper, query }: { paper: Paper; query: string }) {
  const title = matchTerms(query, paper.title)
  const excerpt = matchTerms(query, paper.snippet || paper.abstract || '')
  const phrase = query.trim().length > 0 && paper.title.toLowerCase().includes(query.trim().toLowerCase())
  const summary = phrase ? 'Exact phrase in title' : title.length ? 'Title terms: ' + title.join(', ') : 'Visible excerpt'
  return <div className="match-evidence"><span>{summary}</span>
    <details><summary>Match details</summary><div className="match-detail">
      <div><strong>Title</strong> {title.join(', ') || 'No exact terms'}</div>
      <div><strong>Excerpt</strong> {excerpt.join(', ') || 'No exact terms'}</div>
    </div></details>
  </div>
}

function MatchExcerpt({ text, query }: { text: string; query: string }) {
  const matches = Array.from(text.matchAll(/[\p{L}\p{N}]+/gu))
  const match = matches.find(item => matchTerms(query, item[0]).length)
  if (!match) return text
  const word = match[0]
  const occurrences = matches.filter(item => item[0].toLowerCase() === word.toLowerCase()).length
  return <>{text.slice(0, match.index)}
    <Tooltip content={<><strong>{word}</strong> · {occurrences} {occurrences === 1 ? 'occurrence' : 'occurrences'} in this excerpt</>}>
      <mark className="query-match" tabIndex={0}>{word}</mark>
    </Tooltip>{text.slice(match.index + word.length)}</>
}

function Results({ options, staff, onChange, reset }: { options: SearchOptions; staff: boolean; onChange: (options: SearchOptions) => void; reset: () => void }) {
  const location = searchLink(options)
  const [loaded, setLoaded] = useState<{ key: string; data: ResultSet }>()
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ key: string; message: string }>()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [citing, setCiting] = useState<{ paper: Paper; open: boolean }>()
  const [saved, setSaved] = useState(() => readStore<string[]>('arxiv-saved', []))
  const heading = useRef<HTMLHeadingElement>(null)
  const restoreHeading = useRef(false)
  const stateKey = location + ':' + retry
  const data = loaded?.key === stateKey ? loaded.data : undefined
  const error = failure?.key === stateKey ? failure.message : ''
  useEffect(() => {
    const controller = new AbortController()
    const showResults = (result: ResultSet) => {
      if (!controller.signal.aborted) setLoaded({ key: stateKey, data: result })
    }
    runSearch(options, controller.signal, showResults).then(showResults).catch(err => {
      if (!controller.signal.aborted) setFailure({ key: stateKey, message: String(err.message ?? err) })
    })
    return () => controller.abort()
  }, [options, stateKey])
  useEffect(() => {
    if (data && restoreHeading.current) { heading.current?.focus(); restoreHeading.current = false }
  }, [data])

  const update = (next: Partial<SearchOptions>) => {
    onChange({ ...options, page: 1, ...next })
    window.scrollTo(0, 0)
  }
  const clear = (focusHeading = false) => { restoreHeading.current = focusHeading; update({ filters: {} }) }
  const pageCount = Math.ceil((data?.total ?? 0) / pageSize)
  const filterCount = filterKeys.filter(key => options.filters[key]).length
  const recognized = new Set(data?.results.flatMap(paper => matchTerms(options.query, paper.title + ' ' + (paper.snippet || paper.abstract || '')))).size

  function toggleSave(paper: Paper) {
    const id = String(paper.id)
    const next = saved.includes(id) ? saved.filter(item => item !== id) : [...saved, id]
    setSaved(next)
    writeStore('arxiv-saved', next)
  }
  return <div className="results">
    {staff && data && <div className="query-run row between">
      <div className="row"><strong>{options.mode === 'keyword' ? 'Keyword' : 'Meaning'} run</strong>
        <span>{Math.round(data.elapsed)} ms {data.demo ? 'demo' : 'request'}</span>
        <span>{recognized} of {new Set(words(options.query)).size} terms in visible results</span></div>
    </div>}
    <section aria-label="Search results">
      <header className="result-summary">
        <div className="result-summary-main">
          <h2 ref={heading} tabIndex={-1} aria-live="polite">{data ? <><strong>{data.total} {data.total === 1 ? 'result' : 'results'}</strong>
            {options.query && <> for “{options.query}”</>}</> : error ? 'Search results' : 'Searching papers…'}</h2>
          <div className="row result-settings"><label className="sort">Sort by <NativeSelect value={options.sort} onChange={e => update({ sort: e.target.value as Sort, demo: true })}>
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
        const isPage = href.startsWith('/page/')
        const categories = paper.categories?.split(/\s+/).filter(Boolean)
        const bookmarked = saved.includes(String(paper.id))
        return <article className="paper-result" key={paper.id} style={{ '--result-order': Math.min(index, 5) } as CSSProperties}>
          <div className="result-top">
            <div>
              <div className="metadata">{paper.date && <strong>{paper.date.slice(0, 4)}</strong>}
                {[paper.type, paper.venue].filter(Boolean).join(' · ')}
                {categories?.[0] && <Badge>{categories[0]}</Badge>}</div>
              <h2><Link href={href}>{paper.title}</Link></h2>
            </div>
            <Tooltip content={bookmarked ? 'Remove saved paper' : 'Save paper'}>
              <Button type="button" variant="ghost" size="icon" className="bookmark"
                aria-label={bookmarked ? 'Remove saved paper' : 'Save paper'} aria-pressed={bookmarked}
                onClick={() => toggleSave(paper)}><Icon name="bookmark" /></Button>
            </Tooltip>
          </div>
          {paper.authors && <p className="result-authors">{paper.authors}</p>}
          <p className="snippet">{staff ? <MatchExcerpt query={options.query} text={paper.snippet || paper.abstract || ''} /> : paper.snippet || paper.abstract}</p>
          <div className="result-actions row">
            <Link href={href}><Icon name="external" size={16} />{isPage ? 'Read page' : 'Paper'}</Link>
            {!isPage && <Button variant="ghost" onClick={() => setCiting({ paper, open: true })}><Icon name="cite" size={16} />Cite</Button>}
            {staff && <MatchDetails paper={paper} query={options.query} />}
          </div>
        </article>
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
    <footer className="results-footer"><Button variant="ghost" onClick={reset}><Icon name="back" size={16} />Back to search</Button></footer>
    <SearchFilters options={options} open={filtersOpen} close={() => setFiltersOpen(false)}
      apply={filters => { setFiltersOpen(false); update({ filters, demo: true }) }} />
    {citing && <Citation paper={citing.paper} open={citing.open} close={() => setCiting({ ...citing, open: false })} />}
  </div>
}
