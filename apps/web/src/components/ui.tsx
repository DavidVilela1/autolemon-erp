/**
 * @file Shared UI primitives (pt-PT, keyboard-first, accessible). See docs/DESIGN_SYSTEM.md.
 * @module web/components
 *
 * Rendering rule: all user/API data is rendered as React text children (auto-escaped). No
 * component in this app uses dangerouslySetInnerHTML (ESLint rule enforces it).
 */
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { ApiError } from '../api';

/** Page wrapper with title, purpose and short workflow instructions. */
export function Page({
  title,
  purpose,
  steps,
  actions,
  children,
}: {
  title: string;
  purpose: string;
  steps?: string[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="page-title" className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl">
          <h1 id="page-title" className="text-5xl font-bold tracking-[-0.03em] uppercase">
            {title}
          </h1>
          <p className="mt-2 text-ink-soft">{purpose}</p>
          {steps && (
            <ol className="mt-3 flex flex-wrap gap-2 text-sm text-ink-soft">
              {steps.map((s, i) => (
                <li key={s} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1">
                  <span className="inline-grid h-5 w-5 place-items-center rounded-full bg-ink font-mono text-xs text-white">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          )}
        </div>
        {actions && <div className="no-print flex gap-2">{actions}</div>}
      </header>
      <div className="title-rule" aria-hidden="true" />
      {children}
    </section>
  );
}

/** Card / panel. */
export function Panel({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`animate-rise rounded-lg border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(16,18,24,0.04)] ${className}`}>
      {title && <h2 className="mb-3 text-base font-semibold tracking-tight">{title}</h2>}
      {children}
    </div>
  );
}

/** Button with variants; disabled while busy. */
export function Button({
  children,
  variant = 'primary',
  type = 'button',
  onClick,
  disabled,
  small,
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  type?: 'button' | 'submit';
  onClick?: () => void;
  disabled?: boolean;
  small?: boolean;
}) {
  const v = {
    primary: 'bg-teal text-white border-teal hover:bg-teal-dark hover:shadow-[0_4px_14px_-4px_rgba(16,18,24,0.5)] hover:-translate-y-px',
    secondary: 'bg-surface text-ink border-line hover:border-ink hover:-translate-y-px hover:shadow-sm',
    danger: 'bg-danger text-white border-danger hover:opacity-90 hover:-translate-y-px',
    ghost: 'bg-transparent text-teal border-transparent hover:underline underline-offset-4',
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${v} ${small ? 'px-2 py-1 text-sm' : 'px-3 py-2'} inline-flex items-center justify-center gap-1.5 rounded-md border font-medium active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none`}
    >
      {children}
    </button>
  );
}

/** Labelled input field. */
export function Field({
  label,
  value,
  onChange,
  type = 'text',
  required,
  placeholder,
  autoFocus,
  hint,
  autoComplete,
  inputMode,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  hint?: string;
  autoComplete?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  maxLength?: number;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength ?? 200}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-line-strong bg-surface px-2.5 py-2 text-base hover:border-ink"
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <span id={`${id}-hint`} className="text-xs text-ink-soft">
          {hint}
        </span>
      )}
    </div>
  );
}

/** Labelled select. */
export function Select({
  label,
  value,
  onChange,
  options,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-line-strong bg-surface px-2.5 py-2 text-base hover:border-ink"
      >
        {!options.some((o) => o.value === '') && <option value="">— escolher —</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Scanner-friendly input: keyboard-wedge scanners type the code and press Enter. Submits on
 * Enter, strips CR/LF, clears and keeps focus for the next scan.
 */
export function ScanInput({ label, onScan, autoFocus = true }: { label: string; onScan: (code: string) => void; autoFocus?: boolean }) {
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        ref={ref}
        value={v}
        autoFocus={autoFocus}
        autoComplete="off"
        maxLength={64}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const code = v.replace(/[\r\n]/g, '').trim();
            if (code) onScan(code);
            setV('');
            ref.current?.focus();
          }
        }}
        className="rounded border-2 border-teal bg-lemon-soft px-2 py-2 font-mono text-lg"
        placeholder="Ler código e Enter"
      />
    </div>
  );
}

/** Status message (role=status/alert for screen readers). Never claims success that did not happen. */
export function Notice({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: ReactNode }) {
  const cls = {
    error: 'bg-danger-soft text-danger border-danger',
    ok: 'bg-ok-soft text-ok border-ok',
    info: 'bg-teal-soft text-ink border-teal',
  }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded border-l-4 px-3 py-2 text-sm ${cls}`}>
      {children}
    </div>
  );
}

/** Renders an API/unknown error as a Notice, including the request id for support. */
export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof ApiError) {
    const details = Array.isArray(error.details) ? (error.details as Array<{ path?: string; message?: string; row?: number }>) : [];
    return (
      <Notice kind="error">
        <strong>{error.message}</strong>
        {details.length > 0 && (
          <ul className="mt-1 list-disc pl-5">
            {details.slice(0, 10).map((d, i) => (
              <li key={i}>
                {d.row !== undefined ? `Linha ${d.row}: ` : d.path ? `${d.path}: ` : ''}
                {d.message}
              </li>
            ))}
          </ul>
        )}
        {error.requestId && <div className="mt-1 text-xs opacity-80">Código do pedido: {error.requestId}</div>}
      </Notice>
    );
  }
  return <Notice kind="error">Erro inesperado. Verifique a ligação e tente novamente.</Notice>;
}

/** Simple dense table. Columns render text only. */
export function Table<T>({
  rows,
  cols,
  empty = 'Sem registos.',
  rowKey,
  onRowClick,
}: {
  rows: T[];
  cols: Array<{ h: string; c: (r: T) => ReactNode; num?: boolean }>;
  empty?: string;
  rowKey: (r: T) => string;
  /** Mouse convenience only: keep a button in the row for keyboard users. */
  onRowClick?: (r: T) => void;
}) {
  if (!rows.length) return <p className="text-sm text-ink-soft">{empty}</p>;
  return (
    // Focusable so keyboard users can scroll wide tables horizontally (WCAG 2.1.1).
    <div
      className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-teal"
      tabIndex={0}
      role="region"
      aria-label="Tabela"
    >
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-ink text-left text-white">
            {cols.map((c) => (
              <th key={c.h} scope="col" className={`px-3 py-2.5 font-bold ${c.num ? 'text-right' : ''}`}>
                {c.h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={`border-b border-line last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-surface' : 'hover:bg-paper'}`}
              onClick={onRowClick && (() => onRowClick(r))}
            >
              {cols.map((c) => (
                <td key={c.h} className={`px-3 py-2 ${c.num ? 'num' : ''}`}>
                  {c.c(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Data loading hook with explicit loading/error states and reload. */
export function useLoad<T>(
  fn: () => Promise<T>,
  deps: unknown[],
): { data: T | undefined; error: unknown; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    run()
      .then((d) => alive && (setData(d), setError(undefined)))
      .catch((e: unknown) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [run, tick]);
  return { data, error, loading, reload: () => setTick((x) => x + 1) };
}

/** Runs a command with busy/error/success state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [message, setMessage] = useState<string>();
  const run = useCallback(async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await fn();
      if (success) setMessage(success);
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, message, run, clear: () => (setError(undefined), setMessage(undefined)) };
}

/** Loading indicator. */
export function Loading() {
  return (
    <p role="status" className="text-sm text-ink-soft">
      A carregar…
    </p>
  );
}

/** Form wrapper preventing default submit. */
export function Form({ onSubmit, children, className = '' }: { onSubmit: () => void; children: ReactNode; className?: string }) {
  return (
    <form
      className={className}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

/** Status pill. */
export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'danger' }) {
  const cls = {
    neutral: 'bg-paper text-ink-soft',
    ok: 'bg-ok-soft text-ok',
    warn: 'bg-lemon-soft text-ink',
    danger: 'bg-danger-soft text-danger',
  }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}
