import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Banknote, Camera, MapPin, PackagePlus, Star, Truck } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/useAuth';
import { useDriverJobs } from '@/hooks/useDriverJobs';
import { LOCATION_TEXT, useDriverPresence } from '@/hooks/useDriverPresence';
import { cn } from '@/lib/utils';
import { getDriverPerformance } from '@/services/driverService';
import { getDriverCashSummary } from '@/services/invoiceService';
import { getAvailablePickups } from '@/services/orderService';

export const Dashboard = () => {
  const { user } = useAuth();
  const { ready, online, changing, setOnline, location } = useDriverPresence();
  const { data: jobs = [], isPending } = useDriverJobs();
  const { data: available = [] } = useQuery({
    queryKey: ['driver', 'available'],
    queryFn: getAvailablePickups,
    enabled: online,
    refetchInterval: 15000,
  });
  const { data: cash } = useQuery({
    queryKey: ['driver', 'cash-summary', user?.id],
    queryFn: () => getDriverCashSummary(user!.id),
    enabled: !!user?.id,
  });
  const { data: performance } = useQuery({
    queryKey: ['driver', 'performance', user?.id],
    queryFn: () => getDriverPerformance(user!.id),
    enabled: !!user?.id,
  });
  const next = jobs[0];

  const tiles = [
    { to: '/driver/available', icon: PackagePlus, label: 'New pickups', value: online ? available.length : 'Offline' },
    { to: '/driver/jobs', icon: Truck, label: 'My jobs', value: jobs.length },
    { to: '/driver/cash', icon: Banknote, label: 'Cash to hand in', value: `KES ${(cash?.toRemit ?? 0).toLocaleString()}` },
    { to: '/driver/receipts/new', icon: Camera, label: 'Fuel or other receipt', value: 'Add photo' },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Card className={cn(online && 'border-green-500/40 bg-green-500/5')}>
        <CardContent className="flex items-center justify-between gap-4 py-5">
          <div>
            <h1 className="text-xl font-bold">{online ? 'You are online' : 'You are offline'}</h1>
            <p className={cn('text-sm', location === 'blocked' ? 'text-destructive' : 'text-muted-foreground')}>
              {online ? `${LOCATION_TEXT[location]}${location === 'sharing' ? '. Keep this page open.' : ''}` : 'Go online to get pickups and share your location.'}
            </p>
          </div>
          <Switch
            className="scale-125" aria-label="Online" checked={online}
            disabled={!ready || changing} onCheckedChange={setOnline}
          />
        </CardContent>
      </Card>

      {isPending ? (
        <Skeleton className="h-36 rounded-xl" />
      ) : next ? (
        <Card className="border-primary/40">
          <CardContent className="space-y-4 py-5">
            <div>
              <p className="text-sm font-medium text-primary">
                {next.onTheWay ? 'You are on the way' : 'Next'}: {next.type === 'pickup' ? 'pickup' : 'delivery'}
              </p>
              <p className="text-lg font-semibold">{next.order.customerName}</p>
              <p className="flex items-start gap-1 text-sm text-muted-foreground">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {next.order.pickupAddress ?? next.order.zone}
              </p>
            </div>
            <Button size="lg" className="w-full" asChild>
              <Link to={`/driver/jobs/${next.id}`}>Open <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            <Truck className="mx-auto mb-2 h-8 w-8" />
            <p>You have no jobs right now.</p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3">
        {tiles.map(({ to, icon: Icon, label, value }) => (
          <Link key={to} to={to} className="rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
            <Icon className="mb-2 h-5 w-5 text-primary" />
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-lg font-bold">{value}</p>
          </Link>
        ))}
      </div>

      {performance && (
        <p className="flex items-center justify-center gap-4 text-sm text-muted-foreground">
          <span>{performance.completedToday} delivered today</span>
          <span className="flex items-center gap-1"><Star className="h-4 w-4" /> {Number(performance.avgRating ?? 0).toFixed(1)}</span>
          <span>{performance.onTimeRate}% on time</span>
        </p>
      )}
    </div>
  );
};

export default Dashboard;
