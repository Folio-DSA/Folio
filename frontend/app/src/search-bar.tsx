import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Input } from './components/controls'
import { Tooltip } from './components/tooltip'
import { getApi, type Mode } from './data'
import { Icon } from './ui'

type BarProps = { value: string; onValue: (value: string) => void } & (
  | { staff: true }
  | { staff?: false; query?: string; mode: Mode; onMode: (mode: Mode) => void; onSubmit: (query: string) => void }
)

export function SearchBar(props: BarProps) {
  const { value, onValue } = props
  const query = props.staff ? '' : props.query
  const mode = props.staff ? 'keyword' : props.mode
  const bar = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => connectBars(bar.current!), [])

  const [matches, setMatches] = useState<{ prefix: string; items: string[] }>()
  const [active, setActive] = useState(-1)
  const [listening, setListening] = useState(false)
  const suggestionsId = useId()
  const prefix = value.trimStart().replace(/\s+/g, ' ')
  const eligible = !props.staff && listening && prefix !== query && /\p{L}{2}$/u.test(prefix)
  const items = eligible && matches?.prefix === prefix ? matches.items : []
  const open = items.length > 0

  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const data = await getApi<{ suggestions: string[] }>('/suggest?' + new URLSearchParams({ prefix }), controller.signal)
        if (controller.signal.aborted) return
        const items = data.suggestions.filter(item => item.toLowerCase() !== prefix.toLowerCase())
        setMatches({prefix, items})
      } catch {
        // Suggestions are optional. Keep manual submission available offline.
        if (!controller.signal.aborted) setMatches(undefined)
      }
    }, 130)
    return () => { clearTimeout(timer); controller.abort() }
  }, [eligible, prefix])

  function dismiss() {
    setListening(false)
    setActive(-1)
  }

  function search(text: string) {
    dismiss()
    if (!props.staff) props.onSubmit(text)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    search(items[active] ?? value.trim())
  }
  return <form ref={bar} className="search-bar" data-staff={!!props.staff} role="search" onSubmit={submit}>
    {props.staff ? <Search className="index-icon" size={19} aria-hidden="true"/> : <>
    <div className="modes" data-mode={mode} role="group" aria-label="Search mode">
      <Tooltip content="Search by keyword">
        <Button variant="ghost" size="icon" type="button" aria-label="Keyword" aria-pressed={mode === 'keyword'} onClick={() => props.onMode('keyword')}><Icon name="search" size={21} /></Button>
      </Tooltip>
      <Tooltip content="Search by meaning">
        <Button variant="ghost" size="icon" type="button" aria-label="Meaning" aria-pressed={mode === 'semantic'} onClick={() => props.onMode('semantic')}><Icon name="meaning" size={21} /></Button>
      </Tooltip>
    </div>
    <span aria-hidden="true" className="mode-divider" />
    </>}
    <Input type={props.staff ? 'search' : 'text'} aria-label={props.staff ? 'Search index' : 'Search papers'}
      placeholder={props.staff ? 'Search titles, authors or arXiv IDs' : mode === 'keyword' ? 'Search papers' : 'Describe a topic'}
      value={value} autoComplete="off"
      {...(!props.staff && {
        role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': open,
        'aria-controls': open ? suggestionsId : undefined,
        'aria-activedescendant': items[active] ? suggestionsId + '-' + active : undefined,
      })}
      onChange={event => { onValue(event.target.value); setActive(-1); setListening(true) }}
      onFocus={() => setListening(true)} onBlur={dismiss}
      onKeyDown={event => {
        if (props.staff || event.nativeEvent.isComposing) return
        if (event.key === 'Escape') { dismiss(); return }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        setListening(true)
        if (!items.length) return
        const next = event.key === 'ArrowDown' ? (active + 1) % items.length : active <= 0 ? items.length - 1 : active - 1
        setActive(next)
        document.getElementById(suggestionsId + '-' + next)?.scrollIntoView({block: 'nearest'})
      }} />
    {!props.staff && <>
    {open && <ul id={suggestionsId} className="suggestions" role="listbox" aria-label="Search suggestions">
      {items.map((item, index) => <li key={item} id={suggestionsId + '-' + index} role="option"
        aria-selected={active === index} onMouseDown={event => event.preventDefault()}
        onClick={() => search(item)}>
        <Search size={16} aria-hidden="true"/>
        <span>{item.slice(0, prefix.length)}<strong>{item.slice(prefix.length)}</strong></span>
        <CornerDownLeft size={15} aria-hidden="true"/>
      </li>)}
    </ul>}
    <Button size="icon" className="search-submit" aria-label="Submit search" type="submit"><Icon name="arrow" size={21} /></Button>
    </>}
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
    const icon = control.classList.contains('index-icon')
    control.animate([
      { opacity: 0, transform: icon ? 'rotate(-35deg) scale(.65)' : 'translateX(-6px) scale(.95)' },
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
