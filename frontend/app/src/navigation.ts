import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

export function useLocation() {
  return useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search)
}

export function navigate(href: string, replace = false) {
  if (href === window.location.pathname + window.location.search) return
  if (replace) history.replaceState(null, '', href)
  else history.pushState(null, '', href)
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

export function safeReturn(value: string | null, fallback: string) {
  return value && /^\/search(?:\?|$)/.test(value) ? value : fallback
}
