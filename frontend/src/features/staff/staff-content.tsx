import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, Clock3, Eye, FilePenLine, History, KeyRound, LibraryBig, LogOut, Pencil, Plus, Search, Star, Trash2, TrendingUp, Upload } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Input } from '../../components/controls'
import { Link } from '../../components/Link'
import { getApi, writeApi } from '../../lib/api'
import { type Page, type Library } from './pages'
import { Modal, Notice } from '../../components/ui'
import { useLocation } from '../../lib/navigation'
import { PageEditor } from './page-editor'
import { ImportPages } from './page-import'
import { SearchBar } from '../search/search-bar'
import { pageSize, runSearch, type Mode, type Paper, type ResultSet } from '../../lib/data'
import { PaperResult, PublicationInfo, QueryRun } from '../search/search'
import './staff.css'

const sections = [
  ['all', 'All papers', LibraryBig, 'Add an arXiv link to start your index.'],
  ['drafts', 'Drafts', FilePenLine, 'Choose Draft when adding a paper to review it before publishing.'],
  ['edited', 'Recently edited', History, 'New imports and metadata changes will appear here.'],
  ['popular', 'Most viewed', TrendingUp, 'Public abstract views will appear here. Staff previews are excluded.'],
  ['recent', 'Recently opened', Clock3, 'Select a paper in the index to find it here later.'],
  ['pinned', 'Starred', Star, 'Star a paper in the preview to keep it here.'],
] as const

function activity(id: string, action: string) {
  return writeApi<{pinned: string[]}>('/staff/pages/' + id + '/activity', 'POST', {action})
}

function StaffPublication({ item, edited }: { item: Page; edited: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [info, setInfo] = useState<Pick<Paper, 'venue' | 'type'>>()

  useEffect(() => {
    if (item.status !== 'Published') return
    const controller = new AbortController()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      getApi<Paper>('/paper/' + item.id, controller.signal)
        .then(({ type, venue }) => setInfo({ type, venue }))
        .catch(() => { /* Keep the source from the staff list if unavailable. */ })
    }, { rootMargin: '300px' })
    observer.observe(anchor.current!)
    return () => { observer.disconnect(); controller.abort() }
  }, [item.id, item.status])

  return <>
    <span ref={anchor} className="staff-publication">
      <PublicationInfo date={item.date} type={info?.type} venue={info?.venue || (item.arxiv ? 'arXiv' : '')} />
    </span>
    {edited && item.updatedAt && <span>Edited {item.updatedAt.slice(0, 10)}</span>}
  </>
}

function PasswordForm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (data.get('new_password1') !== data.get('new_password2')) {
      setError('The new passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await writeApi('/auth/change-password', 'POST', Object.fromEntries(data))
      setSaved(true)
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  if (saved) return <Notice>Password changed. You’re still signed in.</Notice>
  return <form className="stack" onSubmit={submit}>
    <label>Current password<Input type="password" name="old_password" autoComplete="current-password" required /></label>
    <label>New password<Input type="password" name="new_password1" autoComplete="new-password" required /></label>
    <label>Confirm new password<Input type="password" name="new_password2" autoComplete="new-password" required /></label>
    {error && <Notice error>{error}</Notice>}
    <Button disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
  </form>
}

function Editor({id}: {id: string}) {
  const [page, setPage] = useState<Page>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getApi<Page>('/staff/pages/' + id, controller.signal).then(item => {
      setPage(item)
      return activity(id, 'open')
    }).catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [id])
  return error ? <Notice error>{error}</Notice> : page ? <PageEditor page={page} /> : <p role="status">Loading metadata…</p>
}

export function Content({ signOut, id, importing }: { signOut: () => void; id?: string; importing: boolean }) {
  const location = useLocation()
  const params = new URL(location, window.location.origin).searchParams
  const [view, heading, , empty] = sections.find(([key]) => key === params.get('view')) ?? sections[0]
  const [value, setValue] = useState('')
  const [mode, setMode] = useState<Mode>('keyword')
  const [filter, setFilter] = useState('')
  const [ranked, setRanked] = useState<ResultSet>()
  const [details, setDetails] = useState<Map<string, Page> | undefined>()
  const [number, setNumber] = useState(1)
  const [library, setLibrary] = useState<Library>()
  const [selected, setSelected] = useState('')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [removing, setRemoving] = useState<Page>()
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(true)
  const editing = id || importing
  const pages = (filter ? ranked?.results : library?.results) ?? []
  const size = filter ? pageSize : 20
  const total = (filter ? ranked?.total : library?.total) ?? 0
  useLayoutEffect(() => {
    const tab = document.querySelector<HTMLElement>('.staff-nav [aria-current]')
    if (tab?.parentElement) tab.parentElement.scrollLeft = Math.max(0, tab.offsetLeft - 12)
  }, [view])
  const last = Math.max(1, Math.ceil(total / size))

  useEffect(() => {
    if (editing) return
    const controller = new AbortController()
    const signal = controller.signal
    async function load() {
      try {
        let count: number
        if (filter) {
          const hits = await runSearch({ query: filter, mode, page: number, sort: 'relevance', filters: {}, demo: false }, signal)
          if (signal.aborted) return
          setDetails(undefined)
          setRanked(hits)
          count = hits.total
        } else {
          const params = new URLSearchParams({ page: String(number), view })
          const directory = await getApi<Library>('/staff/pages?' + params, signal)
          if (signal.aborted) return
          setLibrary(directory)
          count = directory.total
        }
        setNumber(Math.min(number, Math.max(1, Math.ceil(count / size))))
        setError('')
      } catch (err) {
        if (!signal.aborted) setError((err as Error).message)
      } finally {
        if (!signal.aborted) setPending(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [editing, view, filter, mode, number, revision, size])

  // Staff-only fields are independent of search ranking and display.
  useEffect(() => {
    if (!ranked) return
    const controller = new AbortController()
    const requests = ranked.results.map(paper => getApi<Page>('/staff/pages/' + paper.id, controller.signal))
    Promise.allSettled(requests).then(rows => {
      if (controller.signal.aborted) return
      const records = new Map<string, Page>()
      for (const row of rows) {
        if (row.status === 'fulfilled') records.set(row.value.id, row.value)
      }
      setDetails(records)
    })
    return () => controller.abort()
  }, [ranked])

  function submit(query: string) {
    setValue(query)
    setFilter(query)
    setError('')
    changePage(1)
    refresh(n => n + 1)
  }

  async function update(action: string, key?: string) {
    setBusy(true)
    try {
      if (action === 'delete' && removing) {
        await writeApi('/staff/pages/' + removing.id, 'DELETE', {version: removing.version})
        setRemoving(undefined)
        setSelected('')
        refresh(previous => previous + 1)
      } else if (key) {
        const data = await activity(key, action)
        setLibrary(current => current && {...current, pinned: data.pinned})
        if (!filter && view === 'pinned') { setSelected(''); refresh(n => n + 1) }
      }
      setError('')
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  function changePage(n: number) {
    setSelected('')
    setRanked(undefined)
    setPending(true)
    setNumber(n)
    if (n !== 1 || number !== 1) window.scrollTo(0, 0)
  }

  return <div className="workspace">
    <header className="staff-top">
      <Link href="/" className="staff-brand">Folio</Link>
      <span className="staff-label">Staff</span>
      <Button variant="ghost" className="staff-account" title="Change password" aria-label="Change password" aria-haspopup="dialog" onClick={() => setPasswordOpen(true)}>
        <KeyRound size={16}/>{library && <span className="staff-name">{library.username}</span>}
      </Button>
      <Button asChild variant="ghost"><Link href="/"><Search size={16}/>Search</Link></Button>
      <Button variant="ghost" onClick={signOut}><LogOut size={16}/>Sign out</Button>
    </header>
    {editing ? <main className="workspace-main">
      <Link href={'/staff?view=' + view} className="page-back"><ArrowLeft size={16}/>{heading}</Link>
      {id && id !== 'new' ? <Editor id={id}/> : <ImportPages bulk={importing}/>}
    </main> : <main className="desk">
      <div className="desk-tools">
        <div className="search-field">
          <SearchBar staff value={value} query={filter} mode={mode} onSubmit={submit}
            onValue={text => { if (!text && filter) submit(''); else setValue(text) }}
            onMode={next => { if (next !== mode) { setMode(next); if (filter) submit(value.trim()) } }} />
        </div>
        <Button asChild variant="outline"><Link href="/staff/import"><Upload size={16}/>Bulk import</Link></Button>
        <Button asChild><Link href="/staff/pages/new"><Plus size={17}/>Add paper</Link></Button>
      </div>
      <nav className="staff-nav" aria-label="Workspace">
        {sections.map(([key, name, Glyph], index) =>
          <Link key={key} href={'/staff?view=' + key} onClick={() => { if (filter) submit('') }} aria-current={!filter && view === key ? 'page' : undefined}>
            <Glyph size={16}/>{name}
            {index === 1 && !!library?.drafts && <small>{library.drafts}</small>}
          </Link>)}
      </nav>
      {error && !removing && <Notice error>{error} <Button onClick={() => refresh(n => n+1)}>Retry</Button></Notice>}
      <section aria-label="Index results" aria-busy={pending}>
        <header className="index-summary">
          <h1>{filter ? 'Search results' : heading}</h1>
          {filter && ranked && <QueryRun query={filter} mode={mode} {...ranked} />}
          <span>{pending ? 'Loading…' : total ? ((number-1)*size+1).toLocaleString() + '–' + ((number-1)*size+pages.length).toLocaleString() + ' of ' + total.toLocaleString() : '0 papers'}</span>
          <Button variant="ghost" size="icon" aria-label="Previous page" disabled={pending || number === 1} onClick={() => changePage(number-1)}><ChevronLeft size={18}/></Button>
          <Button variant="ghost" size="icon" aria-label="Next page" disabled={pending || number >= last} onClick={() => changePage(number+1)}><ChevronRight size={18}/></Button>
        </header>
        {!pending && !pages.length && !error && <p className="staff-empty">{filter ? 'No matching papers.' : empty}</p>}
        {pages.map((paper, index) => {
          const key = String(paper.id)
          const item = filter ? details?.get(key) : library?.results[index]
          const expanded = selected === key
          const starred = library?.pinned.includes(key)
          const editor = '/staff/pages/' + key + '?view=' + view
          return <PaperResult key={key} paper={paper} index={index} query={filter} href={editor}
            open={expanded} toggleAbstract={() => {
              setSelected(expanded ? '' : key)
              if (!expanded) activity(key, 'open').catch(err => setError(err.message))
            }}
            metadata={!filter && item ? <StaffPublication item={item} edited={view === 'edited'} /> : undefined}
            status={<div className="staff-result-status">
              {item ? <>
                <span><Eye size={15} aria-hidden="true" />{item.views.toLocaleString()} {item.views === 1 ? 'view' : 'views'}</span>
                <span className="page-status" data-published={item.status === 'Published'}>
                  {item.status === 'Published' ? <CircleCheck size={15} aria-hidden="true" /> : <FilePenLine size={15} aria-hidden="true" />}
                  {item.status}
                </span>
              </> : details ? 'Staff details unavailable' : 'Loading details…'}
            </div>}
            actions={<div className="staff-actions">
              <Button className="staff-star" variant="ghost" size="icon" disabled={busy}
                aria-label={starred ? 'Unstar' : 'Star'} aria-pressed={!!starred}
                onClick={() => update(starred ? 'unpin' : 'pin', key)}>
                <Star size={17} fill={starred ? 'currentColor' : 'none'}/>
              </Button>
              <Button asChild variant="ghost" size="icon"><Link aria-label="Edit metadata" href={editor}><Pencil size={16}/></Link></Button>
              <Button variant="ghost" size="icon" disabled={!item} aria-label="Remove from index" onClick={() => setRemoving(item)}><Trash2 size={16}/></Button>
            </div>}
          />
        })}
        {last > 1 && <footer className="row between">
          <Button variant="outline" disabled={pending || number === 1} onClick={() => changePage(number-1)}>Previous</Button>
          <span className="hint">Page {number} of {last.toLocaleString()}</span>
          <Button variant="outline" disabled={pending || number >= last} onClick={() => changePage(number+1)}>Next</Button>
        </footer>}
      </section>
    </main>}
    <Modal open={passwordOpen} title="Change password" onClose={() => setPasswordOpen(false)}>
      <PasswordForm />
    </Modal>
    <Modal open={!!removing} title="Remove from index?" onClose={() => setRemoving(undefined)}>
      <p>“{removing?.title}” will disappear from search and the staff index. The original on arXiv stays available.</p>
      {error && <Notice error>{error}</Notice>}
      <div className="dialog-actions"><Button variant="ghost" onClick={() => setRemoving(undefined)}>Cancel</Button>
        <Button variant="destructive" disabled={busy} onClick={() => update('delete')}>Remove</Button></div>
    </Modal>
  </div>
}
