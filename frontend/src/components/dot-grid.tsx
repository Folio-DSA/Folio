import { useEffect, useRef } from 'react'
import { firstDot, spacing } from './contour-art'

const chunk = 10 * spacing
const clearance = 10
const reach = 105
const componentSelector = [
  'a', 'button', 'input', 'select', 'textarea', 'h1', 'h2', 'h3', 'p', 'table',
  '.search-bar', '.paper-result', '.panel', '.notice', '.source-note', '.conditions',
  '.staff-nav', '.index-summary', '.staff-name', '.staff-label', '.entry-form', '.reader-tabs', '.reader-body section', '.modal',
].join(', ')

export function DotGrid() {
  const grid = useRef<HTMLCanvasElement>(null)
  const debug = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const canvas = grid.current
    const context = canvas?.getContext('2d')
    const content = document.querySelector('.app-content')
    if (!canvas || !context || !content) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let pointer: { x: number; y: number } | undefined
    let bounds: DOMRect[] = []
    let canvasTop = 0
    let geometryDirty = true
    let dots: { x: number; y: number }[] = []
    let frame = 0
    let showBounds = new URLSearchParams(location.search).get('debugBounds') === '1'
    const debugWindow = window as Window & { debugBounds?: (visible?: boolean) => boolean }
    const toggleBounds = (visible = !showBounds) => {
      showBounds = visible
      measure()
      return showBounds
    }
    debugWindow.debugBounds = toggleBounds

    function updateCutouts(target: Element | null, scroll = 0) {
      if (!target) return
      target.replaceChildren(...bounds.map(box => {
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
        rect.setAttribute('x', String(box.left - clearance))
        rect.setAttribute('y', String(box.top - clearance + scroll))
        rect.setAttribute('width', String(box.width + 2 * clearance))
        rect.setAttribute('height', String(box.height + 2 * clearance))
        return rect
      }))
    }

    function clearLineClearance(ctx: CanvasRenderingContext2D, scale: number) {
      const lines = document.querySelector('.contours')
      if (!lines) return
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.lineWidth = 2 * clearance
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const shape of lines.querySelectorAll<SVGGeometryElement>('.trace path, .trace circle, .corner path')) {
        const matrix = shape.getScreenCTM()
        if (!matrix) continue
        const style = getComputedStyle(shape)
        ctx.setTransform(scale, 0, 0, scale, 0, 0)
        ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f - canvasTop)
        if (shape instanceof SVGCircleElement) {
          ctx.beginPath()
          ctx.arc(parseFloat(style.cx), parseFloat(style.cy), shape.r.baseVal.value + clearance, 0, Math.PI * 2)
          ctx.fill()
        } else {
          const path = style.d.match(/^path\("(.*)"\)$/)?.[1] ?? shape.getAttribute('d')
          if (path) ctx.stroke(new Path2D(path))
        }
      }
      ctx.restore()
      if (lines.getAnimations({ subtree: true }).some(animation => animation.playState === 'running')) schedule()
    }

    function draw() {
      frame = 0
      if (!canvas || !context) return
      const { clientWidth: width, clientHeight: height } = canvas
      const scale = window.devicePixelRatio
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale)
        canvas.height = Math.round(height * scale)
      }
      if (geometryDirty) {
        // Move a bounded canvas in page coordinates, with extra rows on
        // both ends so normal scrolling moves the dots natively.
        const lines = document.querySelector('.contours')
        const offset = canvas.parentElement!.getBoundingClientRect().top
        const top = Math.max(0, Math.floor(-offset / chunk) - 1) * chunk
        canvas.style.top = top + 'px'
        canvasTop = canvas.getBoundingClientRect().top
        const elements = [...content!.querySelectorAll(componentSelector), ...document.querySelectorAll('.modal')]
        const components = new Set(elements)
        bounds = elements.filter(element => {
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            if (components.has(parent)) return false
          }
          return true
        }).flatMap(element => {
          if (getComputedStyle(element).visibility !== 'visible') return []
          if (!element.matches('h1, h2, h3, p')) return [...element.getClientRects()]
          const text = document.createRange()
          text.selectNodeContents(element)
          return [...text.getClientRects()]
        }).filter(box =>
          box.width && box.height && box.bottom >= canvasTop - clearance && box.top <= canvasTop + height + clearance)
        updateCutouts(lines?.querySelector('[data-contour-cutouts]') ?? null, -offset)
        updateCutouts(showBounds ? debug.current : null)
        debug.current?.toggleAttribute('data-visible', showBounds)
        dots = []
        const startX = firstDot(width)
        const startY = firstDot(document.documentElement.clientHeight)
        for (let y = startY; y < height; y += spacing) {
          const row = bounds.filter(box => y + canvasTop >= box.top - clearance && y + canvasTop <= box.bottom + clearance)
          for (let x = startX; x < width; x += spacing) {
            if (!row.some(box => x >= box.left - clearance && x <= box.right + clearance)) dots.push({ x, y })
          }
        }
        geometryDirty = false
      }

      context.setTransform(scale, 0, 0, scale, 0, 0)
      context.clearRect(0, 0, width, height)
      const quietDots = new Path2D()
      for (const { x, y } of dots) {
        const distance = pointer ? Math.hypot(x - pointer.x, y + canvasTop - pointer.y) : reach
        const strength = Math.max(0, 1 - distance / reach)
        if (!strength) {
          quietDots.moveTo(x + .9, y)
          quietDots.arc(x, y, .9, 0, Math.PI * 2)
          continue
        }
        context.fillStyle = `hsla(151, 85%, 65%, ${.11 + .25 * strength})`
        context.beginPath()
        context.arc(x, y, .9 * (1 + .5 * strength), 0, Math.PI * 2)
        context.fill()
      }
      context.fillStyle = 'rgb(255 255 255 / 11%)'
      context.fill(quietDots)
      clearLineClearance(context, scale)
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw)
    }

    function measure() {
      geometryDirty = true
      schedule()
    }

    function clear() {
      pointer = undefined
      schedule()
    }

    function move(event: PointerEvent) {
      if (event.pointerType === 'touch' || motion.matches) return
      pointer = { x: event.clientX, y: event.clientY }
      schedule()
    }

    function onLineTransition(event: Event) {
      if (event.target instanceof SVGElement && event.target.closest('.contours')) schedule()
    }

    const resize = new ResizeObserver(measure)
    const changes = new MutationObserver(measure)
    resize.observe(content)
    resize.observe(canvas)
    changes.observe(content, { childList: true, subtree: true, characterData: true, attributes: true })
    changes.observe(document.body, { childList: true })
    window.addEventListener('contours-layout', measure)
    window.addEventListener('popstate', measure)
    window.addEventListener('transitionrun', onLineTransition, true)
    window.addEventListener('animationstart', onLineTransition, true)
    content.addEventListener('animationend', measure)
    content.addEventListener('search-layout-settled', measure)
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', clear)
    window.addEventListener('blur', clear)
    window.addEventListener('scroll', measure, { passive: true, capture: true })
    motion.addEventListener('change', clear)
    draw()

    return () => {
      cancelAnimationFrame(frame)
      if (debugWindow.debugBounds === toggleBounds) delete debugWindow.debugBounds
      resize.disconnect()
      window.removeEventListener('contours-layout', measure)
      window.removeEventListener('popstate', measure)
      window.removeEventListener('transitionrun', onLineTransition, true)
      window.removeEventListener('animationstart', onLineTransition, true)
      content.removeEventListener('animationend', measure)
      content.removeEventListener('search-layout-settled', measure)
      changes.disconnect()
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', clear)
      window.removeEventListener('blur', clear)
      window.removeEventListener('scroll', measure, true)
      motion.removeEventListener('change', clear)
    }
  }, [])

  return <>
    <div className="grid-window" aria-hidden="true"><canvas ref={grid} className="dot-grid" style={{ height: `calc(100dvh + ${2 * chunk}px)` }} /></div>
    <svg ref={debug} className="decoration-bounds" aria-hidden="true" />
  </>
}
