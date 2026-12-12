import { useState, type FormEvent, type ReactNode } from 'react'
import { readStore, writeStore } from './storage'
import { Modal } from './ui'
import { paperLink, subjects, type Paper } from './data'
import { Link } from './Link'
import { Panel } from './staff-frame'
import './content.css'

const demoPages = [
  { title: 'Search help', text: 'Keyword mode looks for query terms. Meaning mode explores related terms in the demo index.', status: 'Published' },
  { title: 'About the index', text: 'arXiv Index is a file-based search engine for arXiv metadata.', status: 'Draft' },
]

const getPapers = () => readStore<Paper[]>('arxiv-demo-papers', [], true)
const formText = (form: FormData, key: string) => String(form.get(key) || '').trim()
const safeWebUrl = (input: string) => {
  try { const url = new URL(input); return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined }
  catch { return undefined }
}

function DirectoryItem({ name, type, status, children }: { name: string; type: string; status: string; children: ReactNode }) {
  return <div className="directory-row">
    <div className="directory-record">
      <strong>{name}</strong>
      <span className="directory-type">{type}</span>
      <span className="directory-status">{status}</span>
    </div>
    {children}
  </div>
}

export function Content() {
  const [pages, setPages] = useState(() => readStore('arxiv-demo-pages', demoPages, true))
  const [papers, setPapers] = useState(getPapers)
  const [editing, setEditing] = useState<number>()
  const [message, setMessage] = useState('')
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    const title = formText(form, 'title')
    const abstract = formText(form, 'abstract')
    const body = formText(form, 'body')
    const authors = formText(form, 'authors')
    if (![title, abstract, body, authors].every(Boolean)) { setMessage('Complete the required paper fields.'); return }
    const paper: Paper = {
      id: 'demo-local-' + crypto.randomUUID(),
      title, abstract, authors, categories: [formText(form, 'subject'), formText(form, 'additional')].filter(Boolean).join(' '),
      date: formText(form, 'date'), type: formText(form, 'type'), arxiv: formText(form, 'arxiv'),
      doi: formText(form, 'doi'), license: formText(form, 'license'), venue: 'arXiv',
      pdf: safeWebUrl(formText(form, 'pdf')), original: safeWebUrl(formText(form, 'original')),
      sections: body.split(/\n(?=#{1,3}\s)/).map((part, index) => {
        const heading = part.match(/^#{1,3}\s+([^\n]+)\n?/)
        return { title: heading?.[1] || (index === 0 ? 'Paper body' : 'Section ' + (index + 1)), body: heading ? part.slice(heading[0].length) : part }
      }),
    }
    const updated = [...papers, paper]
    setPapers(updated)
    writeStore('arxiv-demo-papers', updated, true)
    target.reset()
    setMessage('Added to this browser’s demo index.')
  }

  return <>
    <Panel title="Pages and papers">
      <div className="content-directory">
        <div className="directory-head" aria-hidden="true"><div className="directory-record"><span>Item</span><span>Type</span><span>Status</span></div><span>Action</span></div>
        {pages.map((page, index) => <DirectoryItem key={page.title} name={page.title} type="Page" status={page.status}>
          <button className="quiet" onClick={() => setEditing(index)}>{page.status === 'Draft' ? 'Edit draft' : 'Edit page'}</button>
        </DirectoryItem>)}
        <DirectoryItem name="Sample index document" type="Paper" status="Demo index">
          <Link className="button subtle" href="/staff/debug?doc=demo-2401.15444">Inspect document</Link>
        </DirectoryItem>
        {papers.map(paper => <DirectoryItem key={paper.id} name={paper.title} type="Paper" status="Demo index">
          <Link className="button subtle" href={paperLink(paper, true, '/staff/search?source=demo')}>Open paper</Link>
        </DirectoryItem>)}
      </div>
    </Panel>
    <Panel title="Add a paper" subtitle="Create a paper in this browser’s demo index.">
      <form className="content-form" onSubmit={add}>
        <label>Title<input name="title" placeholder="Enter the paper title" required /></label>
        <label>Authors<input name="authors" placeholder="Separate names with commas" required /></label>
        <fieldset><legend>Publication</legend>
          <div className="form-fields publication-fields">
            <label>Primary subject<select required name="subject" defaultValue=""><option disabled value="">Select an arXiv subject</option>
              {subjects.map(([name, code]) => <option key={code} value={code}>{name}</option>)}</select></label>
            <label>Publication type<select name="type"><option>Preprint</option><option>Journal article</option><option>Conference paper</option><option>Book chapter</option></select></label>
            <label>Submission date<input type="date" name="date" required /></label>
          </div>
          <div className="form-fields">
            <label>Additional subjects (optional)<input name="additional" placeholder="arXiv subject codes" /></label>
            <label>License<select name="license"><option value="">Select a license</option><option>CC BY 4.0</option><option>CC0 1.0</option><option>arXiv perpetual license</option></select></label>
            <label>arXiv ID (optional)<input name="arxiv" placeholder="Include the version if known" /></label>
            <label>DOI (optional)<input name="doi" placeholder="Enter the DOI" /></label>
            <label>PDF URL (optional)<input name="pdf" type="url" placeholder="Link to the paper PDF" /></label>
            <label>Original URL (optional)<input name="original" type="url" placeholder="Link to the publication" /></label>
          </div>
        </fieldset>
        <fieldset><legend>Paper text</legend>
          <label>Abstract<textarea name="abstract" rows={4} placeholder="Paste or enter the abstract" required /></label>
          <label>Paper body<textarea name="body" rows={5} placeholder="Add the full paper, including section headings and references" aria-describedby="paper-body-hint" required /></label>
          <p className="hint" id="paper-body-hint">Prefix section headings with a # to include them in the reader’s navigation.</p>
        </fieldset>
        <div className="row"><button>Add paper</button><span className="hint" role="status">{message}</span></div>
      </form>
    </Panel>
    {editing !== undefined && <Modal open title={pages[editing].title} onClose={() => setEditing(undefined)}>
      <form className="stack" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const next = pages.map((page, index) => index === editing ? { ...page, text: formText(form, 'text') } : page)
        setPages(next)
        writeStore('arxiv-demo-pages', next, true)
        setEditing(undefined)
        setMessage('Saved the local demo page.')
      }}>
        <label>Page content<textarea name="text" rows={5} defaultValue={pages[editing].text} required /></label>
        <div className="dialog-actions"><button type="button" className="quiet" onClick={() => setEditing(undefined)}>Cancel</button><button>Save page</button></div>
      </form>
    </Modal>}
  </>
}
