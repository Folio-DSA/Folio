import { Fragment } from 'react'
import { UserRound } from 'lucide-react'
import { authorNames } from '../../lib/latex'

export function PaperAuthors({ authors, compact = false }: { authors?: string; compact?: boolean }) {
  const names = authorNames(authors)
  if (!names.length) return null
  return <span className={`paper-authors${compact ? ' compact' : ''}`}>
    {names.map((name, index) => <Fragment key={name + '-' + index}>
      <span className="paper-author">
        <UserRound size={compact ? 12 : 14} strokeWidth={1.8} aria-hidden="true" />
        <span className="paper-author-name">{name}</span>
      </span>
      {index < names.length - 1 && <span className="paper-author-separator" aria-hidden="true">, </span>}
    </Fragment>)}
  </span>
}
