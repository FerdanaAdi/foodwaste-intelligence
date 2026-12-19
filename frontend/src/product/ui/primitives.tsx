import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { AlertTriangle, CheckCircle2, Info, Loader2, Lock, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const BUTTON: Record<Variant, string> = {
  primary: 'bg-fx-accent text-white hover:bg-fx-accent-hover border-transparent',
  secondary: 'bg-fx-surface text-fx-ink border-fx-line2 hover:bg-fx-sunken',
  ghost: 'bg-transparent text-fx-ink2 border-transparent hover:bg-fx-sunken',
  danger: 'bg-fx-danger text-white border-transparent hover:opacity-90',
};
const BUTTON_BASE = 'inline-flex items-center justify-center gap-2 rounded-md border px-3.5 min-h-11 sm:min-h-9 text-[13px] font-medium no-underline transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer';

export function Button({ variant = 'secondary', className, busy, children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return <button type="button" {...rest} aria-busy={busy || undefined} disabled={rest.disabled || busy}
    className={cn(BUTTON_BASE, BUTTON[variant], className)}>
    {busy && <Loader2 aria-hidden size={14} className="animate-spin" />}{children}
  </button>;
}
export function ButtonLink({ variant = 'secondary', className, ...rest }: LinkProps & { variant?: Variant }) {
  return <Link {...rest} className={cn(BUTTON_BASE, BUTTON[variant], variant === 'primary' && 'text-white hover:text-white', className)} />;
}

type Tone = 'neutral' | 'accent' | 'warn' | 'danger' | 'held';
const TONE: Record<Tone, string> = {
  neutral: 'bg-fx-sunken text-fx-ink2 border-fx-line',
  accent: 'bg-fx-accent-soft text-fx-accent border-transparent',
  warn: 'bg-fx-warn-soft text-fx-warn border-fx-warn-line',
  danger: 'bg-fx-danger-soft text-fx-danger border-fx-danger-line',
  held: 'bg-fx-held-soft text-fx-held border-transparent',
};
/** Status chip. The label is always text; the optional icon is decorative. */
export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-px text-xs font-medium whitespace-nowrap', TONE[tone], className)}>
    {tone === 'held' && <Lock aria-hidden size={11} />}{children}
  </span>;
}

type NoticeTone = 'info' | 'warn' | 'danger' | 'success';
const NOTICE: Record<NoticeTone, { box: string; icon: ReactNode; role: 'status' | 'alert' }> = {
  info: { box: 'bg-fx-sunken border-fx-line text-fx-ink2', icon: <Info aria-hidden size={16} />, role: 'status' },
  warn: { box: 'bg-fx-warn-soft border-fx-warn-line text-fx-warn', icon: <AlertTriangle aria-hidden size={16} />, role: 'status' },
  danger: { box: 'bg-fx-danger-soft border-fx-danger-line text-fx-danger', icon: <XCircle aria-hidden size={16} />, role: 'alert' },
  success: { box: 'bg-fx-accent-soft border-transparent text-fx-accent', icon: <CheckCircle2 aria-hidden size={16} />, role: 'status' },
};
export function Notice({ tone = 'info', title, children, className }: { tone?: NoticeTone; title?: string; children?: ReactNode; className?: string }) {
  const n = NOTICE[tone];
  return <div role={n.role} className={cn('flex gap-2.5 rounded-md border px-3 py-2.5 text-[13px]', n.box, className)}>
    <span className="mt-0.5 flex-none">{n.icon}</span>
    <div className="min-w-0">{title && <p className="font-semibold">{title}</p>}{children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}</div>
  </div>;
}

/** An empty state always says why it is empty and what to do next (Stripe pattern). */
export function EmptyState({ title, why, action }: { title: string; why: string; action?: ReactNode }) {
  return <div className="rounded-md border border-dashed border-fx-line2 px-4 py-8 text-center">
    <p className="font-semibold">{title}</p>
    <p className="mx-auto mt-1 max-w-md text-[13px] text-fx-ink3">{why}</p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>;
}

export function Loading({ label }: { label: string }) {
  return <p role="status" className="flex items-center gap-2 py-6 text-[13px] text-fx-ink3"><Loader2 aria-hidden size={15} className="animate-spin" />{label}</p>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
    <div className="min-w-0 max-w-2xl">
      <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.01em]">{title}</h1>
      {description && <p className="mt-1 text-[13.5px] text-fx-ink2">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>;
}

export function Section({ title, description, actions, children, className, id }:
  { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const heading = id ? `${id}-h` : undefined;
  return <section aria-labelledby={heading} className={cn('py-5 border-t border-fx-line first:border-t-0 first:pt-0', className)}>
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <div><h2 id={heading} className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="text-[13px] text-fx-ink3">{description}</p>}</div>
      {actions}
    </div>
    {children}
  </section>;
}

/** Labelled form field with hint and error wired for assistive technology. */
export function Field({ id, label, hint, error, children }:
  { id: string; label: string; hint?: string; error?: string; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined;
  return <div className="space-y-1">
    <label htmlFor={id} className="block text-[13px]">{label}</label>
    {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
    {hint && <p id={`${id}-hint`} className="text-xs text-fx-ink3">{hint}</p>}
    {error && <p id={`${id}-err`} className="text-xs font-medium text-fx-danger">{error}</p>}
  </div>;
}

/** Definition rows for a record: quiet labels left, values right. */
export function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return <dl className="divide-y divide-fx-line text-[13px]">
    {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[minmax(0,9rem)_1fr] gap-3 py-2"><dt className="text-fx-ink3">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
  </dl>;
}
