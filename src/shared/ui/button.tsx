import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../lib/utils'

const buttonVariants = cva('inline-flex items-center justify-center rounded-[14px] px-4 py-2.5 text-sm font-extrabold border-2 border-[var(--brand-ink)] border-b-[3px] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-accent)] disabled:cursor-not-allowed disabled:opacity-50 active:translate-y-[3px] active:border-b-2', {
  variants: {
    variant: {
      default: 'bg-[var(--brand-accent)] text-white hover:brightness-110',
      outline: 'bg-white text-[var(--brand-navy)] hover:bg-[var(--brand-background)]',
    },
  },
  defaultVariants: { variant: 'default' },
})

export function Button({ className, variant, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button className={cn(buttonVariants({ variant }), className)} {...props} />
}
