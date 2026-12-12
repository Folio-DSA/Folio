import { useState } from 'react'
import { readStore, writeStore } from './storage'
import { Icon, Modal, Notice } from './ui'
import './accounts.css'

const formText = (form: FormData, key: string) => String(form.get(key) || '').trim()

type Member = { name: string; email: string; role: string; status: 'Active' | 'Invited' | 'Disabled' }
const members: Member[] = [
  { name: 'Maya Patel', email: 'maya@example.com', role: 'Admin', status: 'Active' },
  { name: 'Jordan Lee', email: 'jordan@example.com', role: 'Editor', status: 'Active' },
  { name: 'Sam Rivera', email: 'sam@example.com', role: 'Editor', status: 'Invited' },
]
const roles = ['Admin', 'Editor', 'Viewer']

export function Accounts() {
  const [people, setPeople] = useState(() => readStore('arxiv-demo-staff', members, true))
  const [selected, setSelected] = useState('jordan@example.com')
  const [inviting, setInviting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [status, setStatus] = useState('')
  const [inviteError, setInviteError] = useState('')
  const member = people.find(item => item.email === selected) ?? people[0]
  function save(next: Member[]) {
    setPeople(next)
    writeStore('arxiv-demo-staff', next, true)
  }
  function update(changes: Partial<Member>) {
    save(people.map(item => item.email === member.email ? { ...item, ...changes } : item))
  }

  return <>
    <div className="account-actions row between"><span className="hint" role="status">{status}</span>
      <button onClick={() => { setInviteError(''); setInviting(true) }}><Icon name="plus" size={16} />Invite staff</button></div>
    <div className="account-layout">
      <section aria-label="Staff directory" className="staff-roster">
        <div className="row between"><h2>Staff directory</h2><span className="hint">{people.length} people</span></div>
        {people.map(person => <button type="button" key={person.email} className="roster-row" aria-pressed={member.email === person.email} onClick={() => { setSelected(person.email); setStatus('') }}>
          <span className="avatar" aria-hidden="true">{person.name.split(' ').slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>
          <span><strong>{person.name}</strong><small>{person.email}</small></span>
          <span className={'status-label ' + person.status.toLowerCase()}>{person.status}</span>
        </button>)}
      </section>
      <section className="account-detail" key={member.email}>
        <div><div className="row"><h2>{member.name}</h2><span className={'status-label ' + member.status.toLowerCase()}>{member.status}</span></div><p className="hint">{member.email}</p></div>
        <form className="account-section stack" onSubmit={event => { event.preventDefault(); update({ role: formText(new FormData(event.currentTarget), 'role') }); setStatus('Demo role saved.') }}>
          <h3>Workspace access</h3><div className="row">
            <label>Role<select name="role" defaultValue={member.role}>{roles.map(role => <option key={role}>{role}</option>)}</select></label>
            <button>Save role</button></div>
        </form>
        <div className="account-section row between"><div><h3>{member.status === 'Disabled' ? 'Enable account' : 'Disable account'}</h3>
          <p className="hint">Changes apply only to this demo directory.</p></div>
          <button className={member.status === 'Disabled' ? '' : 'destructive'} onClick={() => {
            if (member.status === 'Disabled') { update({ status: 'Active' }); setStatus('Demo account enabled.') }
            else setConfirming(true)
          }}>{member.status === 'Disabled' ? 'Enable account' : 'Disable account'}</button>
        </div>
      </section>
    </div>
    {inviting && <Modal open title="Invite staff" onClose={() => setInviting(false)}>
      <form className="stack" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const email = formText(form, 'email').toLowerCase()
        if (people.some(person => person.email === email)) { setInviteError('This email is already in the demo directory.'); return }
        const name = email.split('@')[0].split(/[._-]/).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(' ') || email
        save([...people, { name, email, role: formText(form, 'role'), status: 'Invited' }])
        setSelected(email)
        setInviting(false)
        setStatus('Demo invitation recorded. No email was sent.')
      }}>
        <label>Work email<input type="email" name="email" placeholder="name@example.com" required /></label>
        <label>Role<select name="role" defaultValue="Editor">{roles.map(role => <option key={role}>{role}</option>)}</select></label>
        {inviteError && <Notice error>{inviteError}</Notice>}
        <div className="dialog-actions"><button type="button" className="quiet" onClick={() => setInviting(false)}>Cancel</button><button>Record demo invite</button></div>
      </form>
    </Modal>}
    {confirming && <Modal open title="Disable account" onClose={() => setConfirming(false)}>
      <p>Disable {member.email} in the demo workspace?</p>
      <div className="dialog-actions"><button className="quiet" onClick={() => setConfirming(false)}>Cancel</button>
        <button className="destructive" onClick={() => { update({ status: 'Disabled' }); setConfirming(false); setStatus('Demo account disabled.') }}>Disable account</button></div>
    </Modal>}
  </>
}
