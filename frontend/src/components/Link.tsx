import type { ComponentProps } from 'react'
import { navigate } from '../lib/navigation'

export function Link({ href, onClick, back, ...props }: ComponentProps<'a'> & { back?: boolean }) {
  return <a {...props} href={href} onClick={event => {
    onClick?.(event)
    if (event.defaultPrevented || !href?.startsWith('/') || href.startsWith('//') || props.target ||
      event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    if (back && history.state?.from === href) history.back()
    else navigate(href)
  }} />
}
