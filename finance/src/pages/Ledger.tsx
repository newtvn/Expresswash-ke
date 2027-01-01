import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Plus, Trash2 } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { day, moment, money, rpc, today, useBusiness, useDates, useFilters, useRpc, words } from '../lib';
import { useSession } from '../session';
import { BusinessName, BusyButton, Choice, ChooseBusiness, DateRange, Empty, Facts, Load, Page, Pager, Panel, ReasonDialog, Section, Table, Tag, TextField, TextLink } from '../ui';
import { accountOptions, useAccounts } from '../data';
import type { Entry, Paged } from '../types';

function Lines({ entry }: { entry: Entry }) {
  return (
    <Table label="Entry lines" rows={entry.lines} rowKey={(line) => `${line.code}-${line.debit}-${line.credit}-${line.description}`} empty="No lines." foot={['Total', money(entry.amount), money(entry.amount)]} columns={[
      { head: 'Account', cell: (line) => <>{line.account}<span className="block text-muted-foreground">{[line.code, line.description].filter(Boolean).join(', ')}</span></> },
      { head: 'Debit', number: true, cell: (line) => (Number(line.debit) ? money(line.debit) : '') },
      { head: 'Credit', number: true, cell: (line) => (Number(line.credit) ? money(line.credit) : '') },
    ]} />
  );
}
export function EntryLines({ id, business }: { id: string; business: string }) {
  const query = useRpc<Paged<Entry>>('finance_ledger', { p_business: business, p_from: null, p_to: null, p_id: id });
  return (
    <Load query={query}>{({ rows: [entry] }) => entry ? (
      <Section title="In the ledger"><Lines entry={entry} /><p className="text-sm"><TextLink to={`/${business}/ledger/${entry.id}`}>{`Entry ${entry.number}`}</TextLink>, {day(entry.date)}</p></Section>
    ) : null}</Load>
  );
}

export function Ledger() {
  const { business, readOnly } = useBusiness();
  const navigate = useNavigate();
  const { from, to } = useDates();
  const { get, set } = useFilters({});
  const page = Number(get('page')) || 0;
  const accounts = useAccounts();
  const code = get('account');
  const account = accounts.data?.find((item) => item.code === code)?.id;
  const list = useRpc<Paged<Entry>>('finance_ledger', { p_business: business, p_from: from, p_to: to, p_search: get('search') || null, p_account: account ?? null, p_page: page }, !code || !!account);
  return (
    <Page title="Ledger" sub="Every entry behind every figure. Entries are never edited, only reversed." actions={!readOnly && <Button size="lg" onClick={() => navigate('new')}><Plus className="mr-2 h-4 w-4" />Manual entry</Button>}>
      <DateRange>
        <TextField className="w-full sm:w-56" label="Search" type="search" placeholder="Number or words" defaultValue={get('search')} onValue={(value) => set({ search: value, page: '' })} />
        <Choice className="w-full sm:w-60" label="Account" value={code} onValue={(value) => set({ account: value, page: '' })} placeholder="All accounts" options={(accounts.data ?? []).map((item): [string, string] => [item.code, `${item.code} ${item.name}`])} />
      </DateRange>
      <Load query={list}>{(data) => <>
        <Table label="Ledger entries" rows={data.rows} rowKey={(row) => row.id} empty="No entries in these dates." columns={[
          { head: 'Date', cell: (row) => <TextLink to={`/${row.business ?? business}/ledger/${row.id}`}>{day(row.date)}</TextLink> },
          ...(readOnly ? [{ head: 'Business', cell: (row: Entry) => <BusinessName slug={row.business} /> }] : []),
          { head: 'What', cell: (row) => <>{row.memo || words(row.source)}<span className="block text-muted-foreground">{row.number}</span></> },
          { head: 'Accounts', wide: true, cell: (row) => <span className="text-muted-foreground">{[...new Set(row.lines.map((line) => line.account))].join(', ')}</span> },
          { head: 'Amount', number: true, cell: (row) => <>{money(row.amount)}{row.status === 'reversed' && <span className="block"><Tag>Reversed</Tag></span>}</> },
        ]} />
        <Pager page={page} count={data.count} onPage={(value) => set({ page: String(value || '') })} />
      </>}</Load>
    </Page>
  );
}

export function EntryRecord() {
  const { entry: id } = useParams();
  const { business, readOnly } = useBusiness();
  const navigate = useNavigate();
  const query = useRpc<Paged<Entry>>('finance_ledger', { p_business: business, p_from: null, p_to: null, p_id: id });
  const [date, setDate] = useState(today());
  const reverse = useMutation({ mutationFn: (reason: string) => rpc<string | Record<string, unknown>>('finance_reverse', { p_entry: id, p_date: date, p_reason: reason }) });
  return (
    <Page title="Ledger entry" back={{ to: `/${business}/ledger`, label: 'Ledger' }}>
      <Load query={query}>{({ rows: [entry] }) => !entry ? <Empty>This entry was not found.</Empty> : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Lines entry={entry} />
          <Panel>
            <Facts rows={[['Number', entry.number], ['Date', day(entry.date)], ['Business', <BusinessName key="business" slug={entry.business} />], ['What', entry.memo], ['From', words(entry.source)], ['Saved by', entry.created_by ?? 'Automatic'], ['Saved', moment(entry.created_at)],
              ['Status', entry.status === 'reversed' ? 'Reversed' : 'Posted'], ['Linked entry', entry.reversed_by && <TextLink to={`/${entry.business}/ledger/${entry.reversed_by}`}>Open it</TextLink>]]} />
            {!readOnly && entry.status === 'posted' && (
              <div className="pt-4">
                <ReasonDialog trigger={<Button variant="outline">Reverse this entry</Button>} title="Reverse this entry" text="A second entry cancels this one. Both stay in the ledger." action="Reverse" busy={reverse.isPending}
                  extra={<TextField label="Date of the reversal" type="date" max={today()} value={date} required onValue={setDate} />}
                  onConfirm={(reason, close) => reverse.mutate(reason, { onSuccess: () => { close(); toast.success('The entry is reversed'); navigate(`/${business}/ledger`); } })} />
              </div>
            )}
          </Panel>
        </div>
      )}</Load>
    </Page>
  );
}

const newLine = () => ({ key: crypto.randomUUID(), account_id: '', debit: '', credit: '', description: '' });
export function NewEntry() {
  const { business } = useBusiness();
  return (
    <Page title="Manual entry" sub="For things no app records, such as opening balances. The owner or an admin approves every manual entry, and never their own unless they are the owner." back={{ to: `/${business}/ledger`, label: 'Ledger' }}>
      <ChooseBusiness>{(slug) => <EntryForm business={slug} />}</ChooseBusiness>
    </Page>
  );
}
function EntryForm({ business }: { business: string }) {
  const navigate = useNavigate();
  const { person } = useSession();
  const accounts = useAccounts();
  const options = useMemo(() => accountOptions(accounts.data), [accounts.data]);
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  const [lines, setLines] = useState(() => [newLine(), newLine()]);
  const sum = (key: 'debit' | 'credit') => Math.round(lines.reduce((total, line) => total + (Number(line[key]) || 0), 0) * 100) / 100;
  const difference = Math.round((sum('debit') - sum('credit')) * 100) / 100;
  const used = lines.filter((line) => line.account_id || line.debit || line.credit);
  const ready = difference === 0 && sum('debit') > 0 && used.length > 1 && used.every((line) => line.account_id);
  const change = (key: string, values: Partial<ReturnType<typeof newLine>>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...values } : line)));
  const save = useMutation({
    mutationFn: () => rpc<{ status: string }>('finance_request', { p_kind: 'journal', p_business: business, p_title: title, p_reason: reason, p_amount: sum('debit'), p_details: {
      entry_date: date, lines: used.map((line) => ({ account_id: line.account_id, debit: Number(line.debit) || 0, credit: Number(line.credit) || 0, description: line.description || title })) } }),
    onSuccess: (result) => { toast.success(result.status === 'approved' ? 'The entry is in the ledger' : 'Sent for approval'); navigate(`/${business}/${result.status === 'approved' ? 'ledger' : 'approvals'}`); },
  });
  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Panel className="grid gap-4 sm:grid-cols-2">
        <TextField label="What is it?" required maxLength={200} value={title} onValue={setTitle} />
        <TextField label="Date" type="date" required max={today()} value={date} onValue={setDate} />
        <TextField className="sm:col-span-2" label="Why is it needed?" required maxLength={1000} value={reason} onValue={setReason} />
      </Panel>
      <div className="space-y-3">
        {lines.map((line, index) => (
          <Panel key={line.key} className="grid items-end gap-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto]">
            <Choice label={`Account ${index + 1}`} value={line.account_id} placeholder="Choose" options={options} onValue={(value) => change(line.key, { account_id: value })} />
            {(['debit', 'credit'] as const).map((side) => <label key={side} className="text-sm font-medium">{words(side)}
              <Input className="mt-1.5 h-11 rounded-xl" type="number" inputMode="decimal" min="0" step="0.01" value={line[side]} onChange={(event) => change(line.key, { [side]: event.target.value, [side === 'debit' ? 'credit' : 'debit']: '' })} /></label>)}
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label={`Remove line ${index + 1}`} disabled={lines.length < 3} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}><Trash2 className="h-4 w-4" /></Button>
          </Panel>
        ))}
        <Button type="button" variant="outline" onClick={() => setLines((current) => [...current, newLine()])}><Plus className="mr-2 h-4 w-4" />Add a line</Button>
      </div>
      <p role="status" className="tabular-nums">{difference === 0 ? `Debits and credits are equal: ${money(sum('debit'))}` : `The two sides differ by ${money(Math.abs(difference))}`}</p>
      <BusyButton type="submit" size="lg" busy={save.isPending} disabled={!ready}>{person?.owner ? 'Save the entry' : 'Send for approval'}</BusyButton>
    </form>
  );
}
