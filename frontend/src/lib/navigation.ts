import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

export function useLocation() {
  return useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search)
}

export function navigate(href: string, replace = false) {
  const from = window.location.pathname + window.location.search
  if (href === from) return
  if (replace) history.replaceState({ ...history.state, scrollY: 0 }, '', href)
  else {
    history.replaceState({ ...history.state, scrollY: window.scrollY }, '')
    history.pushState({ from }, '', href)
  }
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

export function safeReturn(value: string | null, fallback: string) {
  return value && /^\/search(?:\?|$)/.test(value) ? value : fallback
}

// Browsers may try to restore scroll before the asynchronous list has height.
export function restoreListScroll() {
  const y = history.state?.scrollY
  if (typeof y !== 'number') return
  window.scrollTo({ top: y, behavior: 'instant' })
}
