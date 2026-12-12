import type { ReactNode } from 'react'
import { Link } from './Link'
import './staff.css'

const destinations = [['Overview', '/staff/overview'], ['Content', '/staff/content'], ['Accounts', '/staff/accounts'], ['Search Debug', '/staff/debug']]

export function StaffFrame({ path, signOut, title, description, children }: {
  path: string; signOut: () => void; title: string; description: string; children: ReactNode
}) {
  return <div className="workspace">
    <header className="staff-nav">
      <Link className="staff-brand" href="/staff">Folio</Link>
      <nav aria-label="Staff destinations">{destinations.map(([name, href]) =>
        <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{name}</Link>)}</nav>
      <button className="quiet staff-signout" onClick={signOut}>Sign out</button>
    </header>
    <main className="workspace-main">
      <header className="workspace-heading">
        <div><h1>{title}</h1><p>{description}</p></div>
        <span className="status-label">Demo workspace</span>
      </header>
      {children}
    </main>
  </div>
}

export function Panel({ title, subtitle, children, className = '' }: { title: string; subtitle?: string; children: ReactNode; className?: string }) {
  return <section className={'panel staff-panel ' + className}><h2>{title}</h2>{subtitle && <p className="hint">{subtitle}</p>}{children}</section>
}

export function Bars({ rows, max, palette = 'blue', highlight }: {
  rows: [string, number][]; max: number; palette?: 'blue' | 'mint' | 'gray'; highlight?: string
}) {
  return <ul className="bar-list">{rows.map(([label, value]) => <li key={label}>
    <div className="row between"><span>{label}</span><strong>{value}</strong></div>
    <span className="bar-track" aria-hidden="true"><span className={label === highlight ? 'mint' : palette} style={{ width: 100 * value / max + '%' }} /></span>
  </li>)}</ul>
}

export function KeyValues({ values }: { values: [string, string | number][] }) {
  return <dl className="key-values">{values.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
}

export function Integrity({ checked = true }: { checked?: boolean }) {
  return <ul className="integrity-list">
    <li><div><strong>Forward and inverted indexes</strong><p className="hint">Token frequencies and positions agree</p></div><span className="status-label success">{checked ? 'Pass' : 'Ready'}</span></li>
    <li><div><strong>Barrel and plain stores</strong><p className="hint">Posting lists match in the demo</p></div><span className="status-label success">{checked ? 'Pass' : 'Ready'}</span></li>
  </ul>
}
