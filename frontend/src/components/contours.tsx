import { useLayoutEffect, useState } from 'react'
import { art, pageSections, spacing, targets, type Frame, type TileTrace, type Point, type Route, type View } from './contour-art'
import './contours.css'

function Trace({ route, project, motif = 'slope' }: {
  route: Route
  project: (point: Point) => Point
  motif?: TileTrace['motif']
}) {
  const [[a, y], [b], [end, finish]] = route.map(project)
  const dy = Math.sign(finish - y) * 8
  const fork = motif === 'fork'
  const turn = motif === 'wave' ? -1 : motif === 'step' ? 1 : 0
  const terminal = finish + turn * 2 * spacing
  return <g className="trace" data-motif={motif}>
    {[-1, 0, 1].map(index => {
      const start = y + index * 10
      const stop = finish + index * (fork ? spacing : 10)
      const parts = [
        `M -1 ${start} H ${a - 10}`,
        `Q ${a} ${start} ${a + 8} ${start + dy}`,
        `L ${b - 8} ${stop - dy}`,
        `Q ${b} ${stop} ${b + 10} ${stop}`,
      ]
      if (turn) {
        const c = b + spacing
        const d = c + 2 * spacing
        const target = terminal + index * 10
        parts.push(
          `H ${c - 10} Q ${c} ${stop} ${c + 8} ${stop + turn * 8}`,
          `L ${d - 8} ${target - turn * 8} Q ${d} ${target} ${d + 10} ${target}`,
        )
      }
      parts.push(`H ${end - Math.abs(index) * (fork ? spacing : 16)}`)
      return <path key={index} d={parts.join(' ')} />
    })}
    <path className="highlight" d={`M ${turn ? end - 34 : b + 10} ${terminal} H ${end}`} />
    <circle cx={end} cy={terminal} r="3" />
    {fork && [-1, 1].map(i => <circle key={i} cx={end - spacing} cy={terminal + i * spacing} r="2" />)}
  </g>
}

function currentView(path: string): View | undefined {
  if (path.startsWith('/paper/')) return 'reader'
  const screen = document.querySelector('.search-screen')
  if (screen) return screen.classList.contains('showing-results') ? 'results' : 'home'
  if (document.querySelector('.sign-in')) return 'signIn'
  if (path.startsWith('/page/')) return 'reader'
  return document.querySelector('.workspace') ? 'content' : undefined
}

export function Contours({ path }: { path: string }) {
  const [frame, setFrame] = useState<Frame & { exiting?: Frame }>()
  useLayoutEffect(() => {
    const content = document.querySelector('.app-content')
    if (!content) return
    let pending = 0
    let settledList: string | undefined

    const update = () => {
      pending = 0
      if (content.querySelector('main[role="status"], .reader > .reader-width > p[role="status"], .workspace-main > p[role="status"]')) return
      const view = currentView(path)
      if (!view) return setFrame(undefined)
      const { clientWidth: width, clientHeight: height } = document.documentElement
      const list = view === 'reader' ? null : content.querySelector('.results > section, .desk > section')
      const staffList = !!list?.closest('.desk')
      const loadingList = list?.getAttribute('aria-busy') === 'true'
      // Measure a list once after loading. Opening an abstract or match panel
      // changes the document height, but should not redraw the background.
      const listKey = list && !loadingList ? JSON.stringify([location.href, width, height]) : undefined
      if (listKey && settledList === listKey) return
      settledList = listKey
      const measuredHeight = Math.max(height, content.clientHeight)
      // Layout offsets exclude the temporary transforms on entering controls.
      const rows = targets[view].map(selector => {
        const target = content.querySelector<HTMLElement>(selector)
        if (!target) return
        let y = target.offsetHeight / 2
        for (let node: HTMLElement | null = target; node && node.id !== 'root'; node = node.offsetParent as HTMLElement | null) {
          y += node.offsetTop
        }
        return Math.round((y - height / 2) / spacing)
      })
      setFrame(previous => {
        // Replacing a list temporarily collapses it to the header. Keep the
        // previous tiles mounted until the new list has its actual height.
        const pageHeight = loadingList
          ? (previous?.view === view ? previous.pageHeight : height)
          : measuredHeight
        if (previous?.view === view && previous.width === width && previous.height === height &&
            previous.pageHeight === pageHeight && rows.every((row, i) => row === previous.rows[i])) return previous
        const leavingResults = view === 'home' && previous?.view === 'results'
        const closingList = staffList && previous?.view === 'content' && pageHeight === height &&
          (previous.pageHeight > height || previous.exiting)
        const exiting = (leavingResults || closingList) && !matchMedia('(prefers-reduced-motion: reduce)').matches
          ? previous?.exiting ?? previous
          : undefined
        return { view, width, height, pageHeight, rows, exiting }
      })
    }

    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(update)
    }
    const observer = new MutationObserver(schedule)
    observer.observe(content, { childList: true, subtree: true, attributeFilter: ['class', 'aria-busy'] })
    const resize = new ResizeObserver(schedule)
    resize.observe(content)
    content.addEventListener('search-layout-settled', schedule)
    window.addEventListener('resize', schedule)
    update()
    return () => {
      cancelAnimationFrame(pending)
      observer.disconnect()
      resize.disconnect()
      content.removeEventListener('search-layout-settled', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [path])

  // Keep the outgoing tiles mounted until their slide finishes.
  useLayoutEffect(() => {
    if (!frame?.exiting) return
    const exits = document.querySelectorAll('.contours [data-exiting]')
    const animations = Array.from(exits).flatMap(group => group.getAnimations({ subtree: true }))
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      setFrame(current => current === frame ? { ...frame, exiting: undefined } : current)
    })
  }, [frame])

  // A frame may mount after the grid's initial measurement.
  useLayoutEffect(() => {
    window.dispatchEvent(new Event('contours-layout'))
  }, [frame])

  if (!frame) return null
  const { view, width, height } = frame
  const { left, right, upper, lower, compact } = art(frame)
  const project = ([column, row]: Point): Point => [
    width / 2 + column * spacing,
    height / 2 + row * spacing,
  ]
  const tiles = frame.exiting ?? frame
  const sections = tiles.view === 'home' || tiles.view === 'signIn'
    ? [] : pageSections(tiles, art(tiles).lower?.[1] ?? 0)
  const span = (view === 'home' && !compact ? 6 : 2) * spacing
  const depth = (compact ? 2 : view === 'home' ? 4 : 3) * spacing

  return <svg className="contours" aria-hidden="true" data-view={view} data-compact={compact}>
    <defs>
      <mask id="contour-clearance" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
        <rect width="100%" height="100%" fill="white" />
        <g data-contour-cutouts fill="black" />
      </mask>
    </defs>
    <g mask="url(#contour-clearance)">
      <g data-section="top">
        {left && <Trace route={left} project={project} />}
        <g transform={`translate(${width} 0) scale(-1 1)`}>
          <Trace route={right} project={project} />
        </g>
        {[upper, lower].map((point, index) => {
          if (!point) return null
          const [x, y] = project(point)
          const direction = index === 0 ? -1 : 1
          const start = index === 0 ? width - x : x
          return <g className="corner" key={index}>
            <path d={`M ${start} ${y - direction * depth} v ${direction * depth} h ${direction * span}`} />
            <path d={`M ${start} ${y + direction * spacing} h ${direction * 2 * spacing}`} />
          </g>
        })}
      </g>
      {sections.map(({ kind, traces, corner }, index) => {
        const [x, y] = corner ? project(corner) : [0, 0]
        return <g key={kind === 'bottom' ? kind : index} data-section={kind} data-exiting={frame.exiting ? true : undefined}>
          {traces.map(line => <g key={String(line.right)} transform={line.right ? `translate(${width} 0) scale(-1 1)` : undefined}>
            <g className="tile-entry"><Trace route={line.route} motif={line.motif} project={project} /></g>
          </g>)}
          {corner && <g className="corner tile-corner">
            <path d={`M ${width - x - 2 * spacing} ${y} h ${2 * spacing} v ${2 * spacing}`} />
            <path d={`M ${width - x - 2 * spacing} ${y - spacing} h ${2 * spacing}`} />
          </g>}
        </g>
      })}
    </g>
  </svg>
}
