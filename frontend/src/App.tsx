import { Button, Input } from './components/controls'
import { useEffect, useLayoutEffect, useState, type FormEvent } from 'react'
import { Link } from './components/Link'
import { navigate, restoreListScroll, useLocation } from './lib/navigation'
import { Reader } from './features/papers/reader'
import { Home } from './features/search/search'
import { getApi, writeApi, type Session } from './lib/api'
import { Notice } from './components/ui'

import { Content } from './features/staff/staff-content'
import './features/staff/sign-in.css'
import { Contours } from './components/contours'
import { DotGrid } from './components/dot-grid'



function SignIn({ onSignIn }: { onSignIn: (username: string | null) => void }) {
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const session = await writeApi<Session>('/auth/login', 'POST', Object.fromEntries(form))
      onSignIn(session.username)
    } catch (err) { setError((err as Error).message); return }
    if (window.location.pathname === '/staff/sign-in') navigate('/staff', true)
  }
  return <main className="sign-in">
    <Link className="brand" href="/">Folio</Link>
    <form className="panel sign-in-form" onSubmit={submit}>
      <h1>Staff sign in</h1><p>Use the credentials provided by your administrator.</p>
      <label>Username<Input type="text" name="username" autoComplete="username" placeholder="Username" required /></label>
      <label>Password<Input type="password" name="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
      {error && <Notice error>{error}</Notice>}
      <Button>Sign in</Button>
    </form>
    <Link href="/">Back to search</Link>
  </main>
}

function App() {
  const location = useLocation()
  const { pathname: path, searchParams: params } = new URL(location, window.location.origin)
  return <>
    <DotGrid />
    <Contours path={path} />
    <div className="app-content"><Routes path={path} location={location} params={params} /></div>
  </>
}

function Routes({ path, location, params }: { path: string; location: string; params: URLSearchParams }) {
  // Retain only the search that opened this reader, never preload a deep link.
  const paper = path.match(/^\/paper\/([\w.-]+)$/)
  const [lastSearch, setLastSearch] = useState<string>()
  const search = path === '/search' ? location
    : paper && history.state?.from === lastSearch ? lastSearch : undefined
  if (search !== lastSearch) setLastSearch(search)
  useLayoutEffect(() => {
    if (path === '/search') restoreListScroll()
  }, [path])

  const [username, setUsername] = useState<string | null>()
  useEffect(() => {
    const controller = new AbortController()
    const expire = () => setUsername(null)
    window.addEventListener('session-expired', expire)
    getApi<Session>('/auth/session', controller.signal)
      .then(session => setUsername(session.authenticated ? session.username : null))
      .catch(() => { if (!controller.signal.aborted) expire() })
    return () => { controller.abort(); window.removeEventListener('session-expired', expire) }
  }, [])
  const signOut = async () => {
    try { await writeApi('/auth/logout', 'POST'); setUsername(null); navigate('/') }
    catch (err) { window.alert((err as Error).message) }
  }
  if (username === undefined && path.startsWith('/staff')) return <main role="status">Checking session…</main>
  const editor = path.match(/^\/staff\/pages\/([\w-]+)$/)
  if (editor || ['/staff', '/staff/sign-in', '/staff/import'].includes(path)) {
    return username ? <Content username={username} key={editor || path === '/staff/import' ? location : 'desk'} id={editor?.[1]} importing={path === '/staff/import'} signOut={signOut} /> : <SignIn onSignIn={setUsername} />
  }
  if (path === '/' || search || paper) {
    return <>
      {(!paper || search) && <div className={paper ? 'parked-search' : undefined} inert={!!paper}>
        <Home search={search} staff={!!username} signOut={signOut} />
      </div>}
      {paper && <Reader id={paper[1]} key={paper[1]} params={params} />}
    </>
  }
  return <main className="empty"><h1>Page not found</h1><Button asChild variant="outline"><Link href="/">Back to search</Link></Button></main>
}

export default App
