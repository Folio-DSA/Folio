import { Fragment, lazy, Suspense, type ReactNode } from 'react'

// Split before highlighting so a search term cannot break a TeX command.
const expression = /(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)((?:\\.|[^$\\])+?)\$)/g

const Formula = lazy(() => import('./formula'))

export function PaperText({ text, renderText = part => part }: {
  text: string
  renderText?: (part: string) => ReactNode
}) {
  const parts: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(expression)) {
    const [source, dollars, brackets, parens, inline] = match
    parts.push(<Fragment key={match.index}>
      {renderText(text.slice(start, match.index))}
      <Suspense fallback={source}><Formula tex={dollars ?? brackets ?? parens ?? inline} source={source} /></Suspense>
    </Fragment>)
    start = match.index + source.length
  }
  return <>{parts}{renderText(text.slice(start))}</>
}
