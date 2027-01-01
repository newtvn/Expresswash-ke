import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { businessName, kes, moment, rpc, useFilters, useRpc, words } from '../lib';
import { useSession } from '../session';
import { AmountField, BusinessName, BusyButton, Choice, Empty, Load, Page, Pager, Panel, ReasonDialog, Section, Table, Tag, TextField } from '../ui';
import type { Account, Settings } from '../types';
import { useAccounts } from '../data';

const TABS: Record<string, string> = { accounts: 'Accounts', limits: 'Approval limits', vat: 'VAT and start date', people: 'People' };
export function SettingsPage() {
  const { tab = 'accounts' } = useParams();
  const { person } = useSession();
  return (
    <Page title="Settings" sub={person?.owner ? undefined : 'Only the owner changes limits, VAT and people.'}>
      <nav aria-label="Settings" className="flex flex-wrap gap-2">{Object.entries(TABS).map(([key, label]) => <Button key={key} asChild variant={key === tab ? 'default' : 'outline'}><Link to={`/settings/${key}`} aria-current={key === tab ? 'page' : undefined}>{label}</Link></Button>)}</nav>
      {tab === 'accounts' ? <Accounts /> : tab === 'people' ? <People /> : tab === 'limits' || tab === 'vat' ? <BusinessSettings tab={tab} /> : <Empty>This page does not exist.</Empty>}
    </Page>
  );
}

const TYPES = { asset: 'What we have', liability: 'What we owe', equity: 'Owner', income: 'Income', expense: 'Costs' };
function Accounts() {
  const accounts = useAccounts();
  const [form, setForm] = useState({ name: '', type: '', code: '' });
  const save = useMutation({
    mutationFn: (values: { id?: string; name: string; type?: string; code: string; active: boolean }) => rpc('finance_save_account', { p_id: values.id ?? null, p_name: values.name, p_type: values.type ?? null, p_code: values.code, p_active: values.active }),
    onSuccess: () => { setForm({ name: '', type: '', code: '' }); toast.success('Saved'); },
  });
  return <>
    <form onSubmit={(event) => { event.preventDefault(); save.mutate({ ...form, active: true }); }}><Panel className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
      <TextField label="New account" required maxLength={100} value={form.name} onValue={(name) => setForm({ ...form, name })} />
      <Choice label="Type" required placeholder="Choose" options={TYPES} value={form.type} onValue={(type) => setForm({ ...form, type })} />
      <TextField label="Four digit code" required inputMode="numeric" pattern="[1-9][0-9]{3}" value={form.code} onValue={(code) => setForm({ ...form, code })} />
      <BusyButton type="submit" size="lg" busy={save.isPending && !save.variables?.id}>Add</BusyButton>
    </Panel></form>
    <Load query={accounts}>{(rows) => <Table label="Accounts" rows={rows} rowKey={(row) => row.id} empty="No accounts." columns={[
      { head: 'Code', cell: (row) => row.code }, { head: 'Name', cell: (row) => row.name }, { head: 'Type', wide: true, cell: (row) => TYPES[row.account_type as keyof typeof TYPES] },
      { head: 'In use', cell: (row: Account) => row.system_key ? <span className="text-sm text-muted-foreground">Always</span> : <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate({ id: row.id, name: row.name, code: row.code, active: !row.active })}>{row.active ? 'Stop using' : 'Use again'}</Button> }]} />}</Load>
  </>;
}

const useSettings = () => useQuery({
  queryKey: ['settings'],
  queryFn: async () => {
    const { data, error } = await supabase.from('finance_settings').select('*').order('business');
    if (error) throw new Error(error.message);
    return data as Settings[];
  },
});
function BusinessSettings({ tab }: { tab: 'limits' | 'vat' }) {
  const settings = useSettings();
  return <Load query={settings}>{(rows) => <div className="grid items-start gap-4 lg:grid-cols-2">{rows.map((row) => <SettingsForm key={row.business + tab} row={row} tab={tab} />)}</div>}</Load>;
}
function SettingsForm({ row, tab }: { row: Settings; tab: 'limits' | 'vat' }) {
  const { person } = useSession();
  const [form, setForm] = useState({ approval_limit: String(row.approval_limit), vat_registered: row.vat_registered ? 'yes' : 'no', vat_rate: String(row.vat_rate), vat_pin: row.vat_pin ?? '', ledger_start_date: row.ledger_start_date ?? '' });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () => rpc('finance_save_settings', { p_business: row.business, p_settings: tab === 'limits' ? { approval_limit: Number(form.approval_limit) }
      : { vat_registered: form.vat_registered === 'yes', vat_rate: Number(form.vat_rate), vat_pin: form.vat_pin, ledger_start_date: form.ledger_start_date } }),
    onSuccess: () => toast.success(`Saved for ${businessName(row.business)}`),
  });
  const off = !person?.owner;
  return (
    <form onSubmit={(event) => { event.preventDefault(); save.mutate(); }}><Panel className="space-y-4">
      <h2 className="text-lg font-semibold"><BusinessName slug={row.business} /></h2>
      {tab === 'limits' ? (
        <AmountField label="Finance can approve up to (KES)" required disabled={off} value={form.approval_limit} onValue={set('approval_limit')} hint={`Now ${kes(row.approval_limit)}. Above this, and for every manual entry, the owner or an admin approves.`} />
      ) : <>
        <Choice label="Registered for VAT" disabled={off} value={form.vat_registered} onValue={set('vat_registered')} options={{ yes: 'Yes', no: 'No' }} />
        {form.vat_registered === 'yes' && <><AmountField label="VAT rate (%)" disabled={off} max="100" value={form.vat_rate} onValue={set('vat_rate')} /><TextField label="KRA PIN" disabled={off} pattern="[A-Za-z][0-9]{9}[A-Za-z]" title="One letter, nine numbers and one letter" value={form.vat_pin} onValue={set('vat_pin')} /></>}
        <TextField label="Books start on" type="date" disabled={off} value={form.ledger_start_date} onValue={set('ledger_start_date')} hint="Payments before this day stay out of the ledger. Add opening balances as a manual entry." />
      </>}
      {!off && <BusyButton type="submit" size="lg" busy={save.isPending}>Save</BusyButton>}
    </Panel></form>
  );
}

interface PersonRow { id: string; name: string; email: string; role: string; last_login_at: string | null }
function People() {
  const { person } = useSession();
  const people = useRpc<PersonRow[]>('finance_people');
  const [email, setEmail] = useState('');
  const change = useMutation({ mutationFn: (values: { email: string; access: boolean }) => rpc('finance_set_person', { p_email: values.email, p_access: values.access }), onSuccess: (_, { access }) => { setEmail(''); toast.success(access ? 'They can sign in to the portal now' : 'Their access is removed'); } });
  return <>
    {person?.owner && <form onSubmit={(event) => { event.preventDefault(); change.mutate({ email, access: true }); }}><Panel className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
      <TextField label="Add a finance manager" type="email" required value={email} onValue={setEmail} hint="They first make an account on the Expresswash site with this email." /><BusyButton type="submit" size="lg" busy={change.isPending}>Give access</BusyButton></Panel></form>}
    <Load query={people}>{(rows) => <Table label="People" rows={rows} rowKey={(row) => row.id} empty="Nobody has access yet." columns={[
      { head: 'Name', cell: (row) => <>{row.name}<span className="block text-muted-foreground">{row.email}</span></> }, { head: 'Access', cell: (row) => <Tag strong={row.role === 'super_admin'}>{{ super_admin: 'Owner', admin: 'Admin' }[row.role] ?? 'Finance manager'}</Tag> },
      { head: 'Last sign-in', wide: true, cell: (row) => moment(row.last_login_at) || 'Not yet' },
      ...(person?.owner ? [{ head: 'Change', cell: (row: PersonRow) => row.role === 'finance' && <ReasonDialog optional trigger={<Button size="sm" variant="outline">Remove</Button>} title={`Remove ${row.name}`} text="They can no longer open the portal. What they did stays in the history." action="Remove access" busy={change.isPending} onConfirm={(_, close) => change.mutate({ email: row.email, access: false }, { onSuccess: close })} /> }] : [])]} />}</Load>
  </>;
}

interface HistoryRow { id: number; at: string; who_name: string | null; business: string | null; action: string; subject: string | null; detail: Record<string, unknown> | null }
const HIDDEN = new Set(['id', 'kind', 'before', 'after', 'changes']);
const describe = (detail: HistoryRow['detail']) => Object.entries(detail ?? {}).filter(([key, value]) => !HIDDEN.has(key) && value !== null && value !== '' && typeof value !== 'object').map(([key, value]) => `${words(key)}: ${key === 'amount' ? kes(value) : String(value)}`).join(', ');
const changed = (detail: HistoryRow['detail']) => {
  const before = (detail?.before ?? {}) as Record<string, unknown>; const after = (detail?.after ?? detail?.changes ?? {}) as Record<string, unknown>;
  return Object.keys(after).filter((key) => key in before && !key.startsWith('updated') && String(before[key]) !== String(after[key])).map((key) => `${words(key)}: ${before[key] ?? 'empty'} to ${after[key] ?? 'empty'}`).join(', ');
};
export function History() {
  const { get, set } = useFilters({});
  const page = Number(get('page')) || 0;
  const business = get('business');
  const query = useQuery({
    queryKey: ['history', business, page],
    queryFn: async () => {
      let rows = supabase.from('finance_history').select('*', { count: 'exact' }).order('at', { ascending: false }).range(page * 50, page * 50 + 49);
      if (business) rows = rows.eq('business', business);
      const { data, error, count } = await rows;
      if (error) throw new Error(error.message);
      return { rows: data as HistoryRow[], count: count ?? 0 };
    },
  });
  return (
    <Page title="History" sub="Who did what, and when. Nobody can change or delete this, not even the owner.">
      <Choice className="max-w-xs" label="Business" value={business} placeholder="Both, and shared settings" options={{ expresswash: 'Expresswash', goalhub: 'Goalhub' }} onValue={(value) => set({ business: value, page: '' })} />
      <Load query={query}>{({ rows, count }) => <Section title={`${count} ${count === 1 ? 'action' : 'actions'}`}>
        <Table label="History" rows={rows} rowKey={(row) => String(row.id)} empty="Nothing has happened yet." columns={[
          { head: 'When', cell: (row) => <span className="whitespace-nowrap">{moment(row.at)}</span> }, { head: 'Who', wide: true, cell: (row) => row.who_name ?? 'Automatic' },
          { head: 'What', cell: (row) => <>{row.action}<span className="block text-muted-foreground">{row.subject}</span><span className="block text-muted-foreground md:hidden">{row.who_name}</span></> }, { head: 'Business', wide: true, cell: (row) => (row.business ? <BusinessName slug={row.business} /> : 'Shared') },
          { head: 'Details', wide: true, cell: (row) => <span className="text-muted-foreground">{[describe(row.detail), changed(row.detail)].filter(Boolean).join('. ')}</span> }]} />
        <Pager page={page} count={count} onPage={(value) => set({ page: String(value || '') })} />
      </Section>}</Load>
    </Page>
  );
}
