import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileUp, Plus, Sparkles, Trash2 } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { readReceiptPhoto, uploadReceiptPhoto } from '@/services/receiptService';
import { ReceiptPhoto } from '@/components/receipts/ReceiptPhoto';
import { day, kes, money, PAY_METHODS, rpc, today, useBusiness, words } from '../lib';
import { useSession } from '../session';
import { Amount, AmountField, BusinessName, BusyButton, Choice, ChooseBusiness, Empty, Facts, Field, Load, Page, Panel, ReasonDialog, Section, Table, Tag, TextField, TextLink } from '../ui';
import type { Bill, Contact } from '../types';
import { accountOptions, BILL_COLUMNS, useAccounts } from '../data';
import { EntryLines } from './Ledger';

const BillStatus = ({ bill }: { bill: Bill }) => {
  const late = Number(bill.balance_due) > 0 && bill.due_date && bill.due_date < today();
  return <Tag strong={!!late}>{late ? 'Late' : Number(bill.balance_due) === 0 ? 'Paid' : words(bill.status)}</Tag>;
};
export const BillTable = ({ rows, readOnly }: { rows: Bill[]; readOnly?: boolean }) => (
  <Table label="Supplier bills" rows={rows} rowKey={(row) => row.id} empty="No supplier bills yet." columns={[
    { head: 'Supplier', cell: (row) => <><TextLink to={`/${row.business}/money-out/bills/${row.id}`}>{row.contacts?.name ?? row.bill_number}</TextLink><span className="block text-muted-foreground">{row.metadata.supplier_number || row.bill_number}</span></> },
    ...(readOnly ? [{ head: 'Business', cell: (row: Bill) => <BusinessName slug={row.business} /> }] : []),
    { head: 'Due', wide: true, cell: (row) => day(row.due_date) }, { head: 'Status', cell: (row) => <BillStatus bill={row} /> },
    { head: 'Total', wide: true, number: true, cell: (row) => money(row.total) }, { head: 'Left to pay', number: true, cell: (row) => money(row.balance_due) },
  ]} />
);

export function BillRecord() {
  const { bill: id } = useParams();
  const { business, readOnly } = useBusiness();
  const query = useQuery({
    queryKey: ['bill', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('bills').select(`${BILL_COLUMNS}, bill_lines(id, description_snapshot, quantity, unit_price, tax_amount, line_total)`).eq('id', id!).maybeSingle();
      if (error) throw new Error(error.message);
      return data as unknown as Bill | null;
    },
  });
  const [amount, setAmount] = useState<string>();
  const [method, setMethod] = useState('');
  const pay = useMutation({
    mutationFn: ({ bill, reference }: { bill: Bill; reference: string }) => rpc<{ status: string }>('finance_request', { p_kind: 'bill_payment', p_business: bill.business, p_title: `Pay ${bill.contacts?.name ?? bill.bill_number}`, p_reason: `Bill ${bill.metadata.supplier_number || bill.bill_number}`,
      p_amount: Number(amount ?? bill.balance_due), p_details: { bill_id: bill.id, method, reference } }),
    onSuccess: (row) => toast.success(row.status === 'approved' ? 'The payment is in the ledger' : 'Sent for approval'),
  });
  return (
    <Page title="Supplier bill" back={{ to: `/${business}/money-out?show=bills`, label: 'Bills' }}>
      <Load query={query}>{(bill) => !bill ? <Empty>This bill was not found.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <Panel>
              <p className="text-sm text-muted-foreground">Left to pay</p><Amount value={bill.balance_due} />
              <Facts rows={[['Supplier', bill.contacts?.name], ['Business', <BusinessName key="business" slug={bill.business} />], ['Their number', bill.metadata.supplier_number], ['Our number', bill.bill_number], ['Date', day(bill.issue_date)], ['Due', day(bill.due_date)], ['Status', <BillStatus key="status" bill={bill} />],
                ['Total', kes(bill.total)], ['VAT', Number(bill.tax_total) ? kes(bill.tax_total) : null], ['Paid', kes(bill.amount_paid)], ['Note', bill.notes]]} />
              {!readOnly && Number(bill.balance_due) > 0 && <div className="pt-4">
                <ReasonDialog optional label="Payment reference" trigger={<Button size="lg">Record a payment</Button>} title="Record a payment" text="Pay the supplier first, then record it here." action="Save payment" busy={pay.isPending}
                  onConfirm={(reference, close) => pay.mutate({ bill, reference }, { onSuccess: () => { setAmount(undefined); close(); } })}
                  extra={<><AmountField label="Amount (KES)" required max={bill.balance_due} value={amount ?? String(bill.balance_due)} onValue={setAmount} /><Choice label="Paid with" required value={method} onValue={setMethod} options={PAY_METHODS} placeholder="Choose" /></>} />
              </div>}
            </Panel>
            {bill.metadata.receipt_id && <ReceiptPhoto path={bill.metadata.receipt_id} />}
          </div>
          <div className="space-y-6">
            <Section title="What it is for"><Table label="Bill lines" rows={bill.bill_lines ?? []} rowKey={(line) => line.id} empty="No lines." columns={[{ head: 'Item', cell: (line) => line.description_snapshot }, { head: 'Quantity', number: true, cell: (line) => money(line.quantity) }, { head: 'Amount', number: true, cell: (line) => money(line.line_total) }]} /></Section>
            {bill.posted_journal_entry_id && <EntryLines id={bill.posted_journal_entry_id} business={bill.business} />}
          </div>
        </div>
      )}</Load>
    </Page>
  );
}

const newLine = () => ({ key: crypto.randomUUID(), description: '', quantity: '1', unit_price: '', tax_amount: '', expense_account_id: '' });
export function NewBill() {
  const { business } = useBusiness();
  return (
    <Page title="Supplier bill" sub="Something to pay later. Add the bill itself and the figures are read for you." back={{ to: `/${business}/money-out?show=bills`, label: 'Bills' }}>
      <ChooseBusiness>{(slug) => <BillForm key={slug} business={slug} />}</ChooseBusiness>
    </Page>
  );
}
function BillForm({ business }: { business: string }) {
  const navigate = useNavigate();
  const { person } = useSession();
  const accounts = useAccounts();
  const suppliers = useQuery({
    queryKey: ['suppliers', business],
    queryFn: async () => {
      const { data, error } = await supabase.from('contacts').select('id, name').eq('business', business).eq('active', true).in('contact_type', ['supplier', 'both']).order('name').limit(500);
      if (error) throw new Error(error.message);
      return data as Pick<Contact, 'id' | 'name'>[];
    },
  });
  const [form, setForm] = useState({ supplier: '', supplier_number: '', issue_date: today(), due_date: '', notes: '' });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const [lines, setLines] = useState(() => [newLine()]);
  const change = (key: string, values: Partial<ReturnType<typeof newLine>>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...values } : line)));
  const [path, setPath] = useState<string>();
  const read = useMutation({
    mutationFn: async (file: File) => { const saved = await uploadReceiptPhoto(file, person!.id); setPath(saved); return readReceiptPhoto(saved); },
    onSuccess: (found) => {
      if (!found) { toast('The file is saved. Please type the figures.'); return; }
      setForm((current) => ({ ...current, supplier: found.supplier ?? current.supplier, supplier_number: found.receipt_number ?? current.supplier_number, issue_date: found.receipt_date ?? current.issue_date }));
      const vat = found.vat_amount ?? 0;
      if (found.amount) setLines(([first]) => [{ ...first, description: first.description || found.supplier || '', unit_price: String(Math.round((found.amount! - vat) * 100) / 100), tax_amount: vat ? String(vat) : '' }]);
      toast.success('Filled in from the bill. Check the figures.');
    },
  });
  const total = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_price) || 0) + (Number(line.tax_amount) || 0), 0);
  const save = useMutation({
    mutationFn: async () => {
      const name = form.supplier.trim();
      let supplier = suppliers.data?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.id;
      if (!supplier) {
        const { data, error } = await supabase.from('contacts').insert({ name, contact_type: 'supplier', business }).select('id').single();
        if (error) throw new Error(error.message);
        supplier = data.id;
      }
      return rpc<{ status: string }>('finance_request', { p_kind: 'bill', p_business: business, p_title: `Bill from ${name}`, p_reason: form.notes || lines[0].description, p_amount: total, p_details: {
        supplier_id: supplier, supplier_number: form.supplier_number, issue_date: form.issue_date, due_date: form.due_date || null, notes: form.notes, receipt_id: path ?? null,
        lines: lines.map(({ key: _, ...line }) => ({ ...line, quantity: Number(line.quantity) || 1, unit_price: Number(line.unit_price), tax_amount: Number(line.tax_amount) || 0 })) } });
    },
    onSuccess: (row) => { toast.success(row.status === 'approved' ? 'The bill is saved' : 'Sent for approval'); navigate(`/${business}/money-out?show=bills`); },
  });
  return (
    <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Panel className="flex flex-wrap items-center gap-4">
        <Button type="button" variant="outline" size="lg" disabled={read.isPending} asChild><label className="cursor-pointer"><FileUp className="mr-2 h-4 w-4" />{path ? 'Choose another file' : 'Add the bill'}
          <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { const file = event.target.files?.[0]; if (file) read.mutate(file); event.target.value = ''; }} /></label></Button>
        <span role="status" className="flex items-center text-sm text-muted-foreground">{read.isPending ? 'Reading the bill' : path ? <><Sparkles className="mr-2 h-4 w-4" />The bill is saved with this record</> : 'A photo or PDF, up to 10 MB'}</span>
      </Panel>
      <Panel className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier" hint="Choose one, or type a new name.">{(id) => <>
          <input id={id} list={`${id}-list`} required maxLength={200} value={form.supplier} onChange={(event) => set('supplier')(event.target.value)} className="h-11 w-full rounded-xl border border-input px-3 text-sm" />
          <datalist id={`${id}-list`}>{suppliers.data?.map((item) => <option key={item.id} value={item.name} />)}</datalist></>}</Field>
        <TextField label="Number on the bill" hint="Stops the same bill being paid twice." maxLength={80} value={form.supplier_number} onValue={set('supplier_number')} />
        <TextField label="Date on the bill" type="date" required max={today()} value={form.issue_date} onValue={set('issue_date')} />
        <TextField label="Due (optional)" type="date" min={form.issue_date} value={form.due_date} onValue={set('due_date')} />
        <TextField className="sm:col-span-2" label="Note (optional)" maxLength={500} value={form.notes} onValue={set('notes')} />
      </Panel>
      {lines.map((line, index) => (
        <Panel key={line.key} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr_1fr_auto]">
          <TextField label="Item" required maxLength={200} value={line.description} onValue={(value) => change(line.key, { description: value })} />
          <Choice label="Account" required value={line.expense_account_id} placeholder="Choose" options={accountOptions(accounts.data, ['expense'])} onValue={(value) => change(line.key, { expense_account_id: value })} />
          <AmountField label="Quantity" required value={line.quantity} onValue={(value) => change(line.key, { quantity: value })} />
          <AmountField label="Price each" required value={line.unit_price} onValue={(value) => change(line.key, { unit_price: value })} />
          <AmountField label="VAT" value={line.tax_amount} onValue={(value) => change(line.key, { tax_amount: value })} />
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" disabled={lines.length === 1} aria-label={`Remove item ${index + 1}`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}><Trash2 className="h-4 w-4" /></Button>
        </Panel>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button type="button" variant="outline" onClick={() => setLines((current) => [...current, newLine()])}><Plus className="mr-2 h-4 w-4" />Add an item</Button>
        <p className="text-lg font-semibold tabular-nums">Total {kes(total)}</p>
      </div>
      <BusyButton type="submit" size="lg" busy={save.isPending} disabled={total <= 0}>Save bill</BusyButton>
    </form>
  );
}
