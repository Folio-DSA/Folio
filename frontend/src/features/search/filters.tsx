import { useEffect, useId, useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, CalendarDays, Check, FileText, FolderSearch, RotateCcw, UserRound } from 'lucide-react'
import { Button, Input } from '../../components/controls'
import { getApi, searchLink, demoCorpus, filterKeys, matchingPapers, subjects, type Filters, type SearchOptions } from '../../lib/data'
import { Modal, Notice } from '../../components/ui'
import './filters.css'

const paperTypes = ['Preprint', 'Journal article', 'Conference paper', 'Book chapter']
const accessOptions = ['', 'Open access', 'Restricted']

function FilterEditor({ options, apply }: { options: SearchOptions; apply: (filters: Filters) => void }) {
  const id = useId()
  const { filters } = options
  const [draft, setDraft] = useState<Filters>(() => ({
    ...filters,
    year: filters.yearMatch === 'before' ? '' : filters.year,
    endYear: filters.yearMatch === 'before' ? filters.year : filters.endYear,
  }))
  const [papers] = useState(demoCorpus)
  const update = (field: keyof Filters, value: string) => setDraft(previous => ({ ...previous, [field]: value }))
  const next: Filters = {}
  for (const key of filterKeys) {
    const value = draft[key]?.trim()
    if (value) next[key] = value
  }
  if (draft.year && draft.endYear) {
    next.yearMatch = 'between'
    next.endYear = draft.endYear
  } else if (draft.year) {
    next.yearMatch = 'after'
  } else if (draft.endYear) {
    next.year = draft.endYear
    next.yearMatch = 'before'
  }
  const inverted = Boolean(next.endYear && Number(next.endYear) < Number(next.year))
  const [count, setCount] = useState<number | string>('…')
  const [categories, setCategories] = useState<{ label: string; code: string }[]>(() =>
    subjects.map(([label, code]) => ({label, code})))
  useEffect(() => {
    const controller = new AbortController()
    if (!options.demo) getApi<typeof categories>('/subjects', controller.signal).then(setCategories).catch(() => {})
    return () => controller.abort()
  }, [options.demo])
  const path = searchLink({ ...options, filters: next, page: 1 }).replace('/search', '/search/count')
  useEffect(() => {
    if (options.demo || inverted) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      getApi<{total: number}>(path, controller.signal).then(data => setCount(data.total))
        .catch(() => { if (!controller.signal.aborted) setCount('Unavailable') })
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [path, options.demo, inverted])
  const total = options.demo ? matchingPapers({ ...options, filters: next }, papers).length : count
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!inverted) apply(next)
  }

  return <form className="filter-editor" onSubmit={submit}>
    <div className="filter-fields">
      <div className="filter-column">
        <label>
          <span><FolderSearch />Subject</span>
          <Input list={id + '-subjects'} placeholder="Any arXiv category" value={draft.subject ?? ''}
            onChange={event => update('subject', event.target.value)} />
        </label>
        <datalist id={id + '-subjects'}>
          {categories.flatMap(({label: name, code}) => [
            <option key={code + '-label'} value={name}>{code}</option>,
            ...(name.toLowerCase() === code.toLowerCase()
              ? []
              : [<option key={code + '-code'} value={code}>{name}</option>]),
          ])}
        </datalist>
        <label>
          <span><UserRound />Author</span>
          <Input placeholder="Name or surname" value={draft.author ?? ''} onChange={event => update('author', event.target.value)} />
        </label>
        <label>
          <span><BookOpen />Venue</span>
          <Input placeholder="Journal or conference" value={draft.venue ?? ''} onChange={event => update('venue', event.target.value)} />
        </label>
      </div>
      <div className="filter-column">
        <fieldset>
          <legend><CalendarDays />Publication year</legend>
          <div className="date-range">
            <Input type="number" min="1900" max="2100" inputMode="numeric" aria-label="Start year" placeholder="From"
              value={draft.year ?? ''} onChange={event => update('year', event.target.value)} />
            <span aria-hidden="true">–</span>
            <Input type="number" min="1900" max="2100" inputMode="numeric" aria-label="End year" placeholder="To"
              value={draft.endYear ?? ''} onChange={event => update('endYear', event.target.value)} />
          </div>
          {inverted && <Notice error>End year must be at or after start year.</Notice>}
        </fieldset>
        <fieldset>
          <legend><FileText />Document type</legend>
          <div className="type-list">
            {paperTypes.map(type => <Button key={type} type="button" variant="ghost" aria-pressed={draft.type === type}
              onClick={() => update('type', draft.type === type ? '' : type)}>
              {type}<span aria-hidden="true">{draft.type === type && <Check size={13} />}</span>
            </Button>)}
          </div>
        </fieldset>
      </div>
      <fieldset className="access-options">
        <legend>Access</legend>
        <div>
          {accessOptions.map(access => <label key={access}>
            <input type="radio" name="access" checked={(draft.access ?? '') === access}
              onChange={() => update('access', access)} />
            <span>{access || 'Any'}</span>
          </label>)}
        </div>
      </fieldset>
    </div>
    <footer className="filter-footer">
      <Button variant="ghost" type="button" onClick={() => setDraft({})} disabled={!Object.keys(next).length}>
        <RotateCcw size={15} />Reset
      </Button>
      <div role="status" aria-live="polite">{!inverted && <span key={total}>{total} {total === 1 ? 'match' : 'matches'}{options.demo ? ' in demo index' : ''}</span>}</div>
      <Button type="submit" disabled={inverted}>Apply filters <ArrowRight size={17} /></Button>
    </footer>
  </form>
}

export function SearchFilters({ options, open, close, apply }: {
  options: SearchOptions
  open: boolean
  close: () => void
  apply: (filters: Filters) => void
}) {
  return <Modal title="Refine results" open={open} onClose={close} className="search-filters">
    <FilterEditor options={options} apply={apply} />
  </Modal>
}
