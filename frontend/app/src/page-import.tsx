import { useState } from 'react'
import { Button, Input } from './components/controls'
import { importPages, savePages, type Page } from './pages'
import { navigate } from './navigation'
import { Notice } from './ui'
import example from './pages-example.json'
import template from './pages-example.json?url'

export function ImportPages({ pages }: { pages: Page[] }) {
  const [preview, setPreview] = useState<Page[]>([])
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  async function choose(files: File[]) {
    setError('')
    setPreview([])
    setReading(true)
    try { setPreview(await importPages(files, pages)) }
    catch (err) { setError((err as Error).message) }
    finally { setReading(false) }
  }
  const count = preview.length + (preview.length === 1 ? ' page' : ' pages')
  function save() {
    try {
      savePages([...pages, ...preview])
      navigate('/staff', true)
    } catch (err) { setError((err as Error).message) }
  }
  return <>
    <div className="page-heading"><h1>Bulk import</h1><p>Review the batch before adding it to this tab’s demo index.</p></div>
    <div className="page-layout import-layout">
    <div className="panel stack page-fields">
    <h2>Choose files</h2>
    <p className="hint">Choose several text or Markdown files, or a JSON array. Filenames become page titles. Pages are published to the demo index unless marked as drafts.</p>
    <label>Files<Input type="file" accept=".json,.md,.txt" multiple disabled={reading}
      onChange={event => choose(Array.from(event.target.files ?? []))} /></label>
    {reading && <p role="status">Reading files…</p>}
    {error && <Notice error>{error}</Notice>}
    {!!preview.length && <>
      <ul className="page-preview">{preview.map(page => <li key={page.id}>{page.title}<span>{page.status}</span></li>)}</ul>
      <Button onClick={save}>Import {count}</Button>
    </>}
    </div>
    <aside className="panel stack page-fields">
      <h2>JSON format</h2>
      <p className="hint">Use an array of pages. Each needs a unique title and nonempty text. Status is optional and accepts Published or Draft.</p>
      <pre>{JSON.stringify(example, null, 2)}</pre>
      <a className="template-link" href={template} download="pages-example.json">Download JSON example</a>
      <h2>Text and Markdown</h2>
      <p className="hint">One page per UTF-8 file. For example, <strong>Search tips.md</strong> becomes <strong>Search tips</strong>. The contents are stored as plain text.</p>
    </aside>
    </div>
  </>
}
