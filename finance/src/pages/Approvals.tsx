import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { ReceiptPhoto } from '@/components/receipts/ReceiptPhoto';
import { businessName, day, kes, moment, money, rpc, useBusiness, useRpc, words } from '../lib';
import { useSession } from '../session';
import { Amount, BusinessName, BusyButton, Empty, Facts, Load, Page, Panel, ReasonDialog, Section, Table, Tag, TextLink } from '../ui';
import type { Waiting } from '../types';
import { useAccounts } from '../data';
import { EntryLines } from './Ledger';

const KINDS: Record<string, string> = { expense: 'Expense', journal: 'Manual entry', bill: 'Supplier bill', bill_payment: 'Supplier payment', refund: 'Refund', transfer: 'Between businesses', cash_handin: 'Driver cash' };
interface Request {
  id: string; kind: string; business: string; title: string; reason: string; amount: number; status: string; requested_at: string; decided_at: string | null; decision_note: string | null;
  details: Record<string, unknown> & { lines?: Record<string, unknown>[] }; result: { next?: string; journal_entry_id?: string; bill_id?: string } | null;
}
async function sendRefund(request: Request) {
  const { data, error } = await supabase.functions.invoke('refund-payment', { body: { paymentId: request.details.payment_id, amount: request.amount, reason: request.reason, idempotencyKey: request.id } });
  const problem = error ? await (error as { context?: Response }).context?.json?.().catch(() => null) : data;
  if (error || !data?.success) throw new Error(`Approved, but PesaPal did not take the refund. ${problem?.error ?? problem?.message ?? 'Open it again to retry.'}`);
}

export function Approvals() {
  const { business, readOnly } = useBusiness();
  const waiting = useRpc<Waiting[]>('finance_waiting', { p_business: business });
  const decided = useQuery({
    queryKey: ['decided', business],
    queryFn: async () => {
      let query = supabase.from('finance_requests').select('*').neq('status', 'waiting').order('decided_at', { ascending: false }).limit(20);
      if (business !== 'all') query = query.eq('business', business);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return data as Request[];
    },
  });
  return (
    <Page title="Approvals" sub="Everything from both apps that waits for a yes or a no, oldest first.">
      <Load query={waiting}>{(rows) => (
        <Table label="Waiting for a decision" rows={rows} rowKey={(row) => row.kind + row.id} empty="Nothing is waiting." columns={[
          { head: 'What', cell: (row) => <><TextLink to={`/${row.business}/approvals/${row.id}`}>{row.title}</TextLink><span className="block text-muted-foreground">{KINDS[row.kind]}</span></> },
          ...(readOnly ? [{ head: 'Business', cell: (row: Waiting) => <BusinessName slug={row.business} /> }] : []),
          { head: 'Asked by', wide: true, cell: (row) => <>{row.who}<span className="block text-muted-foreground">{moment(row.at)}</span></> },
          { head: 'Who decides', wide: true, cell: (row) => <Tag strong={row.needs_owner}>{row.needs_owner ? 'Owner or admin' : 'Finance, admin or owner'}</Tag> },
          { head: 'Amount', number: true, cell: (row) => money(row.amount) },
        ]} />
      )}</Load>
      <Section title="Decided lately"><Load query={decided}>{(rows) => (
        <Table label="Decided lately" rows={rows} rowKey={(row) => row.id} empty="Nothing decided yet." columns={[
          { head: 'What', cell: (row) => <><TextLink to={`/${row.business}/approvals/${row.id}`}>{row.title}</TextLink><span className="block text-muted-foreground">{KINDS[row.kind]}</span></> },
          { head: 'When', wide: true, cell: (row) => moment(row.decided_at) }, { head: 'Answer', cell: (row) => <Tag>{words(row.status)}</Tag> }, { head: 'Amount', number: true, cell: (row) => money(row.amount) }]} />
      )}</Load></Section>
    </Page>
  );
}

export function ApprovalRecord() {
  const { request: id } = useParams();
  const { business } = useBusiness();
  const waiting = useRpc<Waiting[]>('finance_waiting', { p_business: business });
  const request = useQuery({
    queryKey: ['request', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('finance_requests').select('*').eq('id', id!).maybeSingle();
      if (error) throw new Error(error.message);
      return data as Request | null;
    },
  });
  return (
    <Page title="Approval" back={{ to: `/${business}/approvals`, label: 'Approvals' }}>
      <Load query={waiting}>{(rows) => <Load query={request}>{(details) => {
        const item = rows.find((row) => row.id === id);
        if (item) return <Decision key={item.id} item={item} details={details} next={rows.find((row) => row.id !== id)} />;
        return details ? <Decided request={details} /> : <Empty>This was already decided, or it does not exist.</Empty>;
      }}</Load>}</Load>
    </Page>
  );
}

function RequestLines({ request }: { request: Request }) {
  const accounts = useAccounts();
  const lines = request.details.lines;
  if (!lines) return null;
  const account = (key: unknown) => accounts.data?.find((item) => item.id === key)?.name ?? '';
  return request.kind === 'journal' ? (
    <Table label="Entry lines" rows={lines} rowKey={(line) => JSON.stringify(line)} empty="" columns={[{ head: 'Account', cell: (line) => account(line.account_id) }, { head: 'Debit', number: true, cell: (line) => (Number(line.debit) ? money(line.debit) : '') }, { head: 'Credit', number: true, cell: (line) => (Number(line.credit) ? money(line.credit) : '') }]} />
  ) : (
    <Table label="Bill items" rows={lines} rowKey={(line) => JSON.stringify(line)} empty="" columns={[{ head: 'Item', cell: (line) => <>{String(line.description)}<span className="block text-muted-foreground">{account(line.expense_account_id)}</span></> }, { head: 'Amount', number: true, cell: (line) => money(Number(line.quantity) * Number(line.unit_price) + Number(line.tax_amount ?? 0)) }]} />
  );
}
const extraFacts = (request: Request | null): [string, React.ReactNode][] => request ? [
  ['Paid with', words(request.details.method as string)], ['Reference', request.details.reference as string], ['For', request.details.for_business ? businessName(request.details.for_business as string) : null],
  ['Entry date', day((request.details.entry_date ?? request.details.issue_date) as string)], ['Due', day(request.details.due_date as string)], ['Bill number', request.details.supplier_number as string],
  ['Payment', request.details.payment_id ? <TextLink key="payment" to={`/${request.business}/money-in/${request.details.payment_id}`}>Open the payment</TextLink> : null],
  ['Bill', request.details.bill_id ? <TextLink key="bill" to={`/${request.business}/money-out/bills/${request.details.bill_id}`}>Open the bill</TextLink> : null],
] : [];

function Decision({ item, details, next }: { item: Waiting; details: Request | null; next?: Waiting }) {
  const navigate = useNavigate();
  const { person } = useSession();
  const { business, readOnly } = useBusiness();
  const receipt = useQuery({
    queryKey: ['receipt-of', item.id], enabled: item.kind === 'expense',
    queryFn: async () => (await supabase.from('expense_receipts').select('id, path').eq('expense_id', item.id).maybeSingle()).data as { id: string; path: string } | null,
  });
  const decide = useMutation({
    mutationFn: async ({ approve, note }: { approve: boolean; note: string }) => {
      if (item.kind === 'cash_handin') return rpc('decide_cash_handin', { p_id: item.id, p_confirm: approve, p_note: note || null });
      if (item.kind === 'expense') {
        if (receipt.data) return rpc('decide_receipt', { p_id: receipt.data.id, p_approve: approve, p_note: note || null, p_changes: {} });
        return rpc(approve ? 'approve_and_post_expense' : 'reject_unposted_expense', { p_expense_id: item.id });
      }
      const result = await rpc<Request>('finance_decide', { p_id: item.id, p_approve: approve, p_note: note || null });
      if (result.result?.next === 'refund-payment') await sendRefund(result).catch((error: Error) => { toast.error(error.message, { duration: 15_000 }); });
      return result;
    },
    onSuccess: (_, { approve }) => { toast.success(approve ? 'Approved' : 'Declined'); navigate(`/${business}/approvals${next ? `/${next.id}` : ''}`); },
  });
  const own = item.mine && !person?.owner && (item.needs_owner || item.kind === 'expense');
  const blocked = own || (item.needs_owner && !person?.approver);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel>
        <p className="text-sm text-muted-foreground">{KINDS[item.kind]}</p><p className="text-lg font-semibold">{item.title}</p>
        <div className="mt-2"><Amount value={item.amount} /></div>
        <Facts rows={[['Business', <BusinessName key="business" slug={item.business} />], ['Reason', item.detail], ['Asked by', item.who], ['When', moment(item.at)], ['Date', day(item.day)], ...extraFacts(details)]} />
        {readOnly ? <p className="pt-4"><TextLink to={`/${item.business}/approvals/${item.id}`}>{`Open in ${businessName(item.business)} to decide`}</TextLink></p> : (
          <div className="space-y-3 pt-4">
            {blocked && <p className="text-sm text-muted-foreground">{own ? 'Someone else has to approve your own request.' : 'The owner or an admin approves this.'}</p>}
            <div className="flex gap-2">
              <BusyButton size="lg" className="flex-1" busy={decide.isPending} disabled={blocked || (item.kind === 'expense' && receipt.isPending)} onClick={() => decide.mutate({ approve: true, note: '' })}>{item.kind === 'cash_handin' ? 'I received this cash' : 'Approve'}</BusyButton>
              <ReasonDialog trigger={<Button size="lg" variant="outline">Decline</Button>} title="Decline this" text="The person who asked sees your reason." action="Decline" busy={decide.isPending} onConfirm={(note, close) => decide.mutate({ approve: false, note }, { onSuccess: close })} />
            </div>
          </div>
        )}
      </Panel>
      <div className="space-y-4">
        {receipt.data && <><ReceiptPhoto path={receipt.data.path} /><p><TextLink to={`/${item.business}/money-out/receipts/${receipt.data.id}`}>Check or correct the figures</TextLink></p></>}
        {details && <RequestLines request={details} />}
        {typeof details?.details.receipt_id === 'string' && <ReceiptPhoto path={details.details.receipt_id} />}
      </div>
    </div>
  );
}

function Decided({ request }: { request: Request }) {
  const pesapal = request.status === 'approved' && request.result?.next === 'refund-payment';
  const sent = useQuery({
    queryKey: ['refund-state', request.id], enabled: pesapal,
    queryFn: async () => {
      const { data, error } = await supabase.from('provider_refund_requests').select('id, status, provider_message').eq('idempotency_key', request.id).maybeSingle();
      if (error) throw new Error(error.message);
      return data as { id: string; status: string; provider_message: string | null } | null;
    },
  });
  const send = useMutation({ mutationFn: () => sendRefund(request), onSuccess: () => toast.success('PesaPal has the refund') });
  const done = useMutation({
    mutationFn: async (reference: string) => {
      const { data, error } = await supabase.functions.invoke('refund-payment', { body: { action: 'confirm-completed', refundRequestId: sent.data!.id, evidenceReference: reference } });
      if (error || !data?.success) throw new Error(data?.error ?? 'It was not saved. Try again.');
    },
    onSuccess: () => toast.success('The refund is in the ledger'),
  });
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel>
        <p className="text-sm text-muted-foreground">{KINDS[request.kind]}</p><p className="text-lg font-semibold">{request.title}</p><div className="mt-2"><Amount value={request.amount} /></div>
        <Facts rows={[['Answer', <Tag key="status">{words(request.status)}</Tag>], ['Business', <BusinessName key="business" slug={request.business} />], ['Reason', request.reason], ['Asked', moment(request.requested_at)], ['Decided', moment(request.decided_at)], ['Note', request.decision_note], ...extraFacts(request),
          ['Sent by', request.result?.next === 'source-app' && `${businessName(request.business)}, within a minute of the approval`], ['PesaPal', pesapal && !sent.isPending ? words(sent.data?.status) || 'Not sent yet' : null], ['PesaPal says', sent.data?.provider_message]]} />
        {pesapal && !sent.isPending && !sent.data && <div className="pt-4"><BusyButton size="lg" busy={send.isPending} onClick={() => send.mutate()}>Send the refund to PesaPal</BusyButton></div>}
        {sent.data?.status === 'processing' && <div className="pt-4"><ReasonDialog label="PesaPal or M-Pesa reference" trigger={<Button size="lg">The refund has arrived</Button>} title="Confirm the refund" text={`Check in PesaPal that ${kes(request.amount)} was sent, then add the reference.`} action="Confirm" busy={done.isPending} onConfirm={(reference, close) => done.mutate(reference, { onSuccess: close })} /></div>}
      </Panel>
      <div className="space-y-4"><RequestLines request={request} />{request.result?.journal_entry_id && <EntryLines id={request.result.journal_entry_id} business={request.business} />}</div>
    </div>
  );
}
