import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Phone } from '@/components/icons';
import { toast } from 'sonner';
import { CollectCash } from '@/components/driver/CollectCash';
import { KPICard, PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { HAND_IN_METHODS, getHandIns, getOrdersToCollect, handInCash, type CashHandIn } from '@/services/cashService';
import { getDriverCashSummary } from '@/services/invoiceService';

const money = (value: number) => `KES ${value.toLocaleString()}`;

const HandInForm = ({ holding }: { holding: number }) => {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String(holding));
  const [method, setMethod] = useState<CashHandIn['method']>('office');
  const [reference, setReference] = useState('');
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const value = Number(amount);
  const needsReference = method !== 'office';

  const save = useMutation({
    mutationFn: () => handInCash({ amount: value, method, reference: reference.trim(), requestId }),
    onSuccess: () => {
      toast.success('Saved. The office confirms it when they have the money.');
      setRequestId(crypto.randomUUID());
      setReference('');
      queryClient.invalidateQueries({ queryKey: ['driver'] });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-base">Hand in cash</CardTitle></CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="How">
            {(Object.entries(HAND_IN_METHODS) as [CashHandIn['method'], string][]).map(([key, label]) => (
              <Button key={key} type="button" variant={method === key ? 'default' : 'outline'} aria-pressed={method === key} className="h-auto whitespace-normal py-3 text-xs" onClick={() => setMethod(key)}>
                {label}
              </Button>
            ))}
          </div>
          <div>
            <Label htmlFor="hand-in-amount">Amount (KES)</Label>
            <Input id="hand-in-amount" type="number" inputMode="decimal" min="1" max={holding} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </div>
          {needsReference && (
            <div>
              <Label htmlFor="hand-in-reference">{method === 'mpesa' ? 'M-Pesa code' : 'Bank slip number'}</Label>
              <Input id="hand-in-reference" value={reference} maxLength={60} autoCapitalize="characters" onChange={(event) => setReference(event.target.value)} />
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={!(value > 0) || value > holding || (needsReference && !reference.trim()) || save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Hand in {value > 0 ? money(value) : ''}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export const CashCollection = () => {
  const { user } = useAuth();
  const summary = useQuery({
    queryKey: ['driver', 'cash-summary', user?.id],
    queryFn: () => getDriverCashSummary(user!.id),
    enabled: !!user?.id,
  });
  const owing = useQuery({ queryKey: ['driver', 'to-collect'], queryFn: getOrdersToCollect });
  const handIns = useQuery({ queryKey: ['driver', 'hand-ins'], queryFn: () => getHandIns() });
  const holding = summary.data?.toRemit ?? 0;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Cash" description="What customers owe, what you hold, and what you have handed in" />
      <div className="grid grid-cols-2 gap-3">
        <KPICard label="You are holding" value={holding} format="currency" />
        <KPICard label="Office to confirm" value={summary.data?.waiting ?? 0} format="currency" />
      </div>

      {holding > 0 && <HandInForm key={holding} holding={holding} />}

      <section className="space-y-3">
        <h2 className="font-semibold">Customers who still owe</h2>
        {owing.isPending ? <Skeleton className="h-28 rounded-xl" /> : owing.isError ? (
          <Button variant="outline" onClick={() => owing.refetch()}>Could not load. Try again</Button>
        ) : owing.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody on your orders owes anything.</p>
        ) : owing.data.map((order) => (
          <Card key={order.id}>
            <CardContent className="space-y-3 py-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{order.customerName}</p>
                  <p className="text-sm text-muted-foreground">{order.trackingCode}, {money(order.due)} of {money(order.total)}</p>
                </div>
                {order.customerPhone && (
                  <Button size="icon" variant="outline" asChild aria-label={`Call ${order.customerName}`}><a href={`tel:${order.customerPhone}`}><Phone className="h-4 w-4" /></a></Button>
                )}
              </div>
              <CollectCash key={order.due} orderId={order.id} due={order.due} />
            </CardContent>
          </Card>
        ))}
      </section>

      {(handIns.data?.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Handed in</h2>
          {handIns.data!.slice(0, 20).map((entry) => (
            <div key={entry.id} className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm">
              <div>
                <p className="font-medium">{money(entry.amount)}</p>
                <p className="text-muted-foreground">
                  {HAND_IN_METHODS[entry.method]}{entry.reference && ` (${entry.reference})`}, {new Date(entry.createdAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                </p>
                {entry.decisionNote && <p className="text-destructive">{entry.decisionNote}</p>}
              </div>
              <StatusBadge status={entry.status === 'confirmed' ? 'completed' : entry.status} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
};

export default CashCollection;
