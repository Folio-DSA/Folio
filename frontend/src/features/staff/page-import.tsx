import { useState, type FormEvent } from 'react'
import { Button, Input, NativeSelect, Textarea } from '../../components/controls'
import { writeApi } from '../../lib/api'
import { navigate } from '../../lib/navigation'
import { Notice } from '../../components/ui'

export function ImportPages({ bulk }: { bulk: boolean }) {
  const [links, setLinks] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [token] = useState(() => crypto.randomUUID())
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const status = new FormData(event.currentTarget).get('status')
    const urls = links.split(/\s+/).filter(Boolean)
    setBusy(true)
    try {
      if (!bulk && status === 'Published') {
        const paper = await writeApi<{ id: number }>('/add', 'POST', { url: links.trim() })
        navigate('/staff/pages/' + paper.id, true)
        return
      }
      const result = await writeApi<{ ids: string[] }>('/staff/pages/import', 'POST', {urls, status}, token)
      navigate(result.ids.length === 1 ? '/staff/pages/' + result.ids[0] : '/staff?view=edited', true)
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }
  return <form className="entry-form stack" onSubmit={save}>
    <h1>{bulk ? 'Import arXiv links' : 'Add a paper'}</h1>
    <p>Folio indexes the title, authors, subjects and abstract. The original paper stays on arXiv.</p>
    <label>{bulk ? 'Paste up to 25 links, one per line' : 'arXiv link'}
      {bulk ? <Textarea rows={8} required value={links} onChange={e => setLinks(e.target.value)} placeholder="https://arxiv.org/abs/1706.03762" />
        : <Input type="url" required value={links} onChange={e => setLinks(e.target.value)} placeholder="https://arxiv.org/abs/1706.03762" />}
    </label>
    {bulk && <label>Or choose a text file of links<Input type="file" accept=".txt" onChange={async e => {
      const file = e.target.files?.[0]
      if (file) setLinks(await file.text())
    }} /></label>}
    <label>Visibility<NativeSelect name="status"><option>Published</option><option>Draft</option></NativeSelect></label>
    {error && <Notice error>{error}</Notice>}
    <Button disabled={busy}>{busy ? 'Fetching metadata…' : bulk ? 'Import links' : 'Add to index'}</Button>
  </form>
}
