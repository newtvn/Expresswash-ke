import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Mail } from '@/components/icons';
import { toast } from 'sonner';
import { day, kes, moment, money, rpc, useBusiness, useRpc, words } from '../lib';
import { Amount, BusinessName, BusyButton, Empty, Facts, Load, Page, Panel, Section, Table, Tag, TextField, TextLink, Tile, Tiles } from '../ui';
import type { MoneyOwed, OwedRow } from '../types';
import { EntryLines } from './Ledger';

const recent = (row: OwedRow) => !!row.last_reminder_at && Date.now() - new Date(row.last_reminder_at).getTime() < 3 * 24 * 60 * 60_000;
function Reminder({ row, big }: { row: OwedRow; big?: boolean }) {
  const send = useMutation({ mutationFn: () => rpc('finance_send_reminder', { p_invoice: row.id }), onSuccess: () => toast.success(`A reminder is on its way to ${row.customer_name}`) });
  if (recent(row)) return <span className="text-sm text-muted-foreground">Reminded {day(row.last_reminder_at)}</span>;
  return <BusyButton size={big ? 'lg' : 'sm'} variant={big ? 'default' : 'outline'} busy={send.isPending} onClick={() => send.mutate()}><Mail className="mr-2 h-4 w-4" />Send a reminder</BusyButton>;
}
const Late = ({ days }: { days: number }) => <Tag strong={days > 30}>{days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} late` : 'Not late'}</Tag>;

export function MoneyOwedPage() {
  const { business, readOnly } = useBusiness();
  const [search, setSearch] = useState('');
  const query = useRpc<MoneyOwed>('finance_money_owed', { p_business: business });
  return (
    <Page title="Money owed" sub="Open invoices, oldest first.">
      <Load query={query}>{(data) => {
        const rows = data.rows.filter((row) => `${row.customer_name} ${row.invoice_number} ${row.customer_phone ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));
        return <>
          <Tiles>
            <Tile label="Everything owed" value={kes(data.total)} /><Tile label="0 to 30 days" value={kes(data.ages.d30)} /><Tile label="31 to 60 days" value={kes(data.ages.d60)} />
            <Tile label="61 to 90 days" value={kes(data.ages.d90)} /><Tile label="Over 90 days" value={kes(data.ages.over)} />
          </Tiles>
          <TextField className="max-w-sm" label="Search" type="search" placeholder="Customer or invoice" value={search} onValue={setSearch} />
          <Table label="Open invoices" rows={rows} rowKey={(row) => row.id} empty={data.rows.length ? 'No invoice matches your search.' : 'Nobody owes anything.'} columns={[
            { head: 'Customer', cell: (row) => <><TextLink to={`/${row.business}/money-owed/${row.id}`}>{row.customer_name}</TextLink><span className="block text-muted-foreground">{row.invoice_number}</span></> },
            ...(readOnly ? [{ head: 'Business', cell: (row: OwedRow) => <BusinessName slug={row.business} /> }] : []),
            { head: 'Due', wide: true, cell: (row) => day(row.due_on) }, { head: 'Age', cell: (row) => <Late days={row.days_late} /> },
            { head: 'Left to pay', number: true, cell: (row) => money(row.balance) },
            ...(readOnly ? [] : [{ head: 'Reminder', wide: true, cell: (row: OwedRow) => <Reminder row={row} /> }]),
          ]} />
        </>;
      }}</Load>
    </Page>
  );
}

export function InvoiceRecord() {
  const { invoice } = useParams();
  const { business, readOnly } = useBusiness();
  const query = useRpc<MoneyOwed>('finance_money_owed', { p_business: business, p_id: invoice });
  return (
    <Page title="Invoice" back={{ to: `/${business}/money-owed`, label: 'Money owed' }}>
      <Load query={query}>{({ rows: [row] }) => !row ? <Empty>This invoice was not found.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel>
            <p className="text-sm text-muted-foreground">Left to pay</p><Amount value={row.balance} />
            <Facts rows={[['Invoice', row.invoice_number], ['Business', <BusinessName key="business" slug={row.business} />], ['Customer', row.customer_name], ['Phone', row.customer_phone], ['Email', row.customer_email], ['Order', row.order_tracking_code], ['Sent', moment(row.issued_at)], ['Due', day(row.due_on)],
              ['Status', Number(row.balance) > 0 ? <Late key="late" days={row.days_late} /> : words(row.status)], ['Before VAT', kes(row.subtotal)], ['Discount', Number(row.discount) ? kes(row.discount) : null], ['VAT', Number(row.vat_amount) ? kes(row.vat_amount) : null], ['Total', kes(row.total)], ['Paid', kes(row.paid_amount)], ['Note', row.notes]]} />
            {!readOnly && Number(row.balance) > 0 && <div className="pt-4"><Reminder row={row} big /></div>}
          </Panel>
          <div className="space-y-6">
            {row.items?.length > 0 && <Section title="What it is for"><Table label="Invoice items" rows={row.items} rowKey={(item) => JSON.stringify(item)} empty="No items." columns={[
              { head: 'Item', cell: (item) => String(item.description ?? item.name ?? 'Item') }, { head: 'Quantity', number: true, cell: (item) => money(item.quantity ?? 1) }, { head: 'Amount', number: true, cell: (item) => money(item.total ?? item.totalPrice ?? item.total_price ?? item.amount) }]} /></Section>}
            {row.entry_id && <EntryLines id={row.entry_id} business={row.business} />}
          </div>
        </div>
      )}</Load>
    </Page>
  );
}
