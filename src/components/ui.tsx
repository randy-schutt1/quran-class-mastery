'use client';

import { Award, ChevronDown, CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import Link from 'next/link';
import { Children, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { STAGE_LABEL, type Stage } from '@/domain/mastery';
import type { ContentStatus } from '@/domain/types';

// Small accessible building blocks. Every control is at least 44px tall,
// labelled, and usable from the keyboard.

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-emerald text-on-emerald hover:bg-emerald-strong border border-transparent',
  secondary: 'bg-surface text-ink border border-line hover:border-ink-soft',
  quiet: 'bg-transparent text-emerald-strong border border-transparent hover:bg-emerald-wash',
  danger: 'bg-surface text-danger border border-danger hover:bg-danger-wash',
};

const BASE = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 text-[0.95rem] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55';

export function Button({ variant = 'secondary', className = '', busy = false, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined} className={`${BASE} ${VARIANT[variant]} ${className}`}>
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'secondary', className = '', children, ...rest }: { href: string; variant?: Variant; className?: string; children: ReactNode; 'aria-label'?: string }) {
  return (
    <Link href={href} {...rest} className={`${BASE} ${VARIANT[variant]} ${className}`}>
      {children}
    </Link>
  );
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-soft hover:bg-surface-2 hover:text-ink disabled:opacity-50 ${className}`}>
      {children}
    </button>
  );
}

export function Panel({ children, className = '', as: Tag = 'section', ...rest }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' | 'li'; 'aria-labelledby'?: string; 'aria-label'?: string; id?: string }) {
  return (
    <Tag {...rest} className={`rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5 ${className}`}>
      {children}
    </Tag>
  );
}

const TONE = {
  info: { box: 'border-line bg-surface-2 text-ink', Icon: Info, role: 'status' as const },
  warn: { box: 'border-gold bg-gold-wash text-ink', Icon: TriangleAlert, role: 'status' as const },
  error: { box: 'border-danger bg-danger-wash text-ink', Icon: CircleAlert, role: 'alert' as const },
  good: { box: 'border-emerald bg-emerald-wash text-ink', Icon: CircleCheck, role: 'status' as const },
  milestone: { box: 'border-gold bg-gold-wash text-ink', Icon: Award, role: 'status' as const },
};

export function Notice({ tone = 'info', title, children, action, className = '' }: { tone?: keyof typeof TONE; title?: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  const t = TONE[tone];
  return (
    <div role={t.role} className={`flex gap-3 rounded-[var(--radius-control)] border px-3.5 py-3 text-sm ${t.box} ${className}`}>
      <t.Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {Children.toArray(children).length > 0 ? <div className={title ? 'mt-0.5' : ''}>{children}</div> : null}
        {action ? <div className="mt-2.5 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line px-5 py-8 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children ? <p className="mx-auto mt-2 max-w-prose text-sm text-ink-soft">{children}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function PageTitle({ title, lead, action }: { title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[1.7rem] font-bold">{title}</h1>
        {lead ? <p className="mt-1 max-w-prose text-sm text-ink-soft">{lead}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
    </header>
  );
}

export function Loading({ label = 'Loading your study data' }: { label?: string }) {
  return (
    <p role="status" className="py-16 text-center text-sm text-ink-soft">
      {label}…
    </p>
  );
}

/** Native dialog with focus handling, Escape to close and a labelled title. */
export function Dialog({ open, onClose, title, children, footer, wide = false, sheet = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; sheet?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`m-auto max-w-none rounded-[var(--radius-card)] border border-line bg-surface p-0 ${sheet ? 'max-sm:mb-0 max-sm:rounded-b-none' : ''}`}
      style={{ width: `min(100vw - 1.5rem, ${wide ? '46rem' : '30rem'})`, maxHeight: 'min(100dvh - 1.5rem, 52rem)' }}
    >
      {open ? (
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line py-2 pl-5 pr-2">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <IconButton label="Close" onClick={onClose}>
              <X aria-hidden className="h-5 w-5" />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (ids: { id: string; describedBy?: string }) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="mt-0.5 text-sm text-ink-soft">
          {hint}
        </p>
      ) : null}
      <div className="mt-1.5">{children({ id, describedBy })}</div>
      {error ? (
        <p id={errId} role="alert" className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass = 'block min-h-11 w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 text-base text-ink placeholder:text-ink-soft/80';

/** Single-choice group rendered as radio buttons styled as segments. */
export function Segmented<T extends string | number>({ legend, value, options, onChange, hideLegend = false, columns }: { legend: string; value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void; hideLegend?: boolean; columns?: number }) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'mb-1.5 text-sm font-semibold'}>{legend}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns ?? Math.min(options.length, 3)}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label key={String(o.value)} className={`flex min-h-11 cursor-pointer flex-col justify-center rounded-[var(--radius-control)] border px-3 py-2 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] ${checked ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line bg-surface hover:border-ink-soft'}`}>
              <input type="radio" name={name} className="sr-only" checked={checked} onChange={() => onChange(o.value)} />
              <span>{o.label}</span>
              {o.hint ? <span className="mt-0.5 text-xs font-normal text-ink-soft">{o.hint}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled = false }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-semibold">
          {label}
        </label>
        {hint ? <p className="mt-0.5 text-sm text-ink-soft">{hint}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-11 w-[3.25rem] shrink-0 items-center rounded-full disabled:opacity-50`}
      >
        <span aria-hidden className={`absolute inset-x-0 top-1/2 h-7 -translate-y-1/2 rounded-full border ${checked ? 'border-emerald bg-emerald' : 'border-ink-soft bg-surface-2'}`} />
        <span aria-hidden className={`relative ml-1 h-5 w-5 rounded-full transition-transform ${checked ? 'translate-x-6 bg-on-emerald' : 'bg-ink-soft'}`} />
      </button>
    </div>
  );
}

/** Progress ring with a text equivalent. `value` and `max` are real counts. */
export function Ring({ value, max, size = 92, label, children }: { value: number; max: number; size?: number; label: string; children?: ReactNode }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const frac = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={frac >= 1 ? 'var(--gold)' : 'var(--emerald)'} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">{children}</div>
    </div>
  );
}

export function Bar({ value, max, label, tone = 'emerald' }: { value: number; max: number; label: string; tone?: 'emerald' | 'gold' | 'soft' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const fill = tone === 'gold' ? 'bg-gold' : tone === 'soft' ? 'bg-ink-soft' : 'bg-emerald';
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label} className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

const STAGE_STYLE: Record<Stage, string> = {
  new: 'border-line text-ink-soft',
  met: 'border-dashed border-ink-soft text-ink-soft',
  learning: 'border-ink-soft text-ink',
  strengthening: 'border-emerald text-emerald-strong',
  maintaining: 'border-gold bg-gold-wash text-ink',
  refresh: 'border-danger text-danger',
};

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${STAGE_STYLE[stage]}`}>{STAGE_LABEL[stage]}</span>;
}

export const STATUS_LABEL: Record<ContentStatus, string> = {
  'source-provided': 'From the pack',
  'source-checked': 'Checked against source',
  'needs-review': 'Needs review',
  rejected: 'Rejected',
};

export function StatusBadge({ status }: { status: ContentStatus }) {
  const style = status === 'source-checked' ? 'border-emerald text-emerald-strong' : status === 'needs-review' ? 'border-gold bg-gold-wash text-ink' : status === 'rejected' ? 'border-danger text-danger' : 'border-line text-ink-soft';
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${style}`}>{STATUS_LABEL[status]}</span>;
}

/**
 * A section that is folded away until asked for: detail that is worth having
 * and not worth reading every day. A native disclosure, so it opens with a tap,
 * Enter or Space, a screen reader announces whether it is open, and "find in
 * page" opens it. Its title is a heading, so it is in the page's outline whether
 * open or not.
 */
export function Disclosure({ id, title, hint, children, className = '' }: { id: string; title: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={`group rounded-[var(--radius-card)] border border-line bg-surface ${className}`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-[var(--radius-card)] px-4 py-2.5 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
          {hint ? <span className="block text-sm text-ink-soft">{hint}</span> : null}
        </span>
        <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-ink-soft transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="border-t border-line px-4 pb-4 pt-3 sm:px-5 sm:pb-5">{children}</div>
    </details>
  );
}

export function Stat({ value, label, note }: { value: ReactNode; label: string; note?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-sm font-medium">{label}</p>
      {note ? <p className="mt-0.5 text-xs text-ink-soft">{note}</p> : null}
    </div>
  );
}

export function percent(rate: number | null): string {
  return rate === null ? 'Not tested yet' : `${Math.round(rate * 100)}%`;
}
