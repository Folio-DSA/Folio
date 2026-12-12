import { CircleAlert } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import { useRef, type ReactNode } from 'react'
import { Button } from './components/controls'

const icons = {
  search: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  meaning: 'M8 11l8-5M8 13l8 5M7 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm14-7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm0 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  arrow: 'M4 12h15m-7-7 7 7-7 7',
  back: 'M20 12H5m7 7-7-7 7-7',
  filter: 'M4 5h16l-6 7v5l-4 2v-7L4 5Z',
  close: 'm6 6 12 12M18 6 6 18',
  chevron: 'm6 9 6 6 6-6',
  external: 'M13 4h7v7m0-7-9 9m-1-7H5v14h14v-5',
  bookmark: 'M6 4h12v16l-6-4-6 4V4Z',
  cite: 'M5 10h5v6H4v-5c0-3 2-5 4-6m7 5h5v6h-6v-5c0-3 2-5 4-6',
  file: 'M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6',
  subject: 'M4 8h7l2 3h7v9H4V8Zm2-4h12v4',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12 4 4L19 6',
}

export function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>
}

export function Modal({ title, children, onClose, open, drawer = false, className = '' }: {
  title: string; className?: string; children: ReactNode; onClose: () => void; open: boolean; drawer?: boolean
}) {
  const trigger = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const slot = drawer ? 'sheet' : 'dialog'
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="modal-overlay" data-slot={slot + '-overlay'} />
      <Dialog.Content className={['modal', drawer && 'drawer', className].filter(Boolean).join(' ')} data-slot={slot + '-content'}
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
          event.preventDefault()
          heading.current?.focus()
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
        }}>
        <div className="modal-inner">
          <header className="row between">
            <Dialog.Title ref={heading} tabIndex={-1}>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Close"><Icon name="close" /></Button>
            </Dialog.Close>
          </header>
          {children}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>
    {error && <CircleAlert size={18} aria-hidden="true" />}<div>{children}</div>
  </div>
}
