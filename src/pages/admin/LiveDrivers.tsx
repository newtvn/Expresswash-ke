import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Phone, Truck } from '@/components/icons';
import { EmptyState, PageHeader } from '@/components/shared';
import { LiveMap } from '@/components/shared/LiveMap';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { timeAgo } from '@/lib/geo';
import { cn } from '@/lib/utils';
import { getLiveDrivers } from '@/services/driverService';

export const LiveDrivers = () => {
  const [chosen, setChosen] = useState<string>();
  const { data: drivers = [], isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'drivers', 'live'],
    queryFn: getLiveDrivers,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  const located = drivers.filter((driver) => driver.position);
  const shown = [...located].sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen));

  return (
    <div className="space-y-6">
      <PageHeader title="Live drivers" description="Drivers who are online now. Locations update every few seconds while their page is open.">
        <Button variant="outline" asChild><Link to="/admin/drivers">All drivers</Link></Button>
      </PageHeader>
      {isPending ? <Skeleton className="h-96 rounded-xl" /> : isError ? (
        <Button variant="outline" onClick={() => refetch()}>Could not load. Try again</Button>
      ) : drivers.length === 0 ? (
        <EmptyState icon={Truck} title="No driver is online" description="A driver appears here when they switch to online." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:order-2 lg:col-span-2">
            {shown.length > 0 ? (
              <LiveMap
                className="h-[28rem]"
                onSelect={setChosen}
                points={shown.map((driver) => ({ id: driver.id, label: driver.name, letter: driver.name.charAt(0).toUpperCase(), ...driver.position! }))}
              />
            ) : <p className="rounded-xl border p-8 text-center text-muted-foreground">No location yet. Ask the driver to allow location on their phone.</p>}
          </div>
          <ul className="space-y-2">
            {drivers.map((driver) => (
              <li key={driver.id} className={cn('rounded-xl border bg-card p-4', chosen === driver.id && 'border-primary')}>
                <button type="button" className="w-full text-left" onClick={() => setChosen(driver.id)}>
                  <p className="font-semibold">{driver.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {driver.nowOn ? `On the way, ${driver.nowOn}` : driver.openStops > 0 ? `${driver.openStops} open stops` : 'Free'}
                  </p>
                  <p className="text-xs text-muted-foreground">{driver.seenAt ? `Seen ${timeAgo(driver.seenAt)}` : 'No location yet'}</p>
                </button>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="outline" asChild><Link to={`/admin/drivers/${driver.id}`}>Open</Link></Button>
                  {driver.phone && <Button size="sm" variant="outline" asChild><a href={`tel:${driver.phone}`}><Phone className="mr-1 h-3 w-3" /> Call</a></Button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default LiveDrivers;
