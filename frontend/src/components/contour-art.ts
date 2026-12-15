// Grid coordinates are offsets from the viewport center. The right trace
// mirrors the left coordinate system, so both enter from negative x.
export const spacing = 22
export const firstDot = (size: number) => (size / 2) % spacing
export type Point = readonly [column: number, row: number]
export type Route = readonly [Point, Point, Point]

function trace(x: number, y: number, rise: number, tail = 2): Route {
  const bend = x - tail - Math.abs(rise)
  return [[bend, y - rise], [x - tail, y], [x, y]]
}

export const targets = {
  home: ['.search-bar', '.subjects'],
  results: ['.search-bar'],
  reader: ['.paper-heading h1', '.reader-body h2'],
  signIn: ['.brand', '.sign-in-form button'],
  content: ['.desk-tools, .workspace-main h1', '.index-summary, .page-fields'],
}
export type View = keyof typeof targets
export type Frame = {
  view: View
  width: number
  height: number
  pageHeight: number
  rows: (number | undefined)[]
}
type Layout = { left?: Route; right: Route; upper?: Point; lower?: Point }

export function art(frame: Frame) {
  const { view, width, height, rows } = frame
  const threshold = { home: 1000, signIn: 1200, reader: 1160, results: 1240, content: 1240 }
  const compact = width < threshold[view]
  const rowAt = (y: number) => Math.round((y - height / 2) / spacing)
  const room = Math.floor((width / 2 - 12) / spacing)
  let layout: Layout
  if (compact) {
    layout = compactArt(view, width, height)
  } else if (view === 'home') {
    const bar = rows[0] ?? rowAt(250)
    const subjects = rows[1] ?? bar + 7
    layout = {
      left: trace(-15, bar, Math.min(6, room - 18), 3),
      right: trace(-15, subjects, -Math.min(5, room - 18), 3),
      upper: [-20, bar - 5], lower: [-20, subjects + 4],
    }
  } else if (view === 'signIn') {
    const brand = rows[0] ?? -2
    const submit = rows[1] ?? 6
    layout = {
      left: trace(-22, brand, -Math.min(4, room - 24)),
      right: trace(-22, submit, Math.min(4, room - 24)),
      upper: [-25, brand - 6], lower: [-25, submit + 2],
    }
  } else {
    const reader = view === 'reader'
    const x = reader ? -20 : -24
    const rise = Math.min(reader ? 4 : 3, room + x - 2)
    const first = rows[0] ?? rowAt(136)
    // The first result slot is stable even while titles and snippets load.
    const next = Math.max(first + 6, Math.min(rows[1] ?? first + 8, first + 14))
    layout = {
      left: trace(x, first, view === 'results' ? -rise : rise),
      right: trace(x, next, view === 'results' ? rise : -rise),
      upper: [x - 3, Math.max(rowAt(44), first - 3)],
      lower: [x - 3, next + 4],
    }
  }
  return { ...layout, compact }
}

function compactArt(view: View, width: number, height: number): Layout {
  const half = height / 2
  const columns = Math.floor(width / (2 * spacing))
  const rowAt = (y: number) => Math.round((y - half) / spacing)

  if (view === 'home') {
    const phone = width <= 640
    const x = phone ? -3 : -8
    const tabletTop = Math.max(48, Math.min(130, height / 8))
    const top = phone ? rowAt(64) : rowAt(tabletTop)
    const left = trace(x, top, phone || height < 560 ? 1 : 2)
    // On short screens both traces flank the logo, leaving the subject list clear.
    if (height < (phone ? 690 : 610)) return { left, right: trace(x, top, 1) }

    // Leave room for the footer link below the outermost stroke.
    const rise = phone ? (width < 340 ? 1 : 2) : 3
    const bottom = Math.min(rowAt(phone ? 612 : 570), Math.floor((half - 86) / spacing) - rise)
    return {
      left, right: trace(x, bottom, -rise, phone ? 2 : 3),
      upper: !phone && height >= 800 ? [-10, top - 2] : undefined,
      lower: height >= 800 ? [phone ? -5 : -10, bottom + 2] : undefined,
    }
  }

  if (view === 'signIn') {
    const y = Math.min(14, Math.floor((half - 20) / spacing) - 1)
    const x = width <= 720 ? -3 : -10
    return { left: trace(x, -y, 1), right: trace(x, y, -1) }
  }

  // Keep the header's back link or wordmark clear on narrow pages.
  const top = rowAt(45)
  const x = -Math.min(12, Math.floor(columns / 2))
  return view === 'content'
    ? { right: trace(x, top - 1, -1) }
    : { right: trace(x, top, 1) }
}

type Motif = 'step' | 'fork' | 'wave' | 'slope'
export type TileTrace = { right: boolean; route: Route; motif: Motif }
type Section = { kind: 'middle' | 'bottom'; traces: TileTrace[]; corner?: Point }

// Keep complete middle tiles stationary as the footer moves.
export function pageSections({ view, width, height, pageHeight }: Frame, top: number) {
  const inset = view === 'reader' ? 20 : 24
  const sections: Section[] = []
  if (pageHeight <= height) return sections
  const last = Math.floor((pageHeight - height / 2) / spacing)
  const bottom: Section = { kind: 'bottom', traces: [] }
  if (width < (view === 'reader' ? 1160 : 1240)) {
    if (view !== 'results') return sections
    // Full-width cards leave only the footer's left side free.
    const x = -Math.min(12, Math.floor(width / (4 * spacing)))
    bottom.traces.push({ right: false, route: trace(x, last - 2, 1), motif: 'slope' })
    return [bottom]
  }

  const room = Math.floor((width / 2 - 12) / spacing) - inset
  const available = last - top
  if (available < 9) return sections

  function line(right: boolean, row: number, rise: number, motif: Motif): TileTrace {
    if (room < 6 && (motif === 'step' || motif === 'wave')) motif = 'fork'
    const tail = motif === 'step' || motif === 'wave' ? 5 : 2
    const dy = Math.sign(rise) * Math.min(Math.abs(rise), room - tail)
    return { right, route: trace(-inset, row, dy, tail), motif }
  }

  const pitch = 22
  const count = Math.floor((available - 12) / pitch)
  for (let i = 0; i < count; i++) {
    const start = top + i * pitch
    const end = start + pitch
    const flip = i % 2 === 1
    sections.push({ kind: 'middle', traces: [
      line(true, start + 5, 2, flip ? 'wave' : 'step'),
      line(false, end - 5, -3, flip ? 'slope' : 'fork'),
    ] })
  }

  bottom.traces.push(line(false, last - 4, 3, 'slope'))
  if (available >= 14) {
    bottom.traces.push(line(true, last - 11, -2, 'fork'))
    bottom.corner = [-Math.min(inset + 4, inset + room), last - 5]
  }
  sections.push(bottom)
  return sections
}
