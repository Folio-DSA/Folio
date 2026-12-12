import { useState, type FormEvent } from 'react'
import { Link } from './Link'
import { navigate, useLocation } from './navigation'
import { Reader } from './reader'
import { Home, Results } from './search'
import { readStore, writeStore } from './storage'
import { Notice } from './ui'
import { StaffFrame } from './staff-frame'
import { Overview } from './staff-overview'
import { Content } from './staff-content'
import { Accounts } from './staff-accounts'
import './sign-in.css'
import { SearchDebug } from './debug'

const sessionKey = 'arxiv-staff-demo'
const staffPaths = ['/staff', '/staff/search', '/staff/overview', '/staff/content', '/staff/accounts', '/staff/debug']

function SignIn({ onSignIn, next }: { onSignIn: () => void; next: string }) {
  const [error, setError] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('email') !== 'staff@example.com' || form.get('password') !== 'demo') {
      setError(true)
      return
    }
    onSignIn()
    navigate(next, true)
  }
  return <main className="sign-in">
    <Link className="brand" href="/">Folio</Link>
    <form className="panel sign-in-form" onSubmit={submit}>
      <h1>Staff sign in</h1><p>Use the demo account to access the search workspace.</p>
      <label>Work email<input type="email" name="email" autoComplete="username" placeholder="staff@example.com" required /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
      {error && <Notice error>Use the demo credentials shown below.</Notice>}
      <button>Sign in</button>
      <p className="hint">Demo only. Use staff@example.com and the password demo. The session stays in this browser.</p>
    </form>
    <Link href="/">Back to search</Link>
  </main>
}

function App() {
  const location = useLocation()
  const { pathname: path, searchParams: params } = new URL(location, window.location.origin)
  const [signedIn, setSignedIn] = useState(() => readStore(sessionKey, false, true))
  const staff = path === '/staff' || path.startsWith('/staff/')
  const signIn = () => { writeStore(sessionKey, true, true); setSignedIn(true) }
  const signOut = () => { writeStore(sessionKey, false, true); setSignedIn(false); navigate('/') }
  if (path === '/staff/sign-in' || staff && !signedIn) {
    const next = staffPaths.includes(path) || /^\/staff\/paper\/[\w.%-]+$/.test(path) ? location : '/staff'
    return <SignIn onSignIn={signIn} next={next} />
  }
  if (path === '/' || path === '/staff') return <Home staff={staff} signOut={signOut} />
  if (path === '/search' || path === '/staff/search') return <Results location={location} staff={staff} />
  const paper = path.match(/^(?:\/staff)?\/paper\/([\w.-]+)$/)
  if (paper) return <Reader id={paper[1]} key={paper[1]} params={params} staff={staff} />
  if (path === '/staff/overview') return <StaffFrame path={path} signOut={signOut} title="Overview" description="Monitor query performance, index coverage, and integrity."><Overview /></StaffFrame>
  if (path === '/staff/content') return <StaffFrame path={path} signOut={signOut} title="Content" description="Manage public content and add papers to search."><Content /></StaffFrame>
  if (path === '/staff/accounts') return <StaffFrame path={path} signOut={signOut} title="Accounts" description="Manage staff access and invitations."><Accounts /></StaffFrame>
  if (path === '/staff/debug') return <StaffFrame path={path} signOut={signOut} title="Search Debug" description="Trace a query and inspect how its terms are stored."><SearchDebug key={location} params={params} /></StaffFrame>
  return <main className="empty"><h1>Page not found</h1><Link className="button" href="/">Back to search</Link></main>
}

export default App
