import katex from 'katex'

function fallbackText(source: string) {
  return source
    .replace(/^\$\$?/, '')
    .replace(/\$\$?$/, '')
    .replace(/^\\\(/, '')
    .replace(/\\\)$/, '')
    .replace(/^\\\[/, '')
    .replace(/\\\]$/, '')
    .replace(/\\/g, '')
}

export default function Formula({ tex, displayMode = false, source }: {
  tex: string
  displayMode?: boolean
  source: string
}) {
  let html
  try {
    html = katex.renderToString(tex, {
      output: 'htmlAndMathml',
      displayMode,
      trust: false,
      maxSize: 12,
      maxExpand: 500,
      strict: 'ignore',
    })
  } catch {
    return <span className="paper-math paper-math-fallback">{fallbackText(source)}</span>
  }
  return <span className="paper-math" data-display={displayMode || undefined}
    dangerouslySetInnerHTML={{ __html: html }} />
}
