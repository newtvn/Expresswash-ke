import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { kes, moment, money, PAY_METHODS, rpc, useBusiness, useDates, useFilters, useRpc, words } from '../lib';
import { Amount, AmountField, BusinessName, Choice, DateRange, Empty, Facts, Load, Page, Pager, Panel, ReasonDialog, Table, Tag, TextField, TextLink, Tile, Tiles } from '../ui';
import type { MoneyIn, Paged } from '../types';
import { EntryLines } from './Ledger';

export function MoneyInList() {
  const { business, readOnly } = useBusiness();
  const { from, to } = useDates();
  const { get, set } = useFilters({});
  const page = Number(get('page')) || 0;
  const list = useRpc<Paged<MoneyIn>>('finance_money_in', { p_business: business, p_from: from, p_to: to, p_search: get('search') || null, p_page: page });
  return (
    <Page title="Money in" sub="Every payment from both apps, and the entry it made.">
      <DateRange><TextField className="w-full sm:w-64" label="Search" type="search" placeholder="Customer, order or reference" defaultValue={get('search')} onValue={(value) => set({ search: value, page: '' })} /></DateRange>
      <Load query={list}>{(data) => <>
        <Tiles><Tile label="Received" value={kes(data.total)} /><Tile label="Payments" value={data.count} /></Tiles>
        <Table label="Payments" rows={data.rows} rowKey={(row) => row.id} empty="No payments in these dates." columns={[
          { head: 'When', cell: (row) => <TextLink to={`/${row.business}/money-in/${row.id}`}>{moment(row.at)}</TextLink> },
          ...(readOnly ? [{ head: 'Business', cell: (row: MoneyIn) => <BusinessName slug={row.business} /> }] : []),
          { head: 'For', cell: (row) => <>{words(row.what) || 'Payment'}{row.who && <span className="block text-muted-foreground">{row.who}</span>}</> },
          { head: 'Paid with', wide: true, cell: (row) => <>{words(row.method)}{row.reference && <span className="block break-all text-muted-foreground">{row.reference}</span>}</> },
          { head: 'Status', wide: true, cell: (row) => (row.on_statement ? <Tag>On the statement</Tag> : row.entry_id ? <Tag>In the ledger</Tag> : <Tag strong>Not in the ledger</Tag>) },
          { head: 'Amount', number: true, cell: (row) => money(row.amount) },
        ]} />
        <Pager page={page} count={data.count} onPage={(value) => set({ page: String(value || '') })} />
      </>}</Load>
    </Page>
  );
}

export function MoneyInRecord() {
  const { payment } = useParams();
  const { business, readOnly } = useBusiness();
  const query = useRpc<Paged<MoneyIn>>('finance_money_in', { p_business: business, p_from: null, p_to: null, p_id: payment });
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const refund = useMutation({
    mutationFn: ({ row, reason }: { row: MoneyIn; reason: string }) => rpc('finance_request', {
      p_kind: 'refund', p_business: row.business, p_title: `Refund ${row.who ?? ''}, ${row.what ?? 'payment'}`.replace(/\s+,/, ','), p_reason: reason, p_amount: Number(amount),
      p_details: { payment_id: row.id, ...(method && { method }), ...(reference && { reference }) },
    }),
    onSuccess: () => toast.success('The refund is waiting for approval'),
  });
  return (
    <Page title="Payment" back={{ to: `/${business}/money-in`, label: 'Money in' }}>
      <Load query={query}>{({ rows: [row] }) => !row ? <Empty>This payment was not found.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel>
            <Amount value={row.amount} />
            <Facts rows={[['When', moment(row.at)], ['Business', <BusinessName key="business" slug={row.business} />], ['From', row.who], ['For', words(row.what)], ['Paid with', words(row.method)], ['Reference', row.reference],
              ['Statement', row.on_statement ? 'Matched' : 'Not matched yet'], ['Invoice', row.invoice_id && <TextLink to={`/${row.business}/money-owed/${row.invoice_id}`}>Open the invoice</TextLink>]]} />
            {row.kind === 'payment' && !readOnly && (
              <div className="pt-4">
                <ReasonDialog trigger={<Button variant="outline">Refund</Button>} title="Refund this payment" text="It goes to Approvals. Nothing is sent until it is approved." action="Ask for approval" busy={refund.isPending}
                  onConfirm={(reason, close) => refund.mutate({ row, reason }, { onSuccess: close })}
                  extra={<>
                    <AmountField label="Amount (KES)" value={amount} max={row.amount} required onValue={setAmount} hint={`Up to ${kes(row.amount)}. PesaPal payments go back the way they came.`} />
                    <Choice label="Send it back by" value={method} onValue={setMethod} options={PAY_METHODS} placeholder="The way it was paid" />
                    <TextField label="Reference (if already sent)" value={reference} onValue={setReference} />
                  </>} />
              </div>
            )}
            {row.kind === 'event' && <p className="pt-4 text-sm text-muted-foreground">This payment belongs to Goalhub. A refund is asked for in Goalhub and waits for a decision under Approvals.</p>}
          </Panel>
          {row.entry_id ? <EntryLines id={row.entry_id} business={row.business} /> : <Panel>This payment is not in the ledger yet. <TextLink to={`/${row.business}/reconcile/stuck`}>See what is stuck</TextLink></Panel>}
        </div>
      )}</Load>
    </Page>
  );
}
