import { Button, Input } from './components/controls'
import { useState, type FormEvent } from 'react'
import { Link } from './Link'
import { navigate, useLocation } from './navigation'
import { Reader } from './reader'
import { Home } from './search'
import { readStore, writeStore } from './storage'
import { Notice } from './ui'
import { PublishedPage } from './published-page'
import { Content } from './staff-content'
import './sign-in.css'
import { Contours } from './contours'
import { DotGrid } from './dot-grid'

const sessionKey = 'arxiv-staff-demo'

function SignIn({ onSignIn }: { onSignIn: () => void }) {
  const [error, setError] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('email') !== 'staff@example.com' || form.get('password') !== 'demo') {
      setError(true)
      return
    }
    onSignIn()
    if (window.location.pathname === '/staff/sign-in') navigate('/staff', true)
  }
  return <main className="sign-in">
    <Link className="brand" href="/">Folio</Link>
    <form className="panel sign-in-form" onSubmit={submit}>
      <h1>Staff sign in</h1><p>Use the demo account to manage pages.</p>
      <label>Work email<Input type="email" name="email" autoComplete="username" placeholder="staff@example.com" required /></label>
      <label>Password<Input type="password" name="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
      {error && <Notice error>Use the demo credentials shown below.</Notice>}
      <Button>Sign in</Button>
      <p className="hint">Demo only. Use staff@example.com and the password demo. The session stays in this browser.</p>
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
  const [signedIn, setSignedIn] = useState(() => readStore(sessionKey, false, true))
  const signIn = () => { writeStore(sessionKey, true, true); setSignedIn(true) }
  const signOut = () => { writeStore(sessionKey, false, true); setSignedIn(false); navigate('/') }
  const editor = path.match(/^\/staff\/pages\/([\w-]+)$/)
  if (editor || ['/staff', '/staff/sign-in', '/staff/import'].includes(path)) {
    return signedIn ? <Content key={path} id={editor?.[1]} importing={path === '/staff/import'} signOut={signOut} /> : <SignIn onSignIn={signIn} />
  }
  const page = path.match(/^\/page\/([\w-]+)$/)
  if (page) return <PublishedPage key={page[1]} id={page[1]} back={params.get('back')} staff={signedIn} />
  if (path === '/') return <Home staff={signedIn} signOut={signOut} />
  if (path === '/search') return <Home key={location} initialSearch={location} staff={signedIn} signOut={signOut} />
  const paper = path.match(/^\/paper\/([\w.-]+)$/)
  if (paper) return <Reader id={paper[1]} key={paper[1]} params={params} />
  return <main className="empty"><h1>Page not found</h1><Button asChild variant="outline"><Link href="/">Back to search</Link></Button></main>
}

export default App
