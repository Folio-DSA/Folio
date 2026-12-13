import { Button, Input } from './components/controls'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from './components/Link'
import { navigate, useLocation } from './lib/navigation'
import { Reader } from './features/papers/reader'
import { Home } from './features/search/search'
import { getApi, writeApi, type Session } from './lib/api'
import { Notice } from './components/ui'

import { Content } from './features/staff/staff-content'
import './features/staff/sign-in.css'
import { Contours } from './components/contours'
import { DotGrid } from './components/dot-grid'



function SignIn({ onSignIn }: { onSignIn: () => void }) {
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await writeApi('/auth/login', 'POST', Object.fromEntries(form))
    } catch (err) { setError((err as Error).message); return }
    onSignIn()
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
  const [signedIn, setSignedIn] = useState<boolean>()
  useEffect(() => {
    const controller = new AbortController()
    const expire = () => setSignedIn(false)
    window.addEventListener('session-expired', expire)
    getApi<Session>('/auth/session', controller.signal)
      .then(session => setSignedIn(session.authenticated))
      .catch(() => { if (!controller.signal.aborted) expire() })
    return () => { controller.abort(); window.removeEventListener('session-expired', expire) }
  }, [])
  const signIn = () => setSignedIn(true)
  const signOut = async () => {
    try { await writeApi('/auth/logout', 'POST'); setSignedIn(false); navigate('/') }
    catch (err) { window.alert((err as Error).message) }
  }
  if (signedIn === undefined && path.startsWith('/staff')) return <main role="status">Checking session…</main>
  const editor = path.match(/^\/staff\/pages\/([\w-]+)$/)
  if (editor || ['/staff', '/staff/sign-in', '/staff/import'].includes(path)) {
    return signedIn ? <Content key={location} id={editor?.[1]} importing={path === '/staff/import'} signOut={signOut} /> : <SignIn onSignIn={signIn} />
  }
  if (path === '/') return <Home staff={!!signedIn} signOut={signOut} />
  if (path === '/search') return <Home key={location} initialSearch={location} staff={!!signedIn} signOut={signOut} />
  const paper = path.match(/^\/paper\/([\w.-]+)$/)
  if (paper) return <Reader id={paper[1]} key={paper[1]} params={params} />
  return <main className="empty"><h1>Page not found</h1><Button asChild variant="outline"><Link href="/">Back to search</Link></Button></main>
}

export default App
