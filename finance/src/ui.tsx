import { useId, useState, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2, Lock } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { addMonths, businessName, kes, monthEnd, monthStart, today, useBusiness, useDates } from './lib';

/** The business's own logo beside its name, wherever records of both are listed together. */
export const Logo = ({ slug, className }: { slug: string; className?: string }) => (slug === 'expresswash' || slug === 'goalhub'
  ? <img src={`/brand/${slug}.png`} alt="" className={cn('h-5 w-5 shrink-0 object-contain', className)} /> : null);
export const BusinessName = ({ slug }: { slug: string }) => <span className="inline-flex items-center gap-2 whitespace-nowrap"><Logo slug={slug} />{businessName(slug)}</span>;

/** A band in one business's own look: its colour, photo, logo and headline font. */
export const BrandBand = ({ slug, children, className }: { slug: string; children?: ReactNode; className?: string }) => (
  <div data-brand={slug} className={cn('brand-band flex items-center gap-3 px-4 py-4 sm:px-5', className)}>
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white"><Logo slug={slug} className="h-8 w-8" /></span>
    <span className="min-w-0"><b className="brand-head block text-xl">{businessName(slug)}</b>{children && <span className="block text-sm">{children}</span>}</span>
  </div>
);

/** Every page says which business it is about. */
export function Page({ title, sub, back, actions, children }: { title: string; sub?: ReactNode; back?: { to: string; label: string }; actions?: ReactNode; children: ReactNode }) {
  const { business } = useBusiness();
  return (
    <div className="space-y-6">
      {back && <Link to={back.to} className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline"><ArrowLeft className="mr-2 h-4 w-4" />{back.label}</Link>}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {business && <p className="text-sm font-medium text-muted-foreground">{business === 'all' ? 'Both businesses' : <BusinessName slug={business} />}</p>}
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          {sub && <p className="mt-1 max-w-2xl text-muted-foreground">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export const Section = ({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) => (
  <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2>{actions}</div>
    {children}
  </section>
);

export const Panel = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn('rounded-2xl border bg-white p-4 sm:p-5', className)}>{children}</div>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-2xl border border-dashed px-4 py-10 text-center text-muted-foreground">{children}</p>;

export function Tile({ label, value, note, to }: { label: string; value: ReactNode; note?: ReactNode; to?: string }) {
  const body = <>
    <span className="text-sm text-muted-foreground">{label}</span>
    <b className="mt-1 block text-2xl font-semibold tabular-nums">{value}</b>
    {note && <span className="text-sm text-muted-foreground">{note}</span>}
  </>;
  const box = 'block rounded-2xl border bg-card p-4';
  return to ? <Link to={to} className={cn(box, 'hover:bg-accent')}>{body}</Link> : <div className={box}>{body}</div>;
}
export const Tiles = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3">{children}</div>;

export const Tag = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
  <span className={cn('inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium', strong ? 'border-foreground bg-foreground text-background' : 'bg-secondary')}>{children}</span>
);

/** Waiting, failed and ready are handled once, for every page. */
export function Load<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.isPending) return <div className="space-y-3" role="status" aria-label="Loading"><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /></div>;
  if (query.isError) return (
    <Panel className="space-y-3"><p role="alert">{query.error.message}</p><Button variant="outline" onClick={() => query.refetch()}>Try again</Button></Panel>
  );
  return <>{children(query.data)}</>;
}

export interface Column<T> { head: string; cell: (row: T) => ReactNode; number?: boolean; /** Hidden on a phone. */ wide?: boolean }
export function Table<T>({ rows, columns, rowKey, empty, foot, label }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty: string; foot?: ReactNode[]; label: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const style = (column: Column<T>) => cn('px-3 py-3 sm:px-4', column.number ? 'whitespace-nowrap text-right tabular-nums' : 'text-left', column.wide && 'hidden md:table-cell');
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-collapse text-sm">
        <thead><tr className="bg-secondary">{columns.map((column) => <th key={column.head} scope="col" className={cn(style(column), 'font-semibold')}>{column.head}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={rowKey(row)} className="border-t">{columns.map((column) => <td key={column.head} className={style(column)}>{column.cell(row)}</td>)}</tr>)}</tbody>
        {foot && <tfoot><tr className="border-t-2 border-foreground font-semibold">{foot.map((cell, index) => <td key={index} className={style(columns[index])}>{cell}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

export const TextLink = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-medium underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground">{children}</Link>;

export function Pager({ page, count, onPage, size = 50 }: { page: number; count: number; onPage: (page: number) => void; size?: number }) {
  if (count <= size) return null;
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span>{page * size + 1} to {Math.min((page + 1) * size, count)} of {count}</span>
      <span className="flex gap-2">
        <Button variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>Newer</Button>
        <Button variant="outline" disabled={(page + 1) * size >= count} onClick={() => onPage(page + 1)}>Older</Button>
      </span>
    </div>
  );
}

const selectStyle = 'h-11 w-full rounded-xl border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
export function Field({ label, hint, children, className }: { label: string; hint?: string; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className={className}><Label htmlFor={id}>{label}</Label><div className="mt-1.5">{children(id)}</div>{hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}</div>;
}
export const TextField = ({ label, hint, className, onValue, ...props }: { label: string; hint?: string; onValue: (value: string) => void } & React.ComponentProps<typeof Input>) => (
  <Field label={label} hint={hint} className={className}>{(id) => <Input id={id} className="h-11 rounded-xl" onChange={(event) => onValue(event.target.value)} {...props} />}</Field>
);
export const AmountField = (props: Omit<React.ComponentProps<typeof TextField>, 'type'>) => <TextField type="number" inputMode="decimal" min="0" step="0.01" {...props} />;
export const Choice = ({ label, hint, className, value, onValue, options, placeholder, ...props }: {
  label: string; hint?: string; className?: string; value: string; onValue: (value: string) => void; options: Record<string, string> | [string, string][]; placeholder?: string; disabled?: boolean; required?: boolean;
}) => (
  <Field label={label} hint={hint} className={className}>{(id) => (
    <select id={id} value={value} onChange={(event) => onValue(event.target.value)} className={selectStyle} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {(Array.isArray(options) ? options : Object.entries(options)).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  )}</Field>
);

export const BusyButton = ({ busy, children, disabled, ...props }: ButtonProps & { busy?: boolean }) => (
  <Button disabled={disabled || busy} {...props}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{children}</Button>
);

/** Asks for the reason in the same step, so nothing is declined or reversed without one. */
export function ReasonDialog({ trigger, title, text, action, busy, onConfirm, extra, optional, label }: {
  trigger: ReactNode; title: string; text?: string; action: string; busy?: boolean; extra?: ReactNode; optional?: boolean; label?: string; onConfirm: (reason: string, close: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setReason(''); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onConfirm(reason.trim(), () => setOpen(false)); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{text ?? 'This is saved in the history.'}</DialogDescription></DialogHeader>
          {extra}
          <Field label={label ?? (optional ? 'Note (optional)' : 'Reason')}>{(id) => <Textarea id={id} value={reason} maxLength={500} autoFocus onChange={(event) => setReason(event.target.value)} />}</Field>
          <DialogFooter><BusyButton type="submit" size="lg" busy={busy} disabled={!optional && !reason.trim()}>{action}</BusyButton></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** On "All" nothing can be saved, because every record belongs to one business. */
export function ChooseBusiness({ children }: { children: (business: 'expresswash' | 'goalhub') => ReactNode }) {
  const { business, readOnly } = useBusiness();
  if (business === 'all' || readOnly) return <Panel className="flex items-center gap-3"><Lock className="h-5 w-5 shrink-0" /><p>Choose Expresswash or Goalhub at the top first. Every record belongs to one business.</p></Panel>;
  return <>{children(business)}</>;
}

export function DateRange({ children }: { children?: ReactNode }) {
  const { from, to, set } = useDates();
  const month = monthStart().slice(0, 7);
  const last = addMonths(month, -1);
  const year = today().slice(0, 4);
  const ranges: [string, string, string][] = [['This month', monthStart(), today()], ['Last month', `${last}-01`, monthEnd(last)], ['This year', `${year}-01-01`, today()]];
  const active = ranges.find(([, start, end]) => from === start && to === end)?.[0];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <TextField className="w-40" label="From" type="date" value={from} max={to} onValue={(value) => value && set({ from: value, page: '' })} />
      <TextField className="w-40" label="To" type="date" value={to} min={from} onValue={(value) => value && set({ to: value, page: '' })} />
      <div className="flex flex-wrap gap-2">
        {ranges.map(([label, start, end]) => <Button key={label} type="button" variant={label === active ? 'default' : 'outline'} className="h-11" aria-pressed={label === active} onClick={() => set({ from: start, to: end, page: '' })}>{label}</Button>)}
      </div>
      {children}
    </div>
  );
}

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="divide-y">
    {rows.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => (
      <div key={label} className="flex justify-between gap-6 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div>
    ))}
  </dl>
);

export const Amount = ({ value }: { value: number }) => <p className="text-3xl font-semibold tabular-nums">{kes(value)}</p>;
