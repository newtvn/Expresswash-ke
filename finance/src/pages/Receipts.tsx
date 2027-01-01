import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, Camera } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ReceiptForm } from '@/components/receipts/ReceiptForm';
import { ReceiptPhoto } from '@/components/receipts/ReceiptPhoto';
import { PAID_WITH, RECEIPT_CATEGORIES, RECEIPT_CHECKS } from '@/services/receiptService';
import { day, kes, moment, money, PAY_METHODS, rpc, today, useBusiness, useFilters, useRpc, words } from '../lib';
import { useSession } from '../session';
import { AmountField, BusinessName, BusyButton, Choice, ChooseBusiness, Empty, Facts, Load, Page, Pager, Panel, ReasonDialog, Table, Tag, TextField, TextLink } from '../ui';
import type { Paged } from '../types';
import { EntryLines } from './Ledger';

interface Receipt {
  id: string; business: string; who: string; who_role: string; path: string; status: 'waiting' | 'approved' | 'declined'; category: string; supplier: string | null; receipt_number: string | null; receipt_date: string;
  amount: number; vat_amount: number; litres: number | null; price_per_litre: number | null; vehicle_plate: string | null; odometer: number | null; paid_with: keyof typeof PAID_WITH; note: string | null; checks: string[];
  decision_note: string | null; decided_by_name: string | null; decided_at: string | null; reimbursed_at: string | null; reimbursement_reference: string | null; posted_journal_entry_id: string | null; needs_owner: boolean; mine: boolean; created_at: string;
}
const SHOW: Record<string, string> = { waiting: 'To check', pay_back: 'To pay back', approved: 'Approved', declined: 'Declined' };

export function Receipts() {
  const { business, readOnly } = useBusiness();
  const { get, set } = useFilters({ show: 'waiting' });
  const show = get('show');
  const page = Number(get('page')) || 0;
  const list = useRpc<Paged<Receipt>>('finance_receipts', { p_business: business, p_status: show, p_page: page });
  return (
    <Page title="Receipts" sub="Fuel and other receipts from drivers and the office, with the figures already read." back={{ to: `/${business}/money-out`, label: 'Money out' }}
      actions={!readOnly && <Button asChild size="lg"><Link to="new"><Camera className="mr-2 h-4 w-4" />Add a receipt</Link></Button>}>
      <div className="flex flex-wrap gap-2">{Object.entries(SHOW).map(([key, label]) => <Button key={key} variant={show === key ? 'default' : 'outline'} aria-pressed={show === key} onClick={() => set({ show: key, page: '' })}>{label}</Button>)}</div>
      <Load query={list}>{(data) => <>
        <Table label="Receipts" rows={data.rows} rowKey={(row) => row.id} empty={show === 'waiting' ? 'No receipts are waiting.' : 'Nothing here.'} columns={[
          { head: 'Receipt', cell: (row) => <><TextLink to={`/${row.business}/money-out/receipts/${row.id}`}>{row.supplier || words(row.category)}</TextLink><span className="block text-muted-foreground">{day(row.receipt_date)}</span></> },
          ...(readOnly ? [{ head: 'Business', cell: (row: Receipt) => <BusinessName slug={row.business} /> }] : []),
          { head: 'Sent by', wide: true, cell: (row) => row.who },
          { head: 'For', wide: true, cell: (row) => <>{words(row.category)}{row.vehicle_plate && <span className="block text-muted-foreground">{row.vehicle_plate}</span>}</> },
          { head: 'Look at', cell: (row) => <span className="flex flex-wrap gap-1">{row.checks.length > 0 && <Tag strong>{row.checks.length === 1 ? '1 thing to check' : `${row.checks.length} things to check`}</Tag>}{row.needs_owner && row.status === 'waiting' && <Tag>Owner or admin approves</Tag>}</span> },
          { head: 'Amount', number: true, cell: (row) => money(row.amount) },
        ]} />
        <Pager page={page} count={data.count} onPage={(value) => set({ page: String(value || '') })} />
      </>}</Load>
    </Page>
  );
}

export function NewReceipt() {
  const { business } = useBusiness();
  const { person } = useSession();
  const navigate = useNavigate();
  return (
    <Page title="Add a receipt" sub="Take a photo or choose a PDF. The figures are read, and you check them." back={{ to: `/${business}/money-out`, label: 'Money out' }}>
      <ChooseBusiness>{(slug) => <div className="max-w-xl"><ReceiptForm userId={person!.id} business={slug} onSaved={(receipt) => { toast.success('The receipt is saved. Approve it to post it.'); navigate(`/${slug}/money-out/receipts/${receipt.id}`); }} /></div>}</ChooseBusiness>
    </Page>
  );
}

export function ReceiptRecord() {
  const { receipt } = useParams();
  const { business } = useBusiness();
  const query = useRpc<Paged<Receipt>>('finance_receipts', { p_business: business, p_id: receipt });
  return (
    <Page title="Receipt" back={{ to: `/${business}/money-out/receipts`, label: 'Receipts' }}>
      <Load query={query}>{({ rows: [row] }) => (row ? <ReceiptCheck key={row.id + row.status} row={row} /> : <Empty>This receipt was not found.</Empty>)}</Load>
    </Page>
  );
}

function ReceiptCheck({ row }: { row: Receipt }) {
  const navigate = useNavigate();
  const { person } = useSession();
  const { readOnly } = useBusiness();
  const [fields, setFields] = useState({ amount: String(row.amount), vat_amount: String(row.vat_amount), category: row.category, receipt_date: row.receipt_date, supplier: row.supplier ?? '' });
  const set = (key: keyof typeof fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const next = useRpc<Paged<Receipt>>('finance_receipts', { p_business: row.business, p_status: 'waiting', p_page: 0 }, row.status === 'waiting');
  const decide = useMutation({
    mutationFn: ({ approve, note }: { approve: boolean; note?: string }) => {
      const before: Record<string, string> = { amount: String(row.amount), vat_amount: String(row.vat_amount), category: row.category, receipt_date: row.receipt_date, supplier: row.supplier ?? '' };
      const changes = Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== before[key]));
      return rpc('decide_receipt', { p_id: row.id, p_approve: approve, p_note: note ?? null, p_changes: approve ? changes : {} });
    },
    onSuccess: (_, { approve }) => {
      toast.success(approve ? 'Approved and in the ledger' : 'Declined. They have been told why');
      // The next receipt opens, so a pile is cleared without going back.
      const waiting = next.data?.rows.find((item) => item.id !== row.id);
      navigate(`/${row.business}/money-out/receipts${waiting ? `/${waiting.id}` : ''}`);
    },
  });
  const [method, setMethod] = useState('');
  const payBack = useMutation({
    mutationFn: (reference: string) => rpc('reimburse_receipt', { p_id: row.id, p_method: method, p_reference: reference || null }),
    onSuccess: () => toast.success('Marked as paid back'),
  });
  useEffect(() => { window.scrollTo(0, 0); }, [row.id]);
  const blocked = (row.needs_owner && !person?.approver) || (row.mine && !person?.owner);
  const open = row.status === 'waiting' && !readOnly;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <ReceiptPhoto path={row.path} />
      <div className="space-y-4">
        {row.checks.length > 0 && <Panel className="space-y-2 border-foreground">{row.checks.map((check) => <p key={check} className="flex gap-2 text-sm"><AlertTriangle className="h-5 w-5 shrink-0" />{RECEIPT_CHECKS[check] ?? words(check)}</p>)}</Panel>}
        {open ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); decide.mutate({ approve: true }); }}>
            <Panel className="grid gap-4 sm:grid-cols-2">
              <AmountField label="Total paid (KES)" required value={fields.amount} onValue={set('amount')} />
              <AmountField label="VAT in the total" value={fields.vat_amount} onValue={set('vat_amount')} />
              <Choice label="Category" value={fields.category} onValue={set('category')} options={RECEIPT_CATEGORIES} />
              <TextField label="Date on the receipt" type="date" required max={today()} value={fields.receipt_date} onValue={set('receipt_date')} />
              <TextField className="sm:col-span-2" label="Shop or station" value={fields.supplier} onValue={set('supplier')} />
            </Panel>
            {blocked && <p className="text-sm text-muted-foreground">{row.mine ? 'Someone else has to approve your own receipt.' : 'This is above your limit, so the owner or an admin approves it.'}</p>}
            <div className="flex gap-2">
              <BusyButton type="submit" size="lg" className="flex-1" busy={decide.isPending} disabled={blocked}>Approve and post</BusyButton>
              <ReasonDialog trigger={<Button type="button" size="lg" variant="outline">Decline</Button>} title="Decline this receipt" text="They see your reason and can send it again." action="Decline" busy={decide.isPending} onConfirm={(note, close) => decide.mutate({ approve: false, note }, { onSuccess: close })} />
            </div>
          </form>
        ) : <Panel><p className="text-3xl font-semibold tabular-nums">{kes(row.amount)}</p><Facts rows={[['Status', <Tag key="status" strong={row.status === 'waiting'}>{words(row.status)}</Tag>], ['Category', words(row.category)], ['Date', day(row.receipt_date)], ['Shop or station', row.supplier], ['VAT', Number(row.vat_amount) ? kes(row.vat_amount) : null]]} /></Panel>}
        <Panel><Facts rows={[
          ['Business', <BusinessName key="business" slug={row.business} />], ['Sent by', `${row.who}, ${moment(row.created_at)}`], ['Paid with', { ...PAID_WITH, collected_cash: 'Cash they collected', own_money: 'Their own money' }[row.paid_with]], ['Receipt number', row.receipt_number],
          ['Vehicle', row.vehicle_plate], ['Litres', row.litres && `${row.litres}${row.price_per_litre ? ` at KES ${row.price_per_litre}` : ''}`], ['Odometer', row.odometer && `${money(row.odometer)} km`], ['Note', row.note],
          ['Decided by', row.decided_by_name && `${row.decided_by_name}, ${moment(row.decided_at)}`], ['Reason', row.decision_note], ['Paid back', row.reimbursed_at && `${moment(row.reimbursed_at)}${row.reimbursement_reference ? `, ${row.reimbursement_reference}` : ''}`]]} /></Panel>
        {row.status === 'approved' && row.paid_with === 'own_money' && !row.reimbursed_at && !readOnly && (
          <ReasonDialog optional label="Payment reference" trigger={<Button size="lg">Pay back {row.who}</Button>} title={`Pay back ${kes(row.amount)}`} text="Send the money first, then record it here." action="Mark as paid back" busy={payBack.isPending}
            extra={<Choice label="Sent by" required value={method} onValue={setMethod} options={PAY_METHODS} placeholder="Choose" />} onConfirm={(reference, close) => payBack.mutate(reference, { onSuccess: close })} />
        )}
        {row.posted_journal_entry_id && <EntryLines id={row.posted_journal_entry_id} business={row.business} />}
      </div>
    </div>
  );
}
