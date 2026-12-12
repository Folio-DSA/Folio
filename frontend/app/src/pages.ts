export type Page = {
  id: string
  title: string
  abstract: string
  arxiv?: string
  authors?: string
  date?: string
  categories?: string
  status: 'Draft' | 'Published'
  updatedAt?: string
  views: number
  version: number
}

export type Library = {
  results: Page[]
  total: number
  library: number
  pinned: string[]
  drafts: number
  username: string
}
