import { readStore } from './storage'

export type Page = { id: string; title: string; text: string; status: 'Draft' | 'Published'; updatedAt?: string }
export const pagesKey = 'arxiv-demo-pages'

const examples: Page[] = [
  { id: 'demo-page-help', title: 'Search help', text: 'Keyword mode looks for query terms. Meaning mode explores related terms in the demo index.', status: 'Published' },
  { id: 'demo-page-about', title: 'About the index', text: 'Folio is a file-based search engine for arXiv metadata.', status: 'Draft' },
]

export function readPages(): Page[] {
  return readStore(pagesKey, examples, true).map((page, index) => ({
    ...page, id: page.id ?? 'demo-page-legacy-' + index,
  }))
}

export function makePage(value: unknown): Page {
  if (!value || typeof value !== 'object') throw Error('Expected a page object.')
  const { title, text, status = 'Published' } = value as Record<string, unknown>
  if (typeof title !== 'string' || !title.trim()) throw Error('A title is required.')
  if (typeof text !== 'string' || !text.trim()) throw Error('Page text is required.')
  if (status !== 'Draft' && status !== 'Published') throw Error('Use Draft or Published for status.')
  return { id: 'demo-page-' + crypto.randomUUID(), title: title.trim(), text: text.trim(), status, updatedAt: new Date().toISOString() }
}

export function checkTitles(pages: Page[]) {
  const titles = new Set<string>()
  for (const page of pages) {
    const key = page.title.trim().toLowerCase()
    if (titles.has(key)) throw Error('Duplicate title “' + page.title + '”. Rename it before saving.')
    titles.add(key)
  }
}

export async function importPages(files: File[], existing: Page[]) {
  const pages: Page[] = []
  for (const file of files) {
    const text = await file.text()
    let rows: unknown
    if (/\.json$/i.test(file.name)) {
      try { rows = JSON.parse(text) } catch { throw Error(file.name + ' contains invalid JSON.') }
    } else if (/\.(md|txt)$/i.test(file.name)) {
      rows = [{ title: file.name.replace(/\.[^.]+$/, ''), text }]
    } else throw Error('Unsupported file: ' + file.name)
    if (!Array.isArray(rows) || !rows.length) throw Error(file.name + ' must contain a nonempty array of pages.')
    rows.forEach((row, index) => {
      try { pages.push(makePage(row)) }
      catch (error) { throw Error(file.name + ', page ' + (index + 1) + ': ' + (error as Error).message) }
    })
  }
  checkTitles([...existing, ...pages])
  return pages
}

export function pageViews(id: string) {
  return readStore('folio-views-' + id, 0, true)
}

export function savePages(pages: Page[]) {
  checkTitles(pages)
  try { sessionStorage.setItem(pagesKey, JSON.stringify(pages)) }
  catch { throw Error('Could not save pages. Check browser storage or try a smaller batch.') }
}
