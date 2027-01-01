import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, Navigation, Route } from '@/components/icons';
import { PageHeader } from '@/components/shared';
import { LiveMap, type MapPoint } from '@/components/shared/LiveMap';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDriverJobs } from '@/hooks/useDriverJobs';
import { useDriverPresence } from '@/hooks/useDriverPresence';
import { nearestFirst } from '@/lib/geo';
import { getLocalDateString } from '@/lib/quickBooking';
import type { DriverJob } from '@/services/driverService';

/** Opens the whole route in Google Maps. It takes nine stops on the way plus the last one. */
const routeUrl = (jobs: DriverJob[]) => {
  const places = jobs.slice(0, 10).map((job) =>
    job.position ? `${job.position.lat},${job.position.lng}` : `${job.order.pickupAddress ?? ''} ${job.order.zone} Kenya`);
  const params = new URLSearchParams({ api: '1', travelmode: 'driving', destination: places[places.length - 1] });
  if (places.length > 1) params.set('waypoints', places.slice(0, -1).join('|'));
  return `https://www.google.com/maps/dir/?${params}`;
};

export const Jobs = () => {
  const { data = [], isPending, isError, refetch } = useDriverJobs();
  const { position } = useDriverPresence();
  const navigate = useNavigate();
  const [sorted, setSorted] = useState(false);
  const today = getLocalDateString();

  const jobs = useMemo(() => {
    const now = data.filter((job) => job.date <= today);
    return sorted && position ? nearestFirst(position, now) : now;
  }, [data, position, sorted, today]);
  const later = data.filter((job) => job.date > today);

  const points: MapPoint[] = [
    ...jobs.filter((job) => job.position).map((job) => ({
      id: job.id, ...job.position!, label: job.order.customerName, letter: String(jobs.indexOf(job) + 1),
    })),
    ...(position ? [{ id: 'me', ...position, label: 'Me', letter: 'M' }] : []),
  ];

  const row = (job: DriverJob, number?: number) => (
    <Link key={job.id} to={`/driver/jobs/${job.id}`} className="block">
      <Card className={job.onTheWay ? 'border-primary bg-primary/5' : 'hover:border-primary/40'}>
        <CardContent className="flex items-center gap-3 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
            {number ?? (job.type === 'pickup' ? <ArrowUpFromLine className="h-4 w-4" /> : <ArrowDownToLine className="h-4 w-4" />)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{job.order.customerName}</span>
              <Badge variant={job.type === 'pickup' ? 'default' : 'secondary'}>{job.type === 'pickup' ? 'Pickup' : 'Delivery'}</Badge>
              {job.onTheWay && <Badge variant="outline">On the way</Badge>}
            </div>
            <p className="truncate text-sm text-muted-foreground">{job.order.pickupAddress ?? job.order.zone}</p>
            <p className="text-xs text-muted-foreground">{job.order.trackingCode}{job.date !== today && `, ${job.date}`}</p>
          </div>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </CardContent>
      </Card>
    </Link>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="My jobs" description={`${jobs.length} to do now${later.length ? `, ${later.length} later` : ''}`} />
      {isPending ? (
        Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-24 rounded-xl" />)
      ) : isError ? (
        <div className="space-y-3 py-10 text-center"><p>We could not load your jobs.</p><Button onClick={() => refetch()}>Try again</Button></div>
      ) : data.length === 0 ? (
        <div className="space-y-4 py-10 text-center text-muted-foreground">
          <p>You have no jobs.</p>
          <Button asChild><Link to="/driver/available">See new pickups</Link></Button>
        </div>
      ) : (
        <>
          {jobs.length > 1 && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant={sorted ? 'secondary' : 'outline'} aria-pressed={sorted} disabled={!position} onClick={() => setSorted(!sorted)}>
                <Route className="mr-2 h-4 w-4" /> Nearest first
              </Button>
              <Button variant="outline" asChild>
                <a href={routeUrl(jobs)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-2 h-4 w-4" /> Drive the route</a>
              </Button>
            </div>
          )}
          <LiveMap points={points} className="h-56" onSelect={(id) => id !== 'me' && navigate(`/driver/jobs/${id}`)} />
          <div className="space-y-3">{jobs.map((job, index) => row(job, index + 1))}</div>
          {later.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-semibold">Later</h2>
              {later.map((job) => row(job))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Jobs;
