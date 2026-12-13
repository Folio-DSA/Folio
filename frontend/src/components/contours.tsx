import { useLayoutEffect, useState } from 'react'
import { art, firstColumn, spacing, type Point, type Route } from './contour-art'
import './contours.css'

function Trace({ route, project }: { route: Route; project: (point: Point) => Point }) {
  const [[x, y], [a], [b], [end, finish]] = route.map(project)
  const dy = Math.sign(finish - y) * 8
  // Keep identical path commands across views so interrupted moves interpolate too.
  return <g className="trace">
    {[-1, 0, 1].map(index => {
      const start = y + index * 10
      const stop = finish + index * 10
      return <path key={index} d={[
        `M ${x} ${start} H ${a - 10}`,
        `Q ${a} ${start} ${a + 8} ${start + dy}`,
        `L ${b - 8} ${stop - dy}`,
        `Q ${b} ${stop} ${b + 10} ${stop}`,
        `H ${end - Math.abs(index) * 16}`,
      ].join(' ')} />
    })}
    <path className="highlight" d={`M ${b + 10} ${finish} H ${end}`} />
    <circle cx={end} cy={finish} r="3" />
  </g>
}

function currentView(path: string): keyof typeof art | undefined {
  const screen = document.querySelector('.search-screen')
  if (screen) return screen.classList.contains('showing-results') ? 'results' : 'home'
  if (document.querySelector('.sign-in')) return 'signIn'
  if (path.includes('/paper/') || path.startsWith('/page/')) return 'reader'
  return document.querySelector('.workspace') ? 'content' : undefined
}

export function Contours({ path }: { path: string }) {
  const [frame, setFrame] = useState<{ view: keyof typeof art; width: number; height: number }>()
  useLayoutEffect(() => {
    const update = () => {
      const view = currentView(path)
      const { clientWidth: width, clientHeight: height } = document.documentElement
      setFrame(view && { view, width, height })
    }
    update()
    const observer = new MutationObserver(update)
    const content = document.querySelector('.app-content')
    if (content) observer.observe(content, { childList: true })
    const screen = document.querySelector('.search-screen')
    if (screen) observer.observe(screen, { attributeFilter: ['class'] })
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [path])

  if (!frame) return null
  const { view, width, height } = frame
  const layout = art[view]
  const tight = width < (view === 'home' || view === 'signIn' ? 1230 : 1360) || height < 560
  const [left, right] = view === 'content' && width <= 780
    ? art.content.mobile
    : tight ? layout.compact : [layout.left, layout.right]
  const rows = Math.ceil((height - spacing / 2) / spacing)
  const project = ([column, row]: Point): Point => [
    firstColumn(width) + column * spacing,
    ((row < 0 ? rows + row : row) + .5) * spacing,
  ]
  const [upperX, upperY] = project(layout.upper)
  const [lowerX, lowerY] = project(layout.lower)
  const span = (view === 'home' ? 6 : 2) * spacing
  const depth = (view === 'home' ? 4 : 3) * spacing

  return <svg className="contours" aria-hidden="true" data-view={view} data-compact={tight}>
    <defs>
      <mask id="contour-clearance" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
        <rect width="100%" height="100%" fill="white" />
        <g data-contour-cutouts fill="black" />
      </mask>
    </defs>
    <g mask="url(#contour-clearance)">
      <Trace route={left} project={project} />
      <g transform={`translate(${width} 0) scale(-1 1)`}>
        <Trace route={right} project={project} />
      </g>
      <g className="corner">
        <path d={`M ${width - upperX - span} ${upperY} h ${span} v ${depth}`} />
        <path d={`M ${width - upperX - 2 * spacing} ${upperY - spacing} h ${2 * spacing}`} />
        <path d={`M ${lowerX} ${lowerY - depth} v ${depth} h ${span}`} />
        <path d={`M ${lowerX} ${lowerY + spacing} h ${2 * spacing}`} />
      </g>
    </g>
  </svg>
}
