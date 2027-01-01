import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, LockKeyhole } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { addMonths, businessName, kes, moment, monthEnd, monthName, rpc, today, useBusiness, useRpc } from '../lib';
import { useSession } from '../session';
import { BusinessName, BusyButton, Load, Page, Panel, ReasonDialog, Tag, TextLink, Tile, Tiles } from '../ui';
import type { MonthCheck } from '../types';

export function MonthClose() {
  const { business } = useBusiness();
  const { month } = useParams();
  const navigate = useNavigate();
  const current = today().slice(0, 7);
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return <Navigate to={`/${business}/month-close/${addMonths(current, -1)}`} replace />;
  const go = (count: number) => navigate(`/${business}/month-close/${addMonths(month, count)}`);
  return (
    <Page title="Month close" sub="Finance prepares the month, and the owner signs it. After that nothing in it can change." actions={
      <div className="flex items-center gap-1 rounded-xl border p-1">
        <Button variant="ghost" size="icon" aria-label="Month before" onClick={() => go(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-36 text-center font-medium">{monthName(month)}</span>
        <Button variant="ghost" size="icon" aria-label="Next month" disabled={month >= current} onClick={() => go(1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>}>
      <div className={business === 'all' ? 'grid items-start gap-6 lg:grid-cols-2' : ''}>
        {(business === 'all' ? ['expresswash', 'goalhub'] : [business]).map((slug) => <Month key={slug + month} business={slug} month={month} />)}
      </div>
    </Page>
  );
}

function Month({ business, month }: { business: string; month: string }) {
  const { readOnly } = useBusiness();
  const { person } = useSession();
  const query = useRpc<MonthCheck>('finance_month_check', { p_business: business, p_month: `${month}-01` });
  const step = useMutation({
    mutationFn: ({ name, reason }: { name: 'prepare' | 'sign' | 'reopen'; reason?: string }) => rpc('finance_close_month', { p_business: business, p_month: `${month}-01`, p_step: name, p_reason: reason ?? null }),
    onSuccess: (_, { name }) => toast.success({ prepare: 'Sent to the owner to sign', sign: `${monthName(month)} is closed`, reopen: `${monthName(month)} is open again` }[name]),
  });
  const dates = `from=${month}-01&to=${monthEnd(month)}`;
  return (
    <Load query={query}>{(data) => (
      <div className="space-y-5">
        {readOnly && <h2 className="text-lg font-semibold"><BusinessName slug={business} /></h2>}
        <div className="flex flex-wrap items-center gap-3"><Tag strong={data.status === 'closed'}>{{ open: 'Open', waiting: 'Waiting for the owner', closed: 'Closed' }[data.status]}</Tag>
          {data.status !== 'open' && data.prepared_by && <span className="text-sm text-muted-foreground">Prepared by {data.prepared_by}, {moment(data.prepared_at)}</span>}
          {data.status === 'closed' && <span className="text-sm text-muted-foreground">Signed by {data.signed_by}, {moment(data.signed_at)}</span>}</div>
        {data.status === 'open' && data.reopen_reason && <Panel>Reopened on {moment(data.reopened_at)}: {data.reopen_reason}</Panel>}
        <Tiles><Tile label="Profit" value={kes(data.figures.profit)} to={`/${business}/reports/profit-and-loss?${dates}`} /><Tile label="What we have" value={kes(data.figures.assets)} to={`/${business}/reports/balance-sheet?${dates}`} /></Tiles>
        {data.status !== 'closed' && (
          <ul className="divide-y overflow-hidden rounded-2xl border">
            {data.checks.map((check) => {
              const Icon = check.open ? Circle : CheckCircle2;
              const count = ['balance', 'finished'].includes(check.key) ? 'Not yet' : `${check.open} left`;
              const path = check.key === 'stuck' ? 'reconcile/stuck' : check.path;
              return (
                <li key={check.key} className="flex min-h-14 items-center gap-3 px-4"><Icon className={`h-5 w-5 shrink-0 ${check.open ? 'text-muted-foreground' : ''}`} aria-hidden />
                  <span className="flex-1">{check.label}</span>{check.open > 0 ? (path ? <TextLink to={`/${business}/${path}${/reconcile|reports/.test(path) ? `?${dates}` : ''}`}>{count}</TextLink> : <span className="text-muted-foreground">{count}</span>) : <span className="text-sm text-muted-foreground">Done</span>}</li>
              );
            })}
          </ul>
        )}
        {readOnly ? <p><TextLink to={`/${business}/month-close/${month}`}>{`Open ${businessName(business)} to close it`}</TextLink></p> : <div className="flex flex-wrap gap-2">
          {data.status === 'open' && !person?.owner && <BusyButton size="lg" busy={step.isPending} disabled={!data.ready} onClick={() => step.mutate({ name: 'prepare' })}>Send to the owner to sign</BusyButton>}
          {data.status !== 'closed' && person?.owner && <BusyButton size="lg" busy={step.isPending} disabled={!data.ready} onClick={() => step.mutate({ name: 'sign' })}><LockKeyhole className="mr-2 h-4 w-4" />Sign and close</BusyButton>}
          {data.status === 'waiting' && !person?.owner && <p className="text-muted-foreground">The owner has been told.</p>}
          {data.status === 'closed' && person?.owner && <ReasonDialog trigger={<Button size="lg" variant="outline">Reopen</Button>} title={`Reopen ${monthName(month)}`} text="The figures can change again. The reason is kept in the history." action="Reopen the month" busy={step.isPending} onConfirm={(reason, close) => step.mutate({ name: 'reopen', reason }, { onSuccess: close })} />}
          {data.status === 'closed' && <Button size="lg" variant="outline" asChild><Link to={`/${business}/reports/profit-and-loss?${dates}`}>See the reports</Link></Button>}
        </div>}
      </div>
    )}</Load>
  );
}
