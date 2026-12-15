export type LatexNode =
  | { type: 'text'; value: string }
  | { type: 'emphasis'; children: LatexNode[] }
  | { type: 'strong'; children: LatexNode[] }
  | { type: 'code'; children: LatexNode[] }

export type LatexBlock =
  | { type: 'text'; nodes: LatexNode[] }
  | { type: 'math'; tex: string; display: boolean; source: string }

const accents: Record<string, string> = {
  '"': '\u0308',
  "'": '\u0301',
  '`': '\u0300',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  '.': '\u0307',
  c: '\u0327',
  v: '\u030c',
  u: '\u0306',
  H: '\u030b',
  d: '\u0323',
  b: '\u0331',
  t: '\u0361',
  r: '\u030a',
  k: '\u0328',
}

const symbols: Record<string, string> = {
  i: 'ı',
  j: 'ȷ',
  ss: 'ß',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  o: 'ø',
  O: 'Ø',
  aa: 'å',
  AA: 'Å',
  l: 'ł',
  L: 'Ł',
  LaTeX: 'LaTeX',
  TeX: 'TeX',
  ldots: '…',
  dots: '…',
  textendash: '–',
  textemdash: '—',
  textquoteleft: '‘',
  textquoteright: '’',
  textquotedblleft: '“',
  textquotedblright: '”',
  textbackslash: '\\',
  textasciitilde: '~',
  textasciicircum: '^',
  copyright: '©',
  S: '§',
  P: '¶',
  dag: '†',
  ddag: '‡',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  '%': '%',
  '&': '&',
  _: '_',
  '#': '#',
  $: '$',
  '{': '{',
  '}': '}',
  ' ': ' ',
  ',': '\u2009',
  ';': '\u2009',
  ':': '\u2009',
  '!': '',
  quad: ' ',
  qquad: ' ',
}

const emphasisCommands = new Set(['emph', 'textit', 'textsl', 'mathit'])
const strongCommands = new Set(['textbf', 'mathbf'])
const codeCommands = new Set(['texttt', 'mathtt', 'verb'])
const unwrapCommands = new Set([
  'textrm', 'textsf', 'textsc', 'textnormal', 'mbox', 'text', 'mathrm',
  'operatorname', 'textup', 'textmd',
])

function skipSpaces(source: string, state: { i: number }) {
  while (source[state.i] === ' ') state.i++
}

function readCommandName(source: string, state: { i: number }) {
  if (/[A-Za-z]/.test(source[state.i] ?? '')) {
    const start = state.i
    while (/[A-Za-z]/.test(source[state.i] ?? '')) state.i++
    return source.slice(start, state.i)
  }
  const ch = source[state.i]
  state.i++
  return ch ?? ''
}

function parseNodes(source: string, state = { i: 0 }, braced = false): LatexNode[] {
  const nodes: LatexNode[] = []
  let buffer = ''
  const pushText = (value: string) => {
    if (value) buffer += value
  }
  const flush = () => {
    if (buffer) {
      nodes.push({ type: 'text', value: buffer })
      buffer = ''
    }
  }

  while (state.i < source.length) {
    const ch = source[state.i]
    if (ch === '}' && braced) {
      state.i++
      break
    }
    if (ch === '{') {
      state.i++
      const children = parseNodes(source, state, true)
      flush()
      nodes.push(...children)
      continue
    }
    if (ch === '\\') {
      state.i++
      if (state.i >= source.length) {
        pushText('\\')
        break
      }
      const command = readCommandName(source, state)
      const mark = accents[command]
      if (mark !== undefined) {
        skipSpaces(source, state)
        let base = ''
        if (source[state.i] === '{') {
          state.i++
          const children = parseNodes(source, state, true)
          base = nodesToPlain(children)
        } else if (source[state.i] === '\\') {
          state.i++
          const inner = readCommandName(source, state)
          base = symbols[inner] ?? inner
        } else {
          base = source[state.i] ?? ''
          state.i++
        }
        const chars = Array.from(base)
        if (chars.length) {
          pushText((chars[0] + mark).normalize('NFC') + chars.slice(1).join(''))
        }
        continue
      }
      if (emphasisCommands.has(command) || strongCommands.has(command) || codeCommands.has(command) || unwrapCommands.has(command)) {
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          const children = parseNodes(source, state, true)
          if (emphasisCommands.has(command)) {
            flush()
            nodes.push({ type: 'emphasis', children })
          } else if (strongCommands.has(command)) {
            flush()
            nodes.push({ type: 'strong', children })
          } else if (codeCommands.has(command)) {
            flush()
            nodes.push({ type: 'code', children })
          } else {
            flush()
            nodes.push(...children)
          }
        }
        continue
      }
      if (command === 'cite' || command === 'citep' || command === 'citet' || command === 'citealp') {
        skipSpaces(source, state)
        if (source[state.i] === '[') {
          const close = source.indexOf(']', state.i)
          if (close !== -1) state.i = close + 1
        }
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          parseNodes(source, state, true)
        }
        pushText('[citation]')
        continue
      }
      if (command === 'ref' || command === 'eqref' || command === 'autoref' || command === 'pageref') {
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          parseNodes(source, state, true)
        }
        pushText(command === 'eqref' ? '[equation]' : '[ref]')
        continue
      }
      if (command === 'href') {
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          let depth = 1
          while (state.i < source.length && depth) {
            if (source[state.i] === '{') depth++
            else if (source[state.i] === '}') depth--
            if (depth) state.i++
          }
          state.i++
        }
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          const children = parseNodes(source, state, true)
          flush()
          nodes.push(...children)
        }
        continue
      }
      if (command === 'url') {
        skipSpaces(source, state)
        if (source[state.i] === '{') {
          state.i++
          const start = state.i
          let depth = 1
          while (state.i < source.length && depth) {
            if (source[state.i] === '{') depth++
            else if (source[state.i] === '}') depth--
            if (depth) state.i++
          }
          pushText(source.slice(start, state.i))
          state.i++
        }
        continue
      }
      if (command === '\\') {
        pushText(' ')
        continue
      }
      const symbol = symbols[command]
      if (symbol !== undefined) {
        pushText(symbol)
        continue
      }
      // Unknown commands: keep the group text when present and avoid leaking TeX.
      skipSpaces(source, state)
      if (source[state.i] === '{') {
        state.i++
        const children = parseNodes(source, state, true)
        flush()
        nodes.push(...children)
      }
      continue
    }
    if (ch === '~') {
      pushText('\u00a0')
      state.i++
      continue
    }
    pushText(ch)
    state.i++
  }
  flush()
  return nodes
}

function nodesToPlain(nodes: LatexNode[]): string {
  return nodes.map(node => node.type === 'text' ? node.value : nodesToPlain(node.children)).join('')
}

export function decodeLatex(text = ''): string {
  return nodesToPlain(parseNodes(text))
}

export function authorNames(authors?: string) {
  if (!authors?.trim()) return []
  return authors
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/iu)
    .map(name => name.trim())
    .filter(Boolean)
    .map(decodeLatex)
}

export function splitMath(text: string): Array<
  | { type: 'text'; value: string }
  | { type: 'math'; tex: string; display: boolean; source: string }
> {
  const parts: Array<
    | { type: 'text'; value: string }
    | { type: 'math'; tex: string; display: boolean; source: string }
  > = []
  let buffer = ''
  let i = 0
  const flush = () => {
    if (buffer) {
      parts.push({ type: 'text', value: buffer })
      buffer = ''
    }
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\') {
      const next = text[i + 1]
      if (next === '$') {
        buffer += '$'
        i += 2
        continue
      }
      if (next === '(' || next === '[') {
        const close = next === '(' ? '\\)' : '\\]'
        const end = text.indexOf(close, i + 2)
        if (end !== -1) {
          flush()
          parts.push({
            type: 'math',
            tex: text.slice(i + 2, end),
            display: next === '[',
            source: text.slice(i, end + 2),
          })
          i = end + 2
          continue
        }
      }
      buffer += ch
      i++
      continue
    }
    if (ch === '$') {
      const display = text[i + 1] === '$'
      const delimiter = display ? '$$' : '$'
      let j = i + delimiter.length
      let found = -1
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2
          continue
        }
        if (text.startsWith(delimiter, j)) {
          found = j
          break
        }
        j++
      }
      if (found !== -1) {
        const tex = text.slice(i + delimiter.length, found)
        if (!tex.trim() || (!display && /^\s|\s$/.test(tex))) {
          buffer += ch
          i++
          continue
        }
        flush()
        parts.push({
          type: 'math',
          tex,
          display,
          source: text.slice(i, found + delimiter.length),
        })
        i = found + delimiter.length
        continue
      }
    }
    buffer += ch
    i++
  }
  flush()
  return parts
}

export function parseLatexBlocks(text = ''): LatexBlock[] {
  const blocks: LatexBlock[] = []
  for (const part of splitMath(text)) {
    if (part.type === 'math') blocks.push(part)
    else blocks.push({ type: 'text', nodes: parseNodes(part.value) })
  }
  return blocks
}
