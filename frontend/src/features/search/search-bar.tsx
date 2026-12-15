import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Input } from '../../components/controls'
import { Tooltip } from '../../components/tooltip'
import { getApi, type Mode } from '../../lib/data'
import { Icon } from '../../components/ui'

const suggestionCache = new Map<string, { items: string[]; stored: number }>()
const suggestionCacheLimit = 100
const suggestionCacheTtl = 60_000

function cachedSuggestions(prefix: string) {
  const entry = suggestionCache.get(prefix)
  if (!entry) return
  if (Date.now() - entry.stored > suggestionCacheTtl) {
    suggestionCache.delete(prefix)
    return
  }
  return entry.items
}

function rememberSuggestions(prefix: string, items: string[]) {
  suggestionCache.delete(prefix)
  suggestionCache.set(prefix, { items, stored: Date.now() })
  while (suggestionCache.size > suggestionCacheLimit) {
    const oldest = suggestionCache.keys().next().value
    if (oldest === undefined) break
    suggestionCache.delete(oldest)
  }
}

type BarProps = {
  staff?: boolean
  value: string
  onValue: (value: string) => void
  query?: string
  mode: Mode
  onMode: (mode: Mode) => void
  onSubmit: (query: string) => void
  semanticAvailable?: boolean
}

export function SearchBar(props: BarProps) {
  const { value, onValue, query, mode, semanticAvailable = true } = props
  const bar = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => connectBars(bar.current!), [])

  const [matches, setMatches] = useState<{ prefix: string; items: string[] }>()
  const [active, setActive] = useState(-1)
  const [listening, setListening] = useState(false)
  const suggestionsId = useId()
  const prefix = value.trimStart().replace(/\s+/g, ' ')
  const eligible = listening && prefix !== query && /\p{L}{2}$/u.test(prefix)
  const cached = eligible ? cachedSuggestions(prefix) : undefined
  const items = eligible ? (cached ?? matches?.items ?? []) : []
  const highlightPrefix = cached ? prefix : matches?.prefix ?? prefix
  const open = items.length > 0

  useEffect(() => {
    if (!eligible || cached) return
    const controller = new AbortController()
    void (async () => {
      try {
        const data = await getApi<{ suggestions: string[] }>('/suggest?' + new URLSearchParams({ prefix }), controller.signal)
        if (controller.signal.aborted) return
        const items = data.suggestions.filter(item => item.toLowerCase() !== prefix.toLowerCase())
        rememberSuggestions(prefix, items)
        setMatches({prefix, items})
      } catch {
        // Suggestions are optional. Keep manual submission available offline.
        if (!controller.signal.aborted) setMatches(undefined)
      }
    })()
    return () => controller.abort()
  }, [eligible, prefix, cached])

  function dismiss() {
    setListening(false)
    setActive(-1)
  }

  function search(text: string) {
    dismiss()
    props.onSubmit(text)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    search(items[active] ?? value.trim())
  }
  return <form ref={bar} className="search-bar" data-staff={!!props.staff} role="search" onSubmit={submit}>
    <div className="modes" data-mode={mode} role="group" aria-label="Search mode">
      <Tooltip content="Search by keyword">
        <Button variant="ghost" size="icon" type="button" aria-label="Keyword" aria-pressed={mode === 'keyword'} onClick={() => props.onMode('keyword')}><Icon name="search" size={21} /></Button>
      </Tooltip>
      <Tooltip content={semanticAvailable ? 'Search by meaning' : 'Meaning search is not available for this index'}>
        <Button variant="ghost" size="icon" type="button" aria-label="Meaning" aria-pressed={mode === 'semantic'}
          disabled={!semanticAvailable} onClick={() => props.onMode('semantic')}><Icon name="meaning" size={21} /></Button>
      </Tooltip>
    </div>
    <span aria-hidden="true" className="mode-divider" />
    <Input type="text" aria-label="Search papers"
      placeholder={mode === 'keyword' ? 'Search papers' : 'Describe a topic'}
      value={value} autoComplete="off"
      role="combobox" aria-autocomplete="list" aria-expanded={open}
      aria-controls={open ? suggestionsId : undefined}
      aria-activedescendant={items[active] ? suggestionsId + '-' + active : undefined}
      onChange={event => { onValue(event.target.value); setActive(-1); setListening(true) }}
      onFocus={() => setListening(true)} onBlur={dismiss}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') { dismiss(); return }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        setListening(true)
        if (!items.length) return
        const next = event.key === 'ArrowDown' ? (active + 1) % items.length : active <= 0 ? items.length - 1 : active - 1
        setActive(next)
        document.getElementById(suggestionsId + '-' + next)?.scrollIntoView({block: 'nearest'})
      }} />
    {open && <ul id={suggestionsId} className="suggestions" role="listbox" aria-label="Search suggestions">
      {items.map((item, index) => <li key={item} id={suggestionsId + '-' + index} role="option"
        aria-selected={active === index} onMouseDown={event => event.preventDefault()}
        onClick={() => search(item)}>
        <Search size={16} aria-hidden="true"/>
        <span>{item.slice(0, highlightPrefix.length)}<strong>{item.slice(highlightPrefix.length)}</strong></span>
        <CornerDownLeft size={15} aria-hidden="true"/>
      </li>)}
    </ul>}
    <Button size="icon" className="search-submit" aria-label="Submit search" type="submit"><Icon name="arrow" size={21} /></Button>
  </form>
}

// React removes one route before mounting the next in the same commit. Keep
// the outgoing geometry only for that handoff, never across unrelated pages.
type Origin = { bar: HTMLFormElement; bounds: DOMRect; logo: DOMRect }
let outgoing: Origin | undefined

function brand(bar: HTMLElement) {
  return bar.closest('main.search-screen, .workspace')!.querySelector<HTMLElement>('.home-heading, .staff-brand')!
}

function connectBars(bar: HTMLFormElement) {
  const previous = outgoing
  outgoing = undefined
  const logo = brand(bar)
  if (previous && previous.bar.dataset.staff !== bar.dataset.staff &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      previous.bounds.bottom > 0 && previous.bounds.top < innerHeight) {
    morph(previous, bar, logo)
  }
  return () => {
    const origin = { bar, bounds: bar.getBoundingClientRect(), logo: logo.getBoundingClientRect() }
    outgoing = origin
    queueMicrotask(() => { if (outgoing === origin) outgoing = undefined })
  }
}

function morph(from: Origin, bar: HTMLFormElement, logo: HTMLElement) {
  const screen = bar.closest<HTMLElement>('.workspace, .search-screen')!
  if (screen.classList.contains('search-screen')) screen.classList.add('from-workspace')
  screen.classList.add('switching-search')
  const to = bar.getBoundingClientRect()
  const targetLogo = logo.getBoundingClientRect()
  const timing = { duration: 420, easing: 'cubic-bezier(.22,.85,.28,1)' }
  const offset = (a: DOMRect, b: DOMRect) => `translate(${a.left - b.left}px,${a.top - b.top}px)`
  logo.animate([
    { transformOrigin: '0 0', transform: offset(from.logo, targetLogo) + ` scale(${from.logo.width / targetLogo.width})` },
    { transformOrigin: '0 0', transform: 'none' },
  ], timing)

  // Only the outline changes width. Icons and lettering keep their proportions.
  const path = [
    { transform: offset(from.bounds, to), width: from.bounds.width + 'px' },
    { transform: 'none', width: to.width + 'px' },
  ]
  const shell = bar.animate(path, timing)
  const old = from.bar.cloneNode(true) as HTMLFormElement
  old.inert = true
  old.setAttribute('aria-hidden', 'true')
  old.classList.add('departing-bar')
  bar.after(old)
  old.animate(path, timing)
  old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 155, fill: 'forwards' })
  for (const control of bar.children) {
    control.animate([
      { opacity: 0, transform: 'translateX(-6px) scale(.95)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 220, delay: 105, fill: 'backwards', easing: 'ease-out' })
  }
  const settle = () => {
    old.remove()
    screen.classList.remove('switching-search')
    bar.dispatchEvent(new Event('search-layout-settled', { bubbles: true }))
  }
  shell.onfinish = shell.oncancel = settle
}
