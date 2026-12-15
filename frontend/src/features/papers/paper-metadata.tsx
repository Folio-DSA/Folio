import { BookOpen, FileText } from 'lucide-react'
import { Tooltip } from '../../components/tooltip'
import { categoryLabel } from '../../lib/arxiv-categories'
import { decodeLatex } from '../../lib/latex'
import type { Paper } from '../../lib/data'

export function CategoryChip({ code }: { code?: string }) {
  if (!code) return null
  const label = categoryLabel(code)
  return <span className="meta-chip meta-subject" title={code} aria-label={label === code ? code : `${label} (${code})`}>
    {label}
  </span>
}

function TypeBadge({ type }: { type: string }) {
  const Glyph = type === 'Preprint' ? FileText : BookOpen
  return <Tooltip content={type} delayDuration={0}>
    <span className="meta-chip meta-type" tabIndex={0} role="img" aria-label={`Document type: ${type}`}>
      <Glyph size={14} strokeWidth={1.8} aria-hidden="true" />
    </span>
  </Tooltip>
}

export function PublicationInfo({ date, type, venue, arxiv, categories }: Pick<Paper, 'date' | 'type' | 'venue' | 'arxiv' | 'categories'>) {
  const year = date?.slice(0, 4)
  const primary = categories?.trim().split(/\s+/)[0]
  return <>
    {year && <span className="meta-chip meta-year" title={date}>{year}</span>}
    {type && <TypeBadge type={type} />}
    <CategoryChip code={primary} />
    {venue === 'arXiv'
      ? <span className="meta-chip meta-arxiv" title={arxiv ? `arXiv:${arxiv}` : 'arXiv'}>arXiv</span>
      : venue && <span className="meta-chip meta-venue" title={decodeLatex(venue)}>{decodeLatex(venue)}</span>}
  </>
}
