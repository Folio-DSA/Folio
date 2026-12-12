const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api'
export type Session = { authenticated: boolean; csrf: string; username: string | null; admin: boolean }

export async function getApi<T>(path: string, signal?: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(base + path, { credentials: 'same-origin', signal, ...init })
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('session-expired'))
    const body = await response.json().catch(() => null)
    const message = body?.detail ?? (body && Object.values(body).flat().join(' '))
    throw Error(message || (response.status === 404 ? 'That record was not found.' : 'The request failed. Please try again.'))
  }
  return response.json()
}

export async function writeApi<T>(path: string, method: string, data?: unknown, retryKey?: string): Promise<T> {
  const { csrf } = await getApi<Session>('/auth/session')
  const headers = new Headers({ 'X-CSRFToken': csrf })
  if (retryKey) headers.set('Idempotency-Key', retryKey)
  if (!(data instanceof FormData)) headers.set('Content-Type', 'application/json')
  return getApi<T>(path, undefined, { method, headers, body: data instanceof FormData ? data : JSON.stringify(data ?? {}) })
}
