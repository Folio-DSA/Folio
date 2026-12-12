import { readStore } from './storage'
import { readPages } from './pages'

export type Mode = 'keyword' | 'semantic'
export const sortOptions = { relevance: 'Relevance', newest: 'Newest first', oldest: 'Oldest first', title: 'Title A–Z' }
export type Sort = keyof typeof sortOptions
export const filterLabels = { year: 'Publication year', type: 'Document type', subject: 'Subject', author: 'Author', venue: 'Venue', access: 'Access' }
export type FilterKey = keyof typeof filterLabels
export type Filters = Partial<Record<FilterKey, string>> & { endYear?: string; yearMatch?: string }
export const filterKeys = Object.keys(filterLabels) as FilterKey[]

export const subjects = [
  ['Machine Learning', 'cs.LG'], ['Artificial Intelligence', 'cs.AI'],
  ['Quantum Physics', 'quant-ph'], ['Astrophysics', 'astro-ph'],
] as const
export const examples = ['Graph neural networks', 'Quantum error correction', 'Dark matter']
export function subjectName(code: string) { return subjects.find(subject => subject[1] === code)?.[0] ?? code }
export const pageSize = 10

export type Paper = {
  id: number | string
  title: string
  abstract?: string
  snippet?: string
  score?: number
  authors?: string
  categories?: string
  date?: string
  arxiv?: string
  doi?: string
  type?: string
  venue?: string
  access?: string
  pdf?: string
  original?: string
  license?: string
  sections?: { title: string; body: string }[]
}

export type SearchOptions = { query: string; mode: Mode; sort: Sort; page: number; filters: Filters; demo: boolean }
export function searchOptions(params: URLSearchParams): SearchOptions {
  const sort = params.get('sort')
  const filters: Filters = {}
  for (const name of [...filterKeys, 'endYear', 'yearMatch'] as const) {
    const value = params.get(name)?.trim()
    if (value) filters[name] = value
  }
  return {
    query: params.get('q') ?? '',
    mode: params.get('mode') === 'semantic' ? 'semantic' : 'keyword',
    sort: Object.hasOwn(sortOptions, sort ?? '') ? sort as Sort : 'relevance',
    page: Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1),
    filters,
    demo: params.get('source') === 'demo',
  }
}

export function searchLink(options: Partial<SearchOptions>) {
  const params = new URLSearchParams()
  if (options.query) params.set('q', options.query)
  if (options.mode === 'semantic') params.set('mode', options.mode)
  if (options.sort && options.sort !== 'relevance') params.set('sort', options.sort)
  if (options.page && options.page > 1) params.set('page', String(options.page))
  if (options.demo) params.set('source', 'demo')
  for (const [key, value] of Object.entries(options.filters ?? {})) if (value) params.set(key, value)
  const suffix = params.toString()
  return '/search' + (suffix ? '?' + suffix : '')
}

const demoBase = { authors: 'Folio demo', type: 'Preprint', venue: 'arXiv', access: 'Open access' }
export const demoPapers: Paper[] = [
  { ...demoBase, id: 'demo-2401.15444', arxiv: '2401.15444v1', date: '2024-01-27', categories: 'cs.LG',
    title: 'Towards Causal Classification: A Comprehensive Study on Graph Neural Networks',
    authors: 'Simi Job, Xiaohua Tao, Taotao Cai, Lin Li, Haoran Xie, Jianming Yong',
    abstract: 'The authors compare nine graph neural network models across seven datasets to test whether adding causal mechanisms improves node and graph classification. The benchmarks span citation, biochemical, and social networks. Attention-based causal variants were competitive, while mutual-information variants were less consistent.',
    snippet: 'The authors compare graph neural networks for causal classification and test how graph-learning approaches perform across datasets.',
    license: 'CC BY 4.0',
    sections: [
      { title: 'Introduction', body: 'Graph neural networks learn from connections between data points. The study asks whether adding causal mechanisms helps these classifiers pick up useful structure and generalize across different graphs.' },
      { title: 'Related work', body: 'The authors review message-passing architectures such as GCN, GAT, GIN, and GraphSAGE, then examine how attention and mutual-information objectives have been used for causal classification.' },
      { title: 'Empirical study', body: 'The experiments compare four standard architectures with five causal or causal-inspired variants. The evaluation covers accuracy, precision, recall, and F1. The authors also vary hyperparameters to test sensitivity.' },
      { title: 'Conclusion', body: 'The authors find that causal variants can be competitive, but attention or mutual-information maximization alone is insufficient for reliable causal inference. They call for more robust causal graph learning.' },
      { title: 'References', body: 'Kipf and Welling · Graph convolutional networks\nHamilton, Ying, and Leskovec · GraphSAGE\nVeličković et al. · Graph attention networks' },
    ] },
  { ...demoBase, id: 'demo-field-integrals', date: '2025-04-01', categories: 'cs.LG',
    title: 'Study on a Fast Solver for Combined Field Integral Equations of 3D Conducting Bodies Based on Graph Neural Networks',
    authors: 'Tao Shan, Xin Zhang, Di Wu',
    abstract: 'A graph neural networks approach predicts surface currents on conducting bodies using a graph built from the underlying geometry.' },
  { ...demoBase, id: 'demo-hypergraphs', date: '2025-02-03', categories: 'cs.LG',
    title: 'Overlap-aware meta-learning attention to enhance hypergraph neural networks for node classification',
    authors: 'Murong Yang, Shihui Ying, Yue Gao, Xin-Jian Xu',
    abstract: 'A graph node classification method combines structural and feature similarities and adapts to how heavily hyperedges overlap.' },
  { ...demoBase, id: 'demo-quantum', date: '2025-01-15', categories: 'quant-ph',
    title: 'Quantum error correction with adaptive syndrome measurements',
    abstract: 'This demo record explores how syndrome-based corrections can protect logical qubits.' },
  { ...demoBase, id: 'demo-dark-matter', date: '2024-05-24', categories: 'astro-ph.GA',
    title: 'Dark matter distributions in nearby galaxies',
    abstract: 'This demo record compares how stellar dynamics constrain models of dark matter halos.' },
  { ...demoBase, id: 'demo-agents', date: '2025-03-15', categories: 'cs.AI',
    title: 'Measuring planning behavior in language agents',
    abstract: 'This demo record explores how agents adapt their plans with limited observations.' },
]

export function demoCorpus(): Paper[] {
  const pages = readPages().filter(page => page.status === 'Published').map(page => ({
    id: page.id, title: page.title, abstract: page.text, type: 'Page',
  }))
  return [...demoPapers, ...pages, ...readStore<Paper[]>('arxiv-demo-papers', [], true)]
}

const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api'
export async function getApi<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(base + path, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(response.status === 404 ? 'That record was not found.' : 'The search API is unavailable.')
  return response.json() as Promise<T>
}

export type ResultSet = { total: number; page: number; results: Paper[]; demo: boolean; sample: boolean; elapsed: number; fallback?: boolean }
export const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const meaning: Record<string, string[]> = {
  graph: ['network', 'hypergraph', 'node'], quantum: ['qubit', 'syndrome'],
  dark: ['halo', 'galaxy'], matter: ['stellar', 'halo'],
}
const stem = (term: string) => term.length > 4 ? term.replace(/s$/, '') : term
export function matchTerms(query: string, text: string) {
  const tokens = new Set(words(text).map(stem))
  return [...new Set(words(query))].filter(term => tokens.has(stem(term)))
}

export function matchingPapers(options: SearchOptions, papers: Paper[]) {
  const { filters, query, mode } = options
  const terms = [...new Set(words(query))]
  return papers.flatMap(paper => {
    const tokens = words([paper.title, paper.abstract].join(' ')).map(stem)
    const exact = matchTerms(query, [paper.title, paper.abstract].join(' '))
    const related = terms.some(term => meaning[term]?.some(word => tokens.includes(stem(word))))
    if (terms.length && (mode === 'keyword' ? exact.length !== terms.length : !exact.length && !related)) return []
    if (filters.subject && !paper.categories?.split(/\s+/).some(code =>
      code.toLowerCase().startsWith(filters.subject!.toLowerCase()))) return []
    if (filters.author && !paper.authors?.toLowerCase().includes(filters.author.toLowerCase())) return []
    if (filters.venue && !paper.venue?.toLowerCase().includes(filters.venue.toLowerCase())) return []
    if (filters.type && paper.type !== filters.type || filters.access && paper.access !== filters.access) return []
    const year = Number(paper.date?.slice(0, 4))
    if (filters.year) {
      const bound = Number(filters.year)
      if (filters.yearMatch === 'before' ? year > bound : year < bound) return []
      if (filters.yearMatch === 'between' && filters.endYear && year > Number(filters.endYear)) return []
    }
    const score = exact.length + matchTerms(query, paper.title).length
    return [{ ...paper, score }]
  })
}

function mockSearch(options: SearchOptions, fallback = false): ResultSet {
  const started = performance.now()
  const matches = matchingPapers(options, demoCorpus())
  matches.sort((a, b) => {
    if (options.sort === 'title') return a.title.localeCompare(b.title)
    if (options.sort === 'newest') return (b.date ?? '').localeCompare(a.date ?? '')
    if (options.sort === 'oldest') return (a.date ?? '').localeCompare(b.date ?? '')
    return b.score - a.score
  })
  const start = (options.page - 1) * pageSize
  return { results: matches.slice(start, start + pageSize), total: matches.length, page: options.page, demo: true, sample: true, elapsed: performance.now() - started, fallback }
}

export async function runSearch(options: SearchOptions, signal: AbortSignal, onResults: (results: ResultSet) => void): Promise<ResultSet> {
  if (options.demo || !options.query.trim() || options.sort !== 'relevance' || filterKeys.some(key => options.filters[key])) {
    return mockSearch(options)
  }
  const start = performance.now()
  try {
    const query = new URLSearchParams({ q: options.query, mode: options.mode, page: String(options.page) })
    const data = await getApi<{ total: number; page: number; results: Paper[] }>('/search?' + query, signal)
    const elapsed = performance.now() - start
    const initial: ResultSet = {
      ...data, elapsed, demo: false,
      sample: data.results.some(result => /^Sample paper \d+ about data structures$/.test(result.title)),
    }
    if (!signal.aborted) onResults(initial)

    const results = await Promise.all(data.results.map(async result => {
      if (result.authors && result.date && result.categories) return result
      try { return { ...await getApi<Paper>('/paper/' + encodeURIComponent(result.id), signal), ...result } }
      catch { return result }
    }))
    return { ...initial, results }
  } catch (error) {
    if (signal.aborted) throw error
    return mockSearch(options, true)
  }
}

export async function getPaper(id: string, signal: AbortSignal): Promise<Paper> {
  if (id.startsWith('demo-')) {
    const paper = demoCorpus().find(item => item.id === id)
    if (!paper) throw new Error('That demo paper was not found.')
    return paper
  }
  if (!/^\d+$/.test(id)) throw new Error('That record was not found.')
  return getApi('/paper/' + id, signal)
}

export function paperLink(paper: Paper, returnTo: string) {
  const params = new URLSearchParams({ back: returnTo })
  return (String(paper.id).startsWith('demo-page-') ? '/page/' : '/paper/') + encodeURIComponent(paper.id) + '?' + params
}

export function arxivLink(paper: Paper, pdf = false) {
  if (!paper.arxiv || !/^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i.test(paper.arxiv)) return undefined
  return 'https://arxiv.org/' + (pdf ? 'pdf/' : 'abs/') + paper.arxiv
}

export function citation(paper: Paper) {
  return [paper.authors, paper.date && '(' + paper.date.slice(0, 4) + ').', paper.title + '.', arxivLink(paper)].filter(Boolean).join(' ')
}
