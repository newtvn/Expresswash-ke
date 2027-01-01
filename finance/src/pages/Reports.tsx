import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileDown, Sheet } from '@/components/icons';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { getLedgerBalanceSheet, getLedgerCashFlow, getLedgerProfitAndLoss, getPayablesAging, getVatSummary } from '@/services/accounting/reports';
import { day, money, monthName, rpc, useBusiness, useDates, words } from '../lib';
import { BusyButton, DateRange, Empty, Load, Page, Table, TextLink } from '../ui';
import { downloadExcel, downloadPdf, type Report } from '../export';
import type { MoneyOwed } from '../types';

const REPORTS: Record<string, string> = { 'profit-and-loss': 'Profit and loss', 'balance-sheet': 'Balance sheet', 'cash-flow': 'Cash flow', vat: 'VAT', 'money-owed': 'Money owed', 'event-tickets': 'Event tickets' };
/** Kept apart from the exported rows so a figure can open the entries behind it. */
type Section = Report['sections'][number] & { links?: (string | undefined)[] };
type Row = { code?: string; name: string; amount?: number; balance?: number };

async function build(report: string, business: string, from: string, to: string): Promise<{ sections: Section[]; asOf?: boolean; note?: string }> {
  const lines = (title: string, rows: Row[], total: number, label = `Total ${title.toLowerCase()}`): Section => ({
    title, columns: [title, 'KES'], rows: rows.map((row) => [row.name, Number(row.amount ?? row.balance ?? 0)]), total: [label, total], links: rows.map((row) => row.code) });
  switch (report) {
    case 'profit-and-loss': {
      const data = await getLedgerProfitAndLoss(from, to, business);
      return { sections: [lines('Income', data.income, data.totalIncome), lines('Costs', data.expenses, data.totalExpenses), { title: 'Result', columns: ['Result', 'KES'], rows: [], total: [data.netProfit < 0 ? 'Loss' : 'Profit', data.netProfit] }] };
    }
    case 'balance-sheet': {
      const data = await getLedgerBalanceSheet(to, business);
      return { asOf: true, note: data.balanced ? 'The balance sheet balances.' : 'The balance sheet does not balance. Check the ledger before you share it.',
        sections: [lines('What we have', data.assets, data.totalAssets, 'Total'), lines('What we owe', data.liabilities, data.totalLiabilities, 'Total'), lines('Owner', data.equity, data.totalEquity, 'Total')] };
    }
    case 'cash-flow': {
      const data = await getLedgerCashFlow(from, to, business);
      const flow = (rows: typeof data.inflows) => rows.map((row) => ({ name: row.label, amount: row.amount }));
      return { sections: [lines('Money in', flow(data.inflows), data.totalInflows), lines('Money out', flow(data.outflows), data.totalOutflows), { title: 'Change', columns: ['Change', 'KES'], rows: [], total: ['Change in cash', data.netCashFlow] }] };
    }
    case 'vat': {
      const [data, settings] = await Promise.all([getVatSummary(from, to, business), supabase.from('finance_settings').select('business, vat_registered, vat_pin')]);
      const pins = (settings.data ?? []).filter((row) => business === 'all' || row.business === business).map((row) => `${words(row.business)}: ${row.vat_registered ? `registered${row.vat_pin ? `, PIN ${row.vat_pin}` : ''}` : 'not registered'}`).join('. ');
      return { note: pins && `${pins}.`, sections: [{ title: 'VAT', columns: ['VAT', 'KES'], rows: [['VAT on sales', data.outputVat], ['VAT on purchases', -data.inputVat]], total: [data.netVatPayable < 0 ? 'To claim back' : 'To pay', data.netVatPayable] }] };
    }
    case 'money-owed': {
      const [owed, bills] = await Promise.all([rpc<MoneyOwed>('finance_money_owed', { p_business: business }), getPayablesAging(undefined, business)]);
      return { asOf: true, note: 'Money owed is as of today.', sections: [
        { title: 'Customers owe us', columns: ['Customers owe us', 'Invoice', 'Days late', 'KES'], rows: owed.rows.map((row) => [row.customer_name, row.invoice_number, String(row.days_late), Number(row.balance)]), total: ['Total', '', '', Number(owed.total)] },
        { title: 'We owe suppliers', columns: ['We owe suppliers', 'Bill', 'Days late', 'KES'], rows: bills.items.map((row) => [row.supplierName ?? '', row.billNumber ?? '', String(row.daysOverdue), row.balanceDue]), total: ['Total', '', '', bills.items.reduce((sum, row) => sum + row.balanceDue, 0)] }] };
    }
    default: {
      const rows = await rpc<{ event: string; sold: number; refunded: number; earned: number; held: number; orders: number }[]>('finance_event_tickets', { p_from: from, p_to: to });
      const sum = (key: 'sold' | 'refunded' | 'earned' | 'held') => rows.reduce((total, row) => total + Number(row[key]), 0);
      return { note: 'Ticket money is held until the event has taken place. Then it becomes income.', sections: [{ title: 'Events', columns: ['Events', 'Sold', 'Refunded', 'Income', 'Still held'], rows: rows.map((row) => [row.event, Number(row.sold), Number(row.refunded), Number(row.earned), Number(row.held)]), total: ['Total', sum('sold'), sum('refunded'), sum('earned'), sum('held')] }] };
    }
  }
}

async function closedLine(business: string, to: string): Promise<string> {
  let query = supabase.from('finance_periods').select('business, month').eq('status', 'closed').eq('month', `${to.slice(0, 7)}-01`);
  if (business !== 'all') query = query.eq('business', business);
  const { data } = await query;
  const needed = business === 'all' ? 2 : 1;
  return (data?.length ?? 0) >= needed ? `${monthName(to)} is closed. These figures are final.` : `${monthName(to)} is still open. These figures can change.`;
}

export function Reports() {
  const { report = 'profit-and-loss' } = useParams();
  const { business, name } = useBusiness();
  const { search } = useLocation();
  const { from, to } = useDates();
  const [busy, setBusy] = useState<'pdf' | 'excel'>();
  const query = useQuery({ queryKey: ['report', report, business, from, to], enabled: report in REPORTS, queryFn: async () => ({ ...(await build(report, business, from, to)), closed: await closedLine(business, to) }) });
  if (!(report in REPORTS)) return <Page title="Reports"><Empty>This report does not exist.</Empty></Page>;
  const goalhubOnly = report === 'event-tickets';
  const wrong = goalhubOnly && business === 'expresswash';
  const save = async (kind: 'pdf' | 'excel') => {
    if (!query.data) return;
    setBusy(kind);
    try {
      await (kind === 'pdf' ? downloadPdf : downloadExcel)({ title: REPORTS[report], slug: goalhubOnly ? 'goalhub' : business, business: goalhubOnly ? 'Goalhub' : business === 'all' ? 'Expresswash and Goalhub' : name,
        dates: report === 'money-owed' ? `On ${day(new Date().toISOString())}` : query.data.asOf ? `On ${day(to)}` : `${day(from)} to ${day(to)}`, closed: query.data.closed, sections: query.data.sections });
    } catch { toast.error('The file was not made. Please try again.'); }
    setBusy(undefined);
  };
  const cell = (section: Section, index: number, column: number): ReactNode => {
    const value = section.rows[index][column];
    const code = column === 0 ? section.links?.[index] : undefined;
    const text = typeof value === 'number' ? money(value) : value;
    return code && /^\d+$/.test(code) ? <TextLink to={`/${business}/ledger?account=${code}&from=${report === 'balance-sheet' ? '2020-01-01' : from}&to=${to}`}>{text}</TextLink> : text;
  };
  return (
    <Page title={REPORTS[report]} sub={query.data?.closed} actions={!wrong && <>
      <BusyButton size="lg" variant="outline" busy={busy === 'pdf'} disabled={!query.data} onClick={() => save('pdf')}><FileDown className="mr-2 h-4 w-4" />PDF</BusyButton>
      <BusyButton size="lg" variant="outline" busy={busy === 'excel'} disabled={!query.data} onClick={() => save('excel')}><Sheet className="mr-2 h-4 w-4" />Excel</BusyButton></>}>
      <nav aria-label="Reports" className="flex flex-wrap gap-2">{Object.entries(REPORTS).map(([key, label]) => <Button key={key} asChild variant={key === report ? 'default' : 'outline'}><Link to={`/${business}/reports/${key}${search}`} aria-current={key === report ? 'page' : undefined}>{label}</Link></Button>)}</nav>
      {wrong ? <Empty>Only Goalhub sells event tickets. <TextLink to="/goalhub/reports/event-tickets">Open it for Goalhub</TextLink></Empty> : <>
        {report !== 'money-owed' && <DateRange />}
        <Load query={query}>{(data) => <>
          {data.note && <p className="text-muted-foreground">{data.note}</p>}
          {business === 'all' && !goalhubOnly && <p className="text-sm text-muted-foreground">Money between the two businesses is left out of the combined figures.</p>}
          {data.sections.map((section) => {
            if (['Result', 'Change'].includes(section.title)) return <div key={section.title} className="flex justify-between rounded-2xl border border-foreground px-4 py-4 text-lg font-semibold"><span>{section.total?.[0]}</span><span className="tabular-nums">{money(section.total?.[1])}</span></div>;
            if (!section.rows.length) return <Empty key={section.title}>{section.title}: nothing in these dates.</Empty>;
            return (
              <Table key={section.title} label={section.title} rows={section.rows.map((_, index) => index)} rowKey={String} empty="" foot={section.total?.map((value) => (typeof value === 'number' ? money(value) : value))}
                columns={section.columns.map((head, column) => ({ head, number: typeof section.total?.[column] === 'number', cell: (index: number) => cell(section, index, column) }))} />
            );
          })}
        </>}</Load>
      </>}
    </Page>
  );
}
