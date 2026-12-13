import { ChevronDown } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import type { ComponentProps } from 'react'

type ButtonVariant = 'default' | 'outline' | 'ghost' | 'destructive'

export function Button({ variant = 'default', size = 'default', asChild, ...props }: ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: 'default' | 'icon'
  asChild?: boolean
}) {
  const Component = asChild ? Slot : 'button'
  return <Component data-slot="button" data-variant={variant} data-size={size} {...props} />
}

export function Input(props: ComponentProps<'input'>) {
  return <input data-slot="input" {...props} />
}

export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" {...props} />
}

export function NativeSelect(props: ComponentProps<'select'>) {
  const select = <select data-slot="native-select" {...props} />
  if (props.multiple || (props.size ?? 1) > 1) return select
  return <span className="select-field">
    {select}
    <ChevronDown size={16} aria-hidden="true" />
  </span>
}

export function Badge(props: ComponentProps<'span'>) {
  return <span data-slot="badge" {...props} />
}
