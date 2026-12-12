import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  citation, examples, filterKeys, filterLabels, getApi, matchTerms, pageSize, paperLink, runSearch,
  searchLink, searchOptions, sortOptions, subjects, words,
  type FilterKey, type Filters, type Mode, type Paper, type ResultSet, type SearchOptions, type Sort,
} from './data'
import { Link } from './Link'
import { navigate } from './navigation'
import { readStore, writeStore } from './storage'
import { Icon, Modal, Notice } from './ui'
import './search.css'

function SearchBar({ query = '', mode, onMode, onSubmit }: {
  query?: string; mode: Mode; onMode: (mode: Mode) => void; onSubmit: (query: string) => void
}) {
  const [value, setValue] = useState(query)
  const [suggestions, setSuggestions] = useState<string[]>([])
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
    onSubmit(value.trim())
  }
  return <form className="search-bar" role="search" onSubmit={submit}>
    <div className="modes" role="group" aria-label="Search mode">
      <button type="button" title="Keyword" aria-label="Keyword" aria-pressed={mode === 'keyword'} onClick={() => onMode('keyword')}><Icon name="search" size={21} /></button>
      <button type="button" title="Meaning" aria-label="Meaning" aria-pressed={mode === 'semantic'} onClick={() => onMode('semantic')}><Icon name="meaning" size={21} /></button>
    </div>
    <input aria-label="Search papers" placeholder="Search papers" value={value} list="search-suggestions"
      onChange={event => { setValue(event.target.value); setSuggestions([]) }} />
    <datalist id="search-suggestions">{suggestions.map(item => <option value={item} key={item} />)}</datalist>
    <button className="search-submit" aria-label="Submit search" type="submit"><Icon name="arrow" size={21} /></button>
  </form>
}

export function Home({ staff, signOut }: { staff: boolean; signOut: () => void }) {
  const [mode, setMode] = useState<Mode>('keyword')
  const submit = (query: string, filters: Filters = {}) => {
    if (query || filters.subject) navigate(searchLink(staff, { query, mode, filters, demo: Boolean(filters.subject) }))
  }
  return <main className="home">
    <div className="home-search">
      <h1>arXiv Index</h1>
      <SearchBar mode={mode} onMode={setMode} onSubmit={submit} />
      <div className="discovery">
        <section><h2>Example queries</h2><div className="examples">
          {examples.map(query => <button key={query} onClick={() => submit(query.toLowerCase())}>{query}</button>)}
        </div></section>
        <section><h2>arXiv subjects</h2><div className="subjects">
          {subjects.map(([name, code]) => <Link key={code} href={searchLink(staff, { mode, filters: { subject: code }, demo: true })}>
            <Icon name="subject" size={15} /><strong>{name}</strong><span>{code}</span>
          </Link>)}
        </div></section>
      </div>
    </div>
    <footer>{staff ? <><Link href="/staff/overview">Staff workspace</Link><button className="quiet" onClick={signOut}>Sign out</button></> :
      <Link href="/staff/sign-in">Staff sign in</Link>}</footer>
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
  return <div className="conditions">
    {active.map(key => <span key={key} className="row">{key === 'type' ? 'Type' : filterLabels[key]}: {filterValue(key, filters)}
      <button type="button" className="icon-button quiet" onClick={() => remove(key)} aria-label={'Remove ' + filterLabels[key]}><Icon name="close" size={14} /></button>
    </span>)}
    <button type="button" className="quiet clear" onClick={clear}>Clear all</button>
  </div>
}

function withoutFilter(filters: Filters, key: FilterKey) {
  const next = { ...filters }
  delete next[key]
  if (key === 'year') { delete next.endYear; delete next.yearMatch }
  return next
}

function FilterDialog({ filters, close, apply }: { filters: Filters; close: () => void; apply: (filters: Filters) => void }) {
  const [draft, setDraft] = useState(filters)
  const [field, setField] = useState<FilterKey>('year')
  const [invalid, setInvalid] = useState(false)
  const update = (key: keyof Filters, value: string) => {
    setInvalid(false)
    setDraft(previous => ({ ...previous, [key]: value }))
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (draft.year && draft.yearMatch === 'between' && draft.endYear && Number(draft.year) > Number(draft.endYear)) {
      setInvalid(true)
      setField('year')
      return
    }
    const next = { ...draft }
    if (!next.year) { delete next.endYear; delete next.yearMatch }
    apply(next)
  }
  return <Modal open title="Filters" drawer onClose={close}>
    <form onSubmit={submit} className="filter-form">
      <div>
        <Conditions filters={draft} remove={key => setDraft(previous => withoutFilter(previous, key))} clear={() => setDraft({})} />
        <section className="facet-editor">
          <h3>Add a condition</h3>
          <div className="facet-choices" role="group" aria-label="Filter conditions">
            {filterKeys.map(key => <button type="button" key={key} onClick={() => setField(key)} aria-pressed={field === key}>{filterLabels[key]}</button>)}
          </div>
          {field === 'year' ? <div className="year-fields">
            <label>Match<select value={draft.yearMatch || 'between'} onChange={e => update('yearMatch', e.target.value)}>
              <option value="between">Between</option><option value="after">On or after</option><option value="before">On or before</option>
            </select></label>
            <label>{draft.yearMatch === 'before' ? 'End year' : 'Start year'}<input type="number" min="1900" max="2100" value={draft.year ?? ''}
              onChange={e => { if (!draft.yearMatch) setDraft({ ...draft, year: e.target.value, yearMatch: 'between' }); else update('year', e.target.value) }} /></label>
            {(!draft.yearMatch || draft.yearMatch === 'between') && <label>End year<input type="number" min="1900" max="2100" value={draft.endYear ?? ''} onChange={e => update('endYear', e.target.value)} /></label>}
          </div> : <label>{filterLabels[field]}
            {field === 'type' || field === 'access' ? <select aria-label={filterLabels[field]} value={draft[field] ?? ''} onChange={e => update(field, e.target.value)}>
              <option value="">Any</option>{(field === 'type' ? ['Preprint', 'Journal article', 'Conference paper', 'Book chapter'] : ['Open access', 'Restricted']).map(item => <option key={item}>{item}</option>)}
            </select> : <input aria-label={filterLabels[field]} value={draft[field] ?? ''} onChange={e => update(field, e.target.value)} />}
          </label>}
          {invalid && <Notice error>The end year must be at or after the start year.</Notice>}
          <p className="hint">Filtering uses the demo index while the search API lacks facet support.</p>
        </section>
      </div>
      <div className="dialog-actions"><button type="button" className="quiet" onClick={close}>Cancel</button><button>Apply filters</button></div>
    </form>
  </Modal>
}

export function Citation({ paper, close }: { paper: Paper; close: () => void }) {
  const [status, setStatus] = useState('')
  const value = citation(paper)
  return <Modal open title="Cite paper" onClose={close}>
    <label>Citation<textarea readOnly value={value} rows={4} onFocus={event => event.target.select()} /></label>
    <div className="dialog-actions"><span aria-live="polite">{status}</span>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(value); setStatus('Citation copied.') }
        catch { setStatus('Select the citation and copy it manually.') }
      }}>Copy citation</button>
    </div>
  </Modal>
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
  const [tooltip, setTooltip] = useState<{ left: number; top: number }>()
  const id = useId()
  const matches = Array.from(text.matchAll(/[\p{L}\p{N}]+/gu))
  const match = matches.find(item => matchTerms(query, item[0]).length)
  if (!match) return text
  const word = match[0]
  const occurrences = matches.filter(item => item[0].toLowerCase() === word.toLowerCase()).length
  function open(target: HTMLElement) {
    const box = target.getBoundingClientRect()
    setTooltip({
      left: Math.max(12, Math.min(box.left, window.innerWidth - 242)),
      top: box.bottom + 64 < window.innerHeight ? box.bottom + 6 : Math.max(12, box.top - 64),
    })
  }
  return <>{text.slice(0, match.index)}<mark className="query-match" tabIndex={0} aria-describedby={tooltip ? id : undefined}
    onMouseEnter={event => open(event.currentTarget)} onMouseLeave={() => setTooltip(undefined)}
    onFocus={event => open(event.currentTarget)} onBlur={() => setTooltip(undefined)}
    onKeyDown={event => { if (event.key === 'Escape') setTooltip(undefined) }}>
    {word}
    {tooltip && <span id={id} role="tooltip" className="query-tooltip" style={tooltip}>
      <strong>{word}</strong> · {occurrences} {occurrences === 1 ? 'occurrence' : 'occurrences'} in this excerpt
    </span>}
  </mark>{text.slice(match.index + word.length)}</>
}

export function Results({ location, staff }: { location: string; staff: boolean }) {
  const options = useMemo(() => searchOptions(new URL(location, window.location.origin).searchParams), [location])
  const [loaded, setLoaded] = useState<{ key: string; data: ResultSet }>()
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ key: string; message: string }>()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [citing, setCiting] = useState<Paper>()
  const [saved, setSaved] = useState(() => readStore<string[]>('arxiv-saved', []))
  const heading = useRef<HTMLHeadingElement>(null)
  const restoreHeading = useRef(false)
  const stateKey = location + ':' + retry
  const data = loaded?.key === stateKey ? loaded.data : undefined
  const error = failure?.key === stateKey ? failure.message : ''
  useEffect(() => {
    const controller = new AbortController()
    runSearch(options, controller.signal).then(result => {
      if (!controller.signal.aborted) setLoaded({ key: stateKey, data: result })
    }).catch(err => {
      if (!controller.signal.aborted) setFailure({ key: stateKey, message: String(err.message ?? err) })
    })
    return () => controller.abort()
  }, [options, stateKey])
  useEffect(() => {
    if (data && restoreHeading.current) { heading.current?.focus(); restoreHeading.current = false }
  }, [data])

  const update = (next: Partial<SearchOptions>) => navigate(searchLink(staff, { ...options, page: 1, ...next }))
  const clear = (focusHeading = false) => { restoreHeading.current = focusHeading; update({ filters: {} }) }
  const pageCount = Math.ceil((data?.total ?? 0) / pageSize)
  const filterCount = filterKeys.filter(key => options.filters[key]).length
  const trace = '/staff/debug?' + new URLSearchParams({ q: options.query, mode: options.mode })
  const recognized = new Set(data?.results.flatMap(paper => matchTerms(options.query, paper.title + ' ' + (paper.snippet || paper.abstract || '')))).size

  function toggleSave(paper: Paper) {
    const id = String(paper.id)
    const next = saved.includes(id) ? saved.filter(item => item !== id) : [...saved, id]
    setSaved(next)
    writeStore('arxiv-saved', next)
  }
  return <main className="results">
    <SearchBar key={options.query} query={options.query} mode={options.mode} onMode={mode => update({ mode })} onSubmit={query => update({ query })} />
    {staff && data && <div className="query-run row between">
      <div className="row"><strong>{options.mode === 'keyword' ? 'Keyword' : 'Meaning'} run</strong>
        <span>{Math.round(data.elapsed)} ms {data.demo ? 'demo' : 'request'}</span>
        <span>{recognized} of {new Set(words(options.query)).size} terms in visible results</span></div>
      <Link href={trace}>Open {data.demo ? 'demo ' : ''}trace</Link>
    </div>}
    <section aria-label="Search results">
      <header className="result-summary">
        <div className="row between">
          <h1 ref={heading} tabIndex={-1} aria-live="polite">{data ? <><strong>{data.total} {data.total === 1 ? 'result' : 'results'}</strong>
            {options.query && <> for “{options.query}”</>}</> : error ? 'Search results' : 'Searching papers…'}</h1>
          <div className="row result-settings"><label className="sort">Sort by <select value={options.sort} onChange={e => update({ sort: e.target.value as Sort, demo: true })}>
            {Object.entries(sortOptions).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select></label>
          <button type="button" className="quiet icon-button" aria-label="Filters" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}><Icon name="filter" /></button></div>
        </div>
        <Conditions filters={options.filters} clear={() => clear()} remove={key => update({ filters: withoutFilter(options.filters, key) })} />
      </header>
      {error && <Notice error>{error} <button type="button" onClick={() => setRetry(retry + 1)}>Try again</button></Notice>}
      {data?.demo && <div className="source-note"><span>Demo index{data.fallback ? ' · Search API unavailable' : ''}</span>
        {data.fallback && <button type="button" className="quiet" onClick={() => setRetry(retry + 1)}>Retry API</button>}
        {options.mode === 'semantic' && <span>Meaning mode is simulated.</span>}</div>}
      {data?.sample && !data.demo && <div className="source-note">The API returned sample records. <Link href={searchLink(staff, { ...options, demo: true, page: 1 })}>Try demo index</Link></div>}
      {data?.total === 0 && <div className="empty">
        <h2>{filterCount ? 'No papers match these filters' : 'No papers match this query'}</h2>
        <p>{filterCount ? 'Clear the filters to search all papers for this query.' : 'Try a broader query or a different search mode.'}</p>
        {filterCount > 0 && <button onClick={() => clear(true)}>Clear filters</button>}
      </div>}
      {data?.results.map(paper => {
        const href = paperLink(paper, staff, location)
        const categories = paper.categories?.split(/\s+/).filter(Boolean)
        const bookmarked = saved.includes(String(paper.id))
        return <article className="paper-result" key={paper.id}>
          <div className="result-top">
            <div>
              <div className="metadata">{paper.date && <strong>{paper.date.slice(0, 4)}</strong>}
                {[paper.type, paper.venue, categories?.[0]].filter(Boolean).join(' · ')}</div>
              <h2><Link href={href}>{paper.title}</Link></h2>
            </div>
            <button type="button" className="quiet icon-button bookmark" aria-label={bookmarked ? 'Remove saved paper' : 'Save paper'} aria-pressed={bookmarked} onClick={() => toggleSave(paper)}><Icon name="bookmark" /></button>
          </div>
          {paper.authors && <p className="result-authors">{paper.authors}</p>}
          <p className="snippet">{staff ? <MatchExcerpt query={options.query} text={paper.snippet || paper.abstract || ''} /> : paper.snippet || paper.abstract}</p>
          <div className="result-actions row">
            <Link href={href}><Icon name="external" size={16} />Paper</Link>
            <button className="quiet" onClick={() => setCiting(paper)}><Icon name="cite" size={16} />Cite</button>
            {staff && <><Link href={trace + '&doc=' + encodeURIComponent(paper.id)}>Inspect record</Link><MatchDetails paper={paper} query={options.query} /></>}
          </div>
        </article>
      })}
      {data && data.total > 0 && !data.results.length && <div className="empty"><h2>No papers on this page</h2>
        <Link className="button" href={searchLink(staff, { ...options, page: 1 })}>Go to first page</Link>
      </div>}
      {pageCount > 1 && <nav className="pagination" aria-label="Pagination">
        <button type="button" className="quiet icon-button" aria-label="Previous page" disabled={options.page <= 1} onClick={() => update({ page: options.page - 1 })}>‹</button>
        {Array.from({ length: Math.min(pageCount, 5) }, (_, index) => Math.max(1, Math.min(options.page - 2, pageCount - 4)) + index).map(page =>
          <Link key={page} className="button icon-button" aria-label={'Page ' + page} aria-current={page === options.page ? 'page' : undefined}
            href={searchLink(staff, { ...options, page })}>{page}</Link>)}
        <button type="button" className="quiet icon-button" aria-label="Next page" disabled={options.page >= pageCount} onClick={() => update({ page: options.page + 1 })}>›</button>
      </nav>}
    </section>
    <footer className="results-footer"><Link href={staff ? '/staff' : '/'}>Back to search</Link>{staff && <Link href="/staff/overview">Staff workspace</Link>}</footer>
    {filtersOpen && <FilterDialog filters={options.filters} close={() => setFiltersOpen(false)} apply={filters => { setFiltersOpen(false); update({ filters, demo: true }) }} />}
    {citing && <Citation paper={citing} close={() => setCiting(undefined)} />}
  </main>
}
