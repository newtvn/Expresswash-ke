import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { FileUp, Wand2 } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { accountsFor, businessName, CASH_ACCOUNTS, day, kes, money, rpc, useBusiness, useDates, useRpc, words } from '../lib';
import { BusyButton, Choice, DateRange, Empty, Load, Page, Panel, ReasonDialog, Section, Table, TextLink, Tile, Tiles } from '../ui';
import { readStatement, type StatementRow } from '../statement';
import type { Reconcile, Stuck } from '../types';
import { accountOptions, useAccounts } from '../data';

const DEFAULT = { all: 'bank', expresswash: 'mpesa', goalhub: 'mpesa_goalhub' } as const;

export function ReconcilePage() {
  const { business, name } = useBusiness();
  const { account = DEFAULT[business] } = useParams();
  const tabs = [...accountsFor(business).map((key) => [key, CASH_ACCOUNTS[key]]), ['stuck', 'Not in the ledger']];
  return (
    <Page title="Reconcile" sub={`Prove that the ledger of ${business === 'all' ? 'both businesses' : name} agrees with the real accounts.`}>
      <nav aria-label="Account" className="flex flex-wrap gap-2">{tabs.map(([key, label]) => <Button key={key} asChild variant={key === account ? 'default' : 'outline'}><Link to={`/${business}/reconcile/${key}`} aria-current={key === account ? 'page' : undefined}>{label}</Link></Button>)}</nav>
      {account === 'stuck' ? <StuckItems /> : account in CASH_ACCOUNTS ? <AccountMatch key={account + business} account={account} /> : <Empty>This account does not exist.</Empty>}
    </Page>
  );
}

function AccountMatch({ account }: { account: string }) {
  const { business, readOnly } = useBusiness();
  const { from, to } = useDates();
  const query = useRpc<Reconcile>('finance_reconcile', { p_business: business, p_account: account, p_from: from, p_to: to });
  const accounts = useAccounts();
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ rows: StatementRow[]; skipped: number }>();
  const [line, setLine] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const [explainAs, setExplainAs] = useState('');
  const reset = () => { setLine(undefined); setPicked([]); };
  const upload = useMutation({
    mutationFn: () => rpc<{ added: number; already_there: number; matched: number }>('finance_import_statement', { p_business: business, p_account: account, p_lines: preview!.rows }),
    onSuccess: (result) => { setPreview(undefined); toast.success(`${result.added} new lines, ${result.matched} matched${result.already_there ? `, ${result.already_there} were already here` : ''}`); },
  });
  const auto = useMutation({ mutationFn: () => rpc<number>('finance_auto_match', { p_business: business, p_account: account }), onSuccess: (count) => toast.success(count ? `${count} more matched` : 'Nothing more matches by itself') });
  const match = useMutation({ mutationFn: () => rpc('finance_match', { p_line: line, p_ledger_lines: picked }), onSuccess: () => { reset(); toast.success('Matched'); } });
  const explain = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => rpc('finance_explain', { p_line: id, p_account_id: explainAs, p_reason: reason }), onSuccess: () => { reset(); toast.success('Recorded in the ledger and matched'); } });
  const read = async (chosen?: File) => {
    if (!chosen) return;
    try { setPreview(readStatement(await chosen.text())); } catch (error) { toast.error((error as Error).message); }
  };
  return <>
    <DateRange />
    {!readOnly && (
      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={file} type="file" accept=".csv,text/csv,.txt" className="hidden" aria-label="Statement file" onChange={(event) => { read(event.target.files?.[0]); event.target.value = ''; }} />
          <Button size="lg" onClick={() => file.current?.click()}><FileUp className="mr-2 h-4 w-4" />Add a statement</Button>
          <BusyButton size="lg" variant="outline" busy={auto.isPending} onClick={() => auto.mutate()}><Wand2 className="mr-2 h-4 w-4" />Match what you can</BusyButton>
          <p className="text-sm text-muted-foreground">A CSV file from PesaPal, M-Pesa or the bank. Adding the same file twice changes nothing.</p>
        </div>
        {preview && (
          <div className="space-y-3 border-t pt-4">
            <p><b>{preview.rows.length} lines found</b>, {kes(preview.rows.reduce((sum, row) => sum + Math.max(row.amount, 0), 0))} in and {kes(preview.rows.reduce((sum, row) => sum + Math.max(-row.amount, 0), 0))} out.{preview.skipped > 0 && ` ${preview.skipped} rows without a date or amount are left out.`}</p>
            <Table label="First lines of the file" rows={preview.rows.slice(0, 5).map((row, index) => ({ ...row, index }))} rowKey={(row) => String(row.index)} empty="" columns={[{ head: 'Date', cell: (row) => day(row.date) }, { head: 'What', cell: (row) => row.description || row.reference }, { head: 'Amount', number: true, cell: (row) => money(row.amount) }]} />
            <div className="flex gap-2"><BusyButton size="lg" busy={upload.isPending} onClick={() => upload.mutate()}>Add to {CASH_ACCOUNTS[account]}</BusyButton><Button size="lg" variant="ghost" onClick={() => setPreview(undefined)}>Cancel</Button></div>
          </div>
        )}
      </Panel>
    )}
    <Load query={query}>{(data) => {
      const chosen = data.statement.find((item) => item.id === line);
      const sum = data.ledger.filter((item) => picked.includes(item.id)).reduce((total, item) => total + Number(item.amount), 0);
      const difference = chosen ? Math.round((Number(chosen.amount) - sum) * 100) / 100 : 0;
      const row = 'flex min-h-14 w-full items-center gap-3 border-b px-4 py-2 text-left text-sm last:border-0';
      return <>
        <Tiles>
          <Tile label="Ledger balance" value={kes(data.ledger_balance)} note={`On ${day(to)}`} /><Tile label="Matched lines" value={data.matched} />
          <Tile label="Statement lines left" value={data.statement.length} /><Tile label="Ledger lines left" value={data.ledger.length} />
        </Tiles>
        {data.statement.length + data.ledger.length === 0 ? <Empty>{data.matched ? 'Everything in these dates is matched.' : 'Nothing to match in these dates. Add a statement to start.'}</Empty> : (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Section title="On the statement only">
              <div className="overflow-hidden rounded-2xl border" role="group" aria-label="Statement lines">
                {data.statement.length === 0 && <p className="p-6 text-center text-muted-foreground">All matched.</p>}
                {data.statement.map((item) => (
                  <button key={item.id} type="button" disabled={readOnly} aria-pressed={item.id === line} className={cn(row, item.id === line ? 'bg-accent font-medium' : 'enabled:hover:bg-accent')} onClick={() => { setLine(item.id === line ? undefined : item.id); setPicked([]); }}>
                    <span className="min-w-0 flex-1"><span className="block truncate">{item.description || 'No description'}</span><span className="block text-muted-foreground">{[day(item.line_date), item.reference, business === 'all' && businessName(item.business)].filter(Boolean).join(', ')}</span></span>
                    <span className="tabular-nums">{money(item.amount)}</span>
                  </button>
                ))}
              </div>
            </Section>
            <Section title="In the ledger only">
              <div className="overflow-hidden rounded-2xl border" role="group" aria-label="Ledger lines">
                {data.ledger.length === 0 && <p className="p-6 text-center text-muted-foreground">All matched.</p>}
                {data.ledger.map((item) => (
                  <label key={item.id} className={cn(row, line && 'cursor-pointer hover:bg-accent', picked.includes(item.id) && 'bg-accent')}>
                    {!readOnly && <Checkbox disabled={!line} checked={picked.includes(item.id)} onCheckedChange={(on) => setPicked((current) => (on ? [...current, item.id] : current.filter((id) => id !== item.id)))} aria-label={`${item.memo ?? item.entry_number}, ${money(item.amount)}`} />}
                    <span className="min-w-0 flex-1"><span className="block truncate">{item.memo || item.entry_number}</span><span className="block text-muted-foreground">{day(item.entry_date)}, <TextLink to={`/${item.business}/ledger/${item.entry_id}`}>{item.entry_number}</TextLink></span></span>
                    <span className="tabular-nums">{money(item.amount)}</span>
                  </label>
                ))}
              </div>
            </Section>
          </div>
        )}
        {chosen && !readOnly && (
          <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-foreground bg-white p-4 shadow-lg" role="status">
            <p className="min-w-0 flex-1 text-sm"><b>{chosen.description || 'Statement line'}, {money(chosen.amount)}</b><span className="block text-muted-foreground">{picked.length === 0 ? 'Tick the ledger line it belongs to, or explain it.' : difference === 0 ? 'The amounts are equal.' : `Still ${money(Math.abs(difference))} different.`}</span></p>
            <BusyButton size="lg" busy={match.isPending} disabled={picked.length === 0 || difference !== 0} onClick={() => match.mutate()}>Match</BusyButton>
            <ReasonDialog trigger={<Button size="lg" variant="outline">Explain</Button>} title={`Explain ${money(chosen.amount)}`} text="For charges and other things that are on the statement but not in the ledger. An entry is made for you." action="Record it" busy={explain.isPending}
              extra={<Choice label="What was it?" required value={explainAs} onValue={setExplainAs} placeholder="Choose an account" options={accountOptions(accounts.data).filter(([, label]) => !/^(1000|101|102)/.test(label))} />}
              onConfirm={(reason, close) => explain.mutate({ id: chosen.id, reason }, { onSuccess: close })} />
          </div>
        )}
      </>;
    }}</Load>
  </>;
}

const STUCK: Record<Stuck['kind'], string> = { event: 'From Goalhub', payment: 'Payment', expense: 'Expense', daily_total: 'Daily total' };
function StuckItems() {
  const { business, readOnly } = useBusiness();
  const query = useRpc<Stuck[]>('finance_stuck_items', { p_business: business });
  const retry = useMutation({ mutationFn: (row: Stuck) => rpc('finance_retry_stuck', { p_kind: row.kind, p_id: row.id }), onSuccess: () => toast.success('It is in the ledger now') });
  return (
    <Load query={query}>{(rows) => <>
      <p className="text-muted-foreground">Payments the ledger does not have yet, and days where Goalhub counted more than the ledger did.</p>
      <Table label="Not in the ledger" rows={rows} rowKey={(row) => row.kind + row.id} empty="Nothing is stuck. The ledger has every payment." columns={[
        { head: 'What', cell: (row) => <>{words(row.title)}<span className="block text-muted-foreground">{[STUCK[row.kind], business === 'all' && businessName(row.business)].filter(Boolean).join(', ')}</span></> },
        { head: 'Day', cell: (row) => day(row.day) }, { head: 'Why', wide: true, cell: (row) => row.detail }, { head: 'Amount', number: true, cell: (row) => money(row.amount) },
        ...(readOnly ? [] : [{ head: 'Action', cell: (row: Stuck) => (row.kind === 'daily_total' ? <span className="text-sm text-muted-foreground">Goalhub sends it again by itself</span> : <BusyButton variant="outline" size="sm" busy={retry.isPending && retry.variables?.id === row.id} onClick={() => retry.mutate(row)}>Try again</BusyButton>) }]),
      ]} />
    </>}</Load>
  );
}
