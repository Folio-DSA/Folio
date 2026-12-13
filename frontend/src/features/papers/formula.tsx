import katex from 'katex'

export default function Formula({ tex, source }: { tex: string; source: string }) {
  let html
  try {
    html = katex.renderToString(tex, {
      output: 'mathml', trust: false, maxSize: 12, maxExpand: 500, strict: 'ignore',
    })
  } catch {
    return source
  }
  return <span className="paper-math" dangerouslySetInnerHTML={{ __html: html }} />
}
