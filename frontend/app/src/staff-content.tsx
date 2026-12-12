import { ArrowLeft, Eye, FileText, LogOut, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { Button, Input } from './components/controls'
import { Link } from './Link'
import { pageViews, savePages, readPages, type Page } from './pages'
import { Modal, Notice } from './ui'
import './staff.css'
import { PageEditor } from './page-editor'
import { ImportPages } from './page-import'

function Views({ id }: { id: string }) {
  const count = pageViews(id)
  return <span className="page-views"><Eye size={15} />{count} {count === 1 ? 'view' : 'views'}</span>
}

export function Content({ signOut, id, importing }: { signOut: () => void; id?: string; importing: boolean }) {
  const [pages, setPages] = useState(readPages)
  const [removing, setRemoving] = useState<Page>()
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const visible = pages.filter(page => page.title.toLowerCase().includes(filter.trim().toLowerCase()))
  const editing = pages.find(page => page.id === id)
  function remove() {
    const next = pages.filter(page => page.id !== removing?.id)
    try {
      savePages(next)
      setPages(next)
      setRemoving(undefined)
    } catch (err) { setError((err as Error).message) }
  }
  return <div className="workspace">
    <header className="staff-nav"><div className="staff-bar">
      <Link className="staff-brand" href="/">Folio</Link>
      <Button variant="ghost" asChild><Link href="/"><Search size={16} />Search</Link></Button>
      <Button variant="ghost" onClick={signOut}><LogOut size={16} />Sign out</Button>
    </div></header>
    <main className="workspace-main">
      {(id || importing) && <Link href="/staff" className="page-back"><ArrowLeft size={16} />All pages</Link>}
      {importing ? <ImportPages pages={pages} /> : id ?
        editing || id === 'new' ? <PageEditor page={editing} pages={pages} /> : <h1>Page not found</h1>
        : <>
          <div className="row between page-heading">
            <div><h1>Pages</h1><p>Changes apply to the demo index in this tab.</p></div>
            <div className="row">
              <Button asChild variant="outline"><Link href="/staff/import"><Upload size={16} />Bulk import</Link></Button>
              <Button asChild><Link href="/staff/pages/new"><Plus size={16} />Add page</Link></Button>
            </div>
          </div>
          <section className="page-directory" aria-label="Page directory">
            <div className="page-tools row between">
              <Input aria-label="Search pages" type="search" placeholder="Search pages" value={filter} onChange={event => setFilter(event.target.value)} />
              <span className="hint">{visible.length} {visible.length === 1 ? 'page' : 'pages'}</span>
            </div>
            {visible.map(page => <article className="page-row" key={page.id}>
              <FileText size={20} />
              <div><h2><Link href={'/staff/pages/' + page.id}>{page.title}</Link></h2><p>{page.text}</p></div>
              <Views id={page.id} />
              <span className="page-status" data-published={page.status === 'Published'}>{page.status}</span>
              <div className="row">
                <Button asChild variant="ghost" size="icon"><Link href={'/staff/pages/' + page.id} title="Edit page" aria-label={'Edit ' + page.title}><Pencil size={17} /></Link></Button>
                <Button variant="ghost" size="icon" title="Remove page" aria-label={'Remove ' + page.title} onClick={() => setRemoving(page)}><Trash2 size={17} /></Button>
              </div>
            </article>)}
            {!visible.length && <p className="staff-empty">{pages.length ? 'No matching pages.' : 'Add a page or import files to get started.'}</p>}
          </section>
        </>}
    </main>
    <Modal open={!!removing} title="Remove page?" onClose={() => { setRemoving(undefined); setError('') }}>
      <p>“{removing?.title}” will be removed from this tab. This cannot be undone.</p>
      {error && <Notice error>{error}</Notice>}
      <div className="dialog-actions"><Button variant="ghost" onClick={() => { setRemoving(undefined); setError('') }}>Cancel</Button>
        <Button variant="destructive" onClick={remove}>Remove page</Button></div>
    </Modal>
  </div>
}
