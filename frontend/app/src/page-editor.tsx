import { useState, type FormEvent } from 'react'
import { ArrowUpRight, Check, Eye } from 'lucide-react'
import { Button, Input, NativeSelect, Textarea } from './components/controls'
import { Link } from './Link'
import { navigate } from './navigation'
import { makePage, pageViews, savePages, type Page } from './pages'
import { Notice } from './ui'

export function PageEditor({ page, pages }: { page?: Page; pages: Page[] }) {
  const [saved, setSaved] = useState(page)
  const [title, setTitle] = useState(page?.title ?? '')
  const [text, setText] = useState(page?.text ?? '')
  const [status, setStatus] = useState(page?.status ?? 'Published')
  const [error, setError] = useState('')
  const dirty = title !== (saved?.title ?? '') || text !== (saved?.text ?? '') || status !== (saved?.status ?? 'Published')
  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      const next = makePage({ title, text, status })
      if (saved) next.id = saved.id
      savePages(saved ? pages.map(item => item.id === saved.id ? next : item) : [...pages, next])
      if (!saved) { navigate('/staff/pages/' + next.id, true); return }
      setSaved(next)
      setTitle(next.title)
      setText(next.text)
      setError('')
    } catch (err) { setError((err as Error).message) }
  }
  return <form className="page-layout" onSubmit={submit}>
    <div className="stack panel page-fields">
      <h1>{saved ? 'Edit page' : 'New page'}</h1>
      <label>Title<Input name="title" placeholder="Page title" value={title} onChange={event => setTitle(event.target.value)} required /></label>
      <label>Page content<Textarea name="text" rows={14} placeholder="Write your page here" value={text} onChange={event => setText(event.target.value)} required /></label>
    </div>
    <aside className="panel stack page-fields">
      <h2>Page details</h2>
      <span className="row hint" role="status">{dirty ? 'Unsaved changes' : saved ? <><Check size={16} />All changes saved</> : 'Not saved yet'}</span>
      <label>Status<NativeSelect name="status" value={status} onChange={event => setStatus(event.target.value as Page['status'])}>
        <option>Published</option><option>Draft</option>
      </NativeSelect></label>
      {error && <Notice error>{error}</Notice>}
      <Button disabled={!dirty}>Save page</Button>
      <dl className="page-stats">
        <div><dt><Eye size={15} /> Views this tab</dt><dd>{saved ? pageViews(saved.id) : 0}</dd></div>
        <div><dt>Words</dt><dd>{text.match(/\S+/g)?.length ?? 0}</dd></div>
        <div><dt>Last edited</dt><dd>{saved?.updatedAt ? new Date(saved.updatedAt).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'}) : '—'}</dd></div>
      </dl>
      {saved?.status === 'Published' && <Button asChild variant="outline"><Link href={'/page/' + saved.id}>View published page <ArrowUpRight size={16} /></Link></Button>}
    </aside>
  </form>
}
