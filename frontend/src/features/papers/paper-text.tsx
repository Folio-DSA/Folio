import { Fragment, lazy, Suspense, type ReactNode } from 'react'
import { parseLatexBlocks, type LatexNode } from '../../lib/latex'

const Formula = lazy(() => import('./formula'))

function renderNodes(nodes: LatexNode[], renderText: (part: string) => ReactNode): ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === 'text') return <Fragment key={index}>{renderText(node.value)}</Fragment>
    const children = renderNodes(node.children, renderText)
    if (node.type === 'emphasis') return <em key={index}>{children}</em>
    if (node.type === 'strong') return <strong key={index}>{children}</strong>
    return <code key={index}>{children}</code>
  })
}

export function PaperText({ text, renderText = part => part }: {
  text: string
  renderText?: (part: string) => ReactNode
}) {
  const blocks = parseLatexBlocks(text)
  return <>{blocks.map((block, index) => block.type === 'math'
    ? <Suspense key={index} fallback={block.source}>
      <Formula tex={block.tex} displayMode={block.display} source={block.source} />
    </Suspense>
    : <Fragment key={index}>{renderNodes(block.nodes, renderText)}</Fragment>)}</>
}
