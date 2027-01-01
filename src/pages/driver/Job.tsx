import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Loader2, MapPin, Navigation, Phone, Truck } from '@/components/icons';
import { toast } from 'sonner';
import { CollectCash } from '@/components/driver/CollectCash';
import { directionsUrl } from '@/components/shared/LiveMap';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ORDER_STATUS } from '@/constants/orderStatus';
import { useDriverJobs } from '@/hooks/useDriverJobs';
import { getOrdersToCollect } from '@/services/cashService';
import { startOwnStop, transitionOwnDeliveryStop, type DriverJob } from '@/services/driverService';
import { pickUpOrder } from '@/services/orderService';

interface Measured {
  name: string;
  itemType: string;
  quantity: number;
  length: string;
  width: string;
}

const measure = (job: DriverJob): Measured[] =>
  job.order.items.map((item) => ({
    name: item.name,
    itemType: item.itemType ?? 'other',
    quantity: item.quantity,
    length: item.lengthInches ? String(item.lengthInches) : '',
    width: item.widthInches ? String(item.widthInches) : '',
  }));

const money = (value: number) => `KES ${value.toLocaleString()}`;

export const Job = () => {
  const { stop = '' } = useParams<{ stop: string }>();
  const queryClient = useQueryClient();
  const { data: jobs = [], isPending } = useDriverJobs();
  const found = jobs.find((entry) => entry.id === stop);
  // The job leaves the list once it is done. Keep it here to finish the cash.
  const [job, setJob] = useState<DriverJob>();
  const [items, setItems] = useState<Measured[]>([]);
  const [finished, setFinished] = useState<string>();

  useEffect(() => {
    if (!found) return;
    setItems((current) => (job?.id === found.id && current.length ? current : measure(found)));
    setJob(found);
  }, [found, job?.id]);

  const { data: owing = [] } = useQuery({
    queryKey: ['driver', 'to-collect'],
    queryFn: getOrdersToCollect,
    enabled: !!job,
  });
  const due = owing.find((entry) => entry.id === job?.order.id)?.due ?? 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['driver'] });
  const onError = (error: Error) => toast.error(error.message);

  const start = useMutation({
    mutationFn: () => startOwnStop(job!.stopId!),
    onSuccess: () => {
      toast.success('The customer has been told you are on the way');
      refresh();
    },
    onError,
  });
  const pickup = useMutation({
    mutationFn: () => pickUpOrder(job!.order.id!, items.map((item) => ({
      name: item.name, itemType: item.itemType, quantity: item.quantity,
      lengthInches: Number(item.length), widthInches: Number(item.width),
    }))),
    onSuccess: ({ total, previousTotal, repriced }) => {
      setFinished(repriced
        ? `Collected. The price is now ${money(total)}, it was ${money(previousTotal)}. The customer has been told.`
        : `Collected. The price is ${money(total)}.`);
      refresh();
    },
    onError,
  });
  const deliver = useMutation({
    mutationFn: async () => {
      const result = await transitionOwnDeliveryStop(job!.stopId!, ORDER_STATUS.DELIVERED);
      if (!result.success) throw new Error('This delivery could not be closed. Refresh and try again.');
    },
    onSuccess: () => {
      setFinished('Delivered. The customer has been told.');
      refresh();
    },
    onError,
  });

  if (!job) {
    return isPending ? <Skeleton className="mx-auto h-96 max-w-2xl rounded-xl" /> : (
      <div className="space-y-4 py-10 text-center">
        <p>This job is done or has moved to another driver.</p>
        <Button asChild><Link to="/driver/jobs">My jobs</Link></Button>
      </div>
    );
  }

  const { order } = job;
  const address = order.pickupAddress ?? order.zone;
  const measured = items.every((item) => Number(item.length) > 0 && Number(item.width) > 0);
  const setItem = (index: number, changes: Partial<Measured>) =>
    setItems(items.map((item, position) => (position === index ? { ...item, ...changes } : item)));

  const cash = due > 0 && (
    <Card className="border-amber-400/60">
      <CardHeader className="pb-3"><CardTitle className="text-base">{money(due)} is still owed</CardTitle></CardHeader>
      <CardContent><CollectCash key={due} orderId={order.id!} due={due} /></CardContent>
    </Card>
  );

  if (finished) {
    const next = jobs.find((entry) => entry.id !== job.id);
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
            <p className="text-lg font-semibold">{finished}</p>
          </CardContent>
        </Card>
        {cash}
        <Button size="lg" className="w-full" asChild>
          <Link to={next ? `/driver/jobs/${next.id}` : '/driver/dashboard'} onClick={() => { setFinished(undefined); setJob(undefined); setItems([]); }}>
            {next ? `Next: ${next.order.customerName}` : 'Done for now'}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Button variant="ghost" size="sm" asChild><Link to="/driver/jobs"><ArrowLeft className="mr-2 h-4 w-4" /> My jobs</Link></Button>
      <Card>
        <CardContent className="space-y-4 py-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold">{order.customerName}</h1>
              <p className="text-sm text-muted-foreground">{order.trackingCode}</p>
            </div>
            <Badge>{job.type === 'pickup' ? 'Pickup' : 'Delivery'}</Badge>
          </div>
          <p className="flex items-start gap-2"><MapPin className="mt-1 h-4 w-4 shrink-0" />{address}</p>
          {order.notes && <p className="rounded-lg bg-muted p-3 text-sm">{order.notes}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="lg" asChild>
              <a href={directionsUrl(job.position ?? `${address} ${order.zone} Kenya`)} target="_blank" rel="noopener noreferrer">
                <Navigation className="mr-2 h-4 w-4" /> Directions
              </a>
            </Button>
            <Button variant="outline" size="lg" disabled={!order.customerPhone} asChild={!!order.customerPhone}>
              {order.customerPhone
                ? <a href={`tel:${order.customerPhone}`}><Phone className="mr-2 h-4 w-4" /> Call</a>
                : <span>No phone</span>}
            </Button>
          </div>
          {!job.onTheWay && job.stopId && (
            <Button size="lg" className="w-full" disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Truck className="mr-2 h-4 w-4" />}
              I am on my way
            </Button>
          )}
          {job.type === 'delivery' && !job.stopId && (
            <p className="text-sm text-destructive">This delivery is not on a route yet. Ask the office to assign it to you again.</p>
          )}
        </CardContent>
      </Card>

      {job.type === 'pickup' ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Measure the items</CardTitle>
            <p className="text-sm text-muted-foreground">Change the sizes that are wrong. The price follows by itself.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {items.map((item, index) => (
              <div key={index} className="space-y-2 rounded-xl border p-3">
                <p className="font-medium">{item.name}</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label htmlFor={`l-${index}`}>Length (in)</Label>
                    <Input id={`l-${index}`} type="number" inputMode="decimal" min="1" value={item.length} onChange={(event) => setItem(index, { length: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`w-${index}`}>Width (in)</Label>
                    <Input id={`w-${index}`} type="number" inputMode="decimal" min="1" value={item.width} onChange={(event) => setItem(index, { width: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`q-${index}`}>How many</Label>
                    <Input id={`q-${index}`} type="number" inputMode="numeric" min="1" value={item.quantity} onChange={(event) => setItem(index, { quantity: Math.max(1, parseInt(event.target.value, 10) || 1) })} />
                  </div>
                </div>
              </div>
            ))}
            <Button size="lg" className="w-full" disabled={!measured || items.length === 0 || pickup.isPending} onClick={() => pickup.mutate()}>
              {pickup.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Sizes are right, items collected
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="space-y-2 py-4 text-sm">
              {order.items.map((item, index) => <p key={index}>{item.quantity} x {item.name}</p>)}
            </CardContent>
          </Card>
          {cash}
          <Button size="lg" className="w-full" disabled={!job.onTheWay || !job.stopId || deliver.isPending} onClick={() => deliver.mutate()}>
            {deliver.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Items delivered
          </Button>
          {!job.onTheWay && <p className="text-center text-sm text-muted-foreground">Tap "I am on my way" first.</p>}
        </>
      )}
    </div>
  );
};

export default Job;
