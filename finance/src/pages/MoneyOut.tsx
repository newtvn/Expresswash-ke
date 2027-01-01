import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Camera, FileText, Plus } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { RECEIPT_CATEGORIES } from '@/services/receiptService';
import { BUSINESSES, businessName, day, kes, money, PAY_METHODS, rpc, today, useBusiness, useDates, useFilters, useRpc, words } from '../lib';
import { Amount, AmountField, BusinessName, BusyButton, Choice, ChooseBusiness, DateRange, Empty, Facts, Load, Page, Pager, Panel, Table, Tag, TextField, TextLink, Tile, Tiles } from '../ui';
import type { HomeRow } from '../types';
import { useBills } from '../data';
import { BillTable } from './Bills';
import { EntryLines } from './Ledger';

interface Expense {
  id: string; business: string; category: string; amount: number; vat_amount: number; description: string; supplier: string | null; reference_number: string | null; payment_method: string | null;
  expense_date: string; status: string; posted_journal_entry_id: string | null; receipt_path: string | null;
}
const COLUMNS = 'id, business, category, amount, vat_amount, description, supplier, reference_number, payment_method, expense_date, status, posted_journal_entry_id, receipt_path';
const SIZE = 50;

export function MoneyOut() {
  const { business, readOnly } = useBusiness();
  const { from, to } = useDates();
  const { get, set } = useFilters({ show: 'expenses' });
  const page = Number(get('page')) || 0;
  const bills = get('show') === 'bills';
  const home = useRpc<HomeRow[]>('finance_home', { p_business: business });
  const expenses = useQuery({
    queryKey: ['expenses', business, from, to, page], enabled: !bills,
    queryFn: async () => {
      let query = supabase.from('expenses').select(COLUMNS, { count: 'exact' }).gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }).order('created_at', { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
      if (business !== 'all') query = query.eq('business', business);
      const { data, error, count } = await query;
      if (error) throw new Error(error.message);
      return { rows: data as Expense[], count: count ?? 0 };
    },
  });
  const billList = useBills({ business }, bills);
  const at = `/${business}/money-out`;
  const sum = (pick: (row: HomeRow) => number) => (home.data ?? []).reduce((total, row) => total + Number(pick(row)), 0);
  return (
    <Page title="Money out" sub="Receipts, expenses and supplier bills." actions={!readOnly && <>
      <Button asChild size="lg"><Link to={`${at}/receipts/new`}><Camera className="mr-2 h-4 w-4" />Add a receipt</Link></Button>
      <Button asChild size="lg" variant="outline"><Link to={`${at}/expenses/new`}><Plus className="mr-2 h-4 w-4" />Expense</Link></Button>
      <Button asChild size="lg" variant="outline"><Link to={`${at}/bills/new`}><FileText className="mr-2 h-4 w-4" />Supplier bill</Link></Button>
      <Button asChild size="lg" variant="outline"><Link to={`${at}/transfers/new`}><ArrowLeftRight className="mr-2 h-4 w-4" />Pay for the other business</Link></Button>
    </>}>
      <Tiles>
        <Tile label="Receipts" value={home.data ? sum((row) => row.receipts) : '…'} note="Waiting to be checked" to={`${at}/receipts`} />
        <Tile label="Costs this month" value={home.data ? kes(sum((row) => row.costs)) : '…'} to={`/${business}/reports/profit-and-loss`} />
        <Tile label="We owe suppliers" value={home.data ? kes(sum((row) => row.we_owe)) : '…'} to={`${at}?show=bills`} />
      </Tiles>
      <div className="flex gap-2">
        {(['expenses', 'bills'] as const).map((key) => <Button key={key} variant={(key === 'bills') === bills ? 'default' : 'outline'} aria-pressed={(key === 'bills') === bills} onClick={() => set({ show: key, page: '' })}>{words(key)}</Button>)}
      </div>
      {bills ? <Load query={billList}>{(rows) => <BillTable rows={rows} readOnly={readOnly} />}</Load> : <>
        <DateRange />
        <Load query={expenses}>{({ rows, count }) => <>
          <Table label="Expenses" rows={rows} rowKey={(row) => row.id} empty="No expenses in these dates." columns={[
            { head: 'Date', cell: (row) => <TextLink to={`/${row.business}/money-out/expenses/${row.id}`}>{day(row.expense_date)}</TextLink> },
            ...(readOnly ? [{ head: 'Business', cell: (row: Expense) => <BusinessName slug={row.business} /> }] : []),
            { head: 'What', cell: (row) => <>{row.description}<span className="block text-muted-foreground">{words(row.category)}</span></> },
            { head: 'Paid with', wide: true, cell: (row) => words(row.payment_method) },
            { head: 'Status', wide: true, cell: (row) => <Status value={row.status} /> },
            { head: 'Amount', number: true, cell: (row) => money(row.amount) },
          ]} />
          <Pager page={page} count={count} onPage={(value) => set({ page: String(value || '') })} />
        </>}</Load>
      </>}
    </Page>
  );
}
const Status = ({ value }: { value: string }) => <Tag strong={value === 'pending'}>{{ pending: 'Waiting', approved: 'Approved', rejected: 'Declined' }[value] ?? words(value)}</Tag>;

export function ExpenseRecord() {
  const { expense: id } = useParams();
  const { business } = useBusiness();
  const query = useQuery({
    queryKey: ['expense', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('expenses').select(`${COLUMNS}, expense_receipts(id)`).eq('id', id!).maybeSingle();
      if (error) throw new Error(error.message);
      return data as (Expense & { expense_receipts: { id: string }[] }) | null;
    },
  });
  return (
    <Page title="Expense" back={{ to: `/${business}/money-out`, label: 'Money out' }}>
      <Load query={query}>{(row) => !row ? <Empty>This expense was not found.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel>
            <Amount value={row.amount} />
            <Facts rows={[['What', row.description], ['Business', <BusinessName key="business" slug={row.business} />], ['Date', day(row.expense_date)], ['Category', words(row.category)], ['Supplier', row.supplier], ['VAT', Number(row.vat_amount) ? kes(row.vat_amount) : null],
              ['Paid with', words(row.payment_method)], ['Reference', row.reference_number], ['Status', <Status key="status" value={row.status} />],
              ['Receipt', row.expense_receipts[0] && <TextLink to={`/${row.business}/money-out/receipts/${row.expense_receipts[0].id}`}>Open the photo</TextLink>]]} />
            {row.status === 'pending' && <p className="pt-3"><TextLink to={`/${row.business}/approvals/${row.id}`}>Go to approval</TextLink></p>}
          </Panel>
          {row.posted_journal_entry_id && <EntryLines id={row.posted_journal_entry_id} business={row.business} />}
        </div>
      )}</Load>
    </Page>
  );
}

const METHODS = { mpesa: 'M-Pesa', card: 'Card', bank_transfer: 'Bank transfer', cash: 'Cash' };
export function NewExpense() {
  const { business } = useBusiness();
  return (
    <Page title="Record an expense" sub="For a cost with no photo. With a receipt, use Add a receipt and the figures are read for you." back={{ to: `/${business}/money-out`, label: 'Money out' }}>
      <ChooseBusiness>{(slug) => <ExpenseForm business={slug} />}</ChooseBusiness>
    </Page>
  );
}
function ExpenseForm({ business }: { business: string }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ amount: '', category: '', description: '', supplier: '', payment_method: '', reference: '', vat_amount: '', expense_date: today() });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () => rpc<{ status: string }>('finance_add_expense', { p_business: business, p_expense: { ...form, vat_amount: form.vat_amount || 0 } }),
    onSuccess: (row) => { toast.success(row.status === 'approved' ? 'The expense is in the ledger' : 'Sent for approval'); navigate(`/${business}/money-out`); },
  });
  return (
    <form onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Panel className="grid gap-4 sm:grid-cols-2">
        <AmountField label="Total paid (KES)" required autoFocus value={form.amount} onValue={set('amount')} />
        <TextField label="Date" type="date" required max={today()} value={form.expense_date} onValue={set('expense_date')} />
        <Choice label="Category" required value={form.category} onValue={set('category')} options={RECEIPT_CATEGORIES} placeholder="Choose" />
        <Choice label="Paid with" required value={form.payment_method} onValue={set('payment_method')} options={METHODS} placeholder="Choose" />
        <TextField className="sm:col-span-2" label="What was it for?" required maxLength={200} value={form.description} onValue={set('description')} />
        <TextField label="Supplier (optional)" value={form.supplier} onValue={set('supplier')} />
        <TextField label="Reference (optional)" value={form.reference} onValue={set('reference')} />
        <AmountField label="VAT in the total (optional)" hint="Only counted if the business is registered for VAT." value={form.vat_amount} onValue={set('vat_amount')} />
        <div className="sm:col-span-2"><BusyButton type="submit" size="lg" busy={save.isPending}>Save expense</BusyButton></div>
      </Panel>
    </form>
  );
}

/** One business pays for the other, or pays it back. */
export function NewTransfer() {
  const { business } = useBusiness();
  return (
    <Page title="Pay for the other business" sub="Both sets of books are updated together, so what one is owed always equals what the other owes." back={{ to: `/${business}/money-out`, label: 'Money out' }}>
      <ChooseBusiness>{(slug) => <TransferForm business={slug} other={slug === 'goalhub' ? 'expresswash' : 'goalhub'} />}</ChooseBusiness>
    </Page>
  );
}
function TransferForm({ business, other }: { business: string; other: string }) {
  const navigate = useNavigate();
  const [kind, setKind] = useState<'cost' | 'settle'>('cost');
  const [form, setForm] = useState({ amount: '', title: '', reason: '', method: '', category: '', entry_date: today() });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () => rpc<{ status: string }>('finance_request', { p_kind: 'transfer', p_business: business, p_title: form.title, p_reason: form.reason, p_amount: Number(form.amount),
      p_details: { for_business: other, method: form.method, category: kind === 'settle' ? 'settle' : form.category, entry_date: form.entry_date } }),
    onSuccess: (row) => { toast.success(row.status === 'approved' ? 'Both books are updated' : 'Sent for approval'); navigate(`/${business}/money-out`); },
  });
  return (
    <form onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Panel className="grid gap-4 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          {([['cost', `Pay a cost of ${BUSINESSES[other as 'goalhub']}`], ['settle', `Move money to ${BUSINESSES[other as 'goalhub']}`]] as const).map(([key, label]) => (
            <Button key={key} type="button" variant={kind === key ? 'default' : 'outline'} aria-pressed={kind === key} className={"h-auto min-h-11 whitespace-normal py-3"} onClick={() => setKind(key)}>{label}</Button>
          ))}
        </div>
        <AmountField label="Amount (KES)" required value={form.amount} onValue={set('amount')} />
        <TextField label="Date" type="date" required max={today()} value={form.entry_date} onValue={set('entry_date')} />
        <TextField label="What is it?" required maxLength={200} value={form.title} onValue={set('title')} />
        <TextField label="Reason" required maxLength={500} value={form.reason} onValue={set('reason')} />
        {kind === 'cost' && <Choice label="Category" required value={form.category} onValue={set('category')} options={RECEIPT_CATEGORIES} placeholder="Choose" />}
        <Choice label="Paid with" required value={form.method} onValue={set('method')} options={PAY_METHODS} placeholder="Choose" />
        {kind === 'settle' && <p className="text-sm text-muted-foreground sm:col-span-2">This first clears what {businessName(business)} owes {businessName(other)}. Anything above that is owed back.</p>}
        <div className="sm:col-span-2"><BusyButton type="submit" size="lg" busy={save.isPending}>Save in both books</BusyButton></div>
      </Panel>
    </form>
  );
}
