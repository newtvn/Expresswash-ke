import { Link } from 'react-router-dom';
import { ChevronRight } from '@/components/icons';
import { businessName, day, kes, monthName, useBusiness, useRpc } from '../lib';
import { BrandBand, BusinessName, Empty, Load, Page, Section, Tile, Tiles } from '../ui';
import type { HomeRow } from '../types';

const SHADES: Record<string, string> = { expresswash: 'bg-[#007AF4]', goalhub: 'bg-[#1E5B45]' };

export function Home() {
  const { business, readOnly } = useBusiness();
  const home = useRpc<HomeRow[]>('finance_home', { p_business: business });
  const weeks = useRpc<{ week: string; business: string; amount: number }[]>('finance_weeks', { p_business: business });
  return (
    <Page title="Home" sub={`Figures for ${monthName(new Date().toISOString())}, in Kenya shillings.`}>
      <Load query={home}>{(rows) => {
        const sum = (pick: (row: HomeRow) => number) => rows.reduce((total, row) => total + Number(pick(row)), 0);
        const todo = rows.flatMap((row) => {
          const at = `/${row.business}`;
          return ([
            [row.receipts, 'receipts and expenses to check', `${at}/approvals`],
            [row.waiting - row.receipts, 'other approvals waiting', `${at}/approvals`],
            [row.stuck, 'payments not in the ledger', `${at}/reconcile/stuck`],
            [row.unmatched, 'statement lines to match', `${at}/reconcile`],
            [row.to_close ? 1 : 0, `${row.to_close ? monthName(row.to_close) : ''} to close`, `${at}/month-close/${row.to_close?.slice(0, 7)}`],
          ] as [number, string, string][]).filter(([count]) => count > 0).map(([count, text, to]) => ({ business: row.business, count, text, to }));
        });
        return (
          <>
            <Section title="What needs doing">
              {todo.length === 0 ? <Empty>Nothing is waiting. Everything is up to date.</Empty> : (
                <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
                  {todo.map((item) => (
                    <li key={item.to + item.text}><Link to={item.to} className="flex min-h-14 items-center gap-4 px-4 py-2.5 hover:bg-accent">
                      <b className="w-8 text-right text-lg tabular-nums">{item.count}</b>
                      <span className="flex-1">{item.text}{readOnly && <span className="mt-0.5 block text-sm text-muted-foreground"><BusinessName slug={item.business} /></span>}</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </Link></li>
                  ))}
                </ul>
              )}
            </Section>
            <Tiles>
              <Tile label="Cash, M-Pesa and bank" value={kes(sum((row) => row.cash.reduce((total, account) => total + Number(account.balance), 0)))} note="Right now" to={`/${business}/reports/balance-sheet`} />
              <Tile label="Income" value={kes(sum((row) => row.income))} note="This month" to={`/${business}/reports/profit-and-loss`} />
              <Tile label="Costs" value={kes(sum((row) => row.costs))} note="This month" to={`/${business}/money-out`} />
              <Tile label="Profit" value={kes(sum((row) => row.income) - sum((row) => row.costs))} note="This month" to={`/${business}/reports/profit-and-loss`} />
              <Tile label="Customers owe us" value={kes(sum((row) => row.owed_to_us))} to={`/${business}/money-owed`} />
              <Tile label="We owe suppliers" value={kes(sum((row) => row.we_owe))} to={`/${business}/money-out?show=bills`} />
            </Tiles>
            <Section title="Where the money is">
              <div className="grid gap-3 md:grid-cols-2">
                {rows.map((row) => (
                  <div key={row.business} className="overflow-hidden rounded-2xl border bg-card">
                    <BrandBand slug={row.business}>{row.last_close ? `Closed up to ${monthName(row.last_close)}` : 'No month closed yet'}</BrandBand>
                    <div className="px-4 py-2 sm:px-5">
                    {row.cash.length === 0 && <p className="py-3 text-sm text-muted-foreground">No money recorded yet.</p>}
                    {row.cash.map((account) => <Link key={account.key} to={`/${row.business}/reconcile/${account.key}`} className="flex min-h-11 items-center justify-between border-b last:border-0 hover:bg-accent"><span>{account.name}</span><span className="tabular-nums">{kes(account.balance)}</span></Link>)}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          </>
        );
      }}</Load>
      <Load query={weeks}>{(rows) => {
        const starts = [...new Set(rows.map((row) => row.week))];
        const names = [...new Set(rows.map((row) => row.business))];
        const total = (week: string) => rows.filter((row) => row.week === week).reduce((sum, row) => sum + Number(row.amount), 0);
        const top = Math.max(...starts.map(total), 1);
        return (
          <Section title="Money in by week">
            {names.length > 1 && <div className="flex gap-5 text-sm">{names.map((name) => <span key={name} className="flex items-center gap-2"><i className={`h-3.5 w-3.5 rounded ${SHADES[name]}`} /><BusinessName slug={name} /></span>)}</div>}
            <ul className="space-y-2.5">
              {starts.map((week) => (
                <li key={week} className="grid grid-cols-[6rem_minmax(0,1fr)_7.5rem] items-center gap-3 text-sm">
                  <span>{day(week).replace(/ \d{4}$/, '')}</span>
                  <span className="flex h-5 gap-0.5">
                    {rows.filter((row) => row.week === week && Number(row.amount) > 0).map((row) => <i key={row.business} title={`${businessName(row.business)}: ${kes(row.amount)}`} className={`rounded ${SHADES[row.business]}`} style={{ width: `${(Number(row.amount) / top) * 100}%` }} />)}
                  </span>
                  <span className="text-right tabular-nums">{kes(total(week))}</span>
                </li>
              ))}
            </ul>
          </Section>
        );
      }}</Load>
    </Page>
  );
}
