import { useState, type FormEvent } from 'react'
import { ArrowUpRight, Check, Eye } from 'lucide-react'
import { Button, Input, NativeSelect, Textarea } from '../../components/controls'
import { Link } from '../../components/Link'

import { writeApi } from '../../lib/api'
import { type Page } from './pages'
import { Notice } from '../../components/ui'

export function PageEditor({ page }: { page: Page }) {

  const [saved, setSaved] = useState(page)
  const [title, setTitle] = useState(page?.title ?? '')
  const [text, setText] = useState(page?.abstract ?? '')
  const [status, setStatus] = useState(page?.status ?? 'Published')
  const [error, setError] = useState('')
  const dirty = title !== (saved?.title ?? '') || text !== (saved?.abstract ?? '') || status !== (saved?.status ?? 'Published')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      const next = await writeApi<Page>('/staff/pages/' + saved.id,
        'PATCH', { title, abstract: text, status, version: saved?.version })

      setSaved(next)
      setTitle(next.title)
      setText(next.abstract)
      setError('')
    } catch (err) { setError((err as Error).message) }
  }
  return <form className="page-layout" onSubmit={submit}>
    <div className="stack panel page-fields">
      <h1>Edit metadata</h1>
      <label>Title<Input name="title" placeholder="Paper title" value={title} onChange={event => setTitle(event.target.value)} required /></label>
      <label>Abstract<Textarea name="text" rows={14} placeholder="Abstract" value={text} onChange={event => setText(event.target.value)} required /></label>
    </div>
    <aside className="panel stack page-fields">
      <h2>Index details</h2>
      <span className="row hint" role="status">{dirty ? 'Unsaved changes' : saved ? <><Check size={16} />All changes saved</> : 'Not saved yet'}</span>
      <label>Status<NativeSelect name="status" value={status} onChange={event => setStatus(event.target.value as Page['status'])}>
        <option>Published</option><option>Draft</option>
      </NativeSelect></label>
      {error && <Notice error>{error}</Notice>}
      <Button disabled={!dirty}>Save changes</Button>
      <dl className="page-stats">
        <div><dt><Eye size={15} /> Views</dt><dd>{saved?.views ?? 0}</dd></div>
        <div><dt>Words</dt><dd>{text.match(/\S+/g)?.length ?? 0}</dd></div>
        <div><dt>Last edited</dt><dd>{saved?.updatedAt ? new Date(saved.updatedAt).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'}) : '—'}</dd></div>
      </dl>
      {saved?.status === 'Published' && <Button asChild variant="outline"><Link href={'/paper/' + saved.id}>Preview abstract <ArrowUpRight size={16} /></Link></Button>}
    </aside>
  </form>
}
