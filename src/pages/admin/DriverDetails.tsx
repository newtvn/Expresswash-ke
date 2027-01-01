import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Phone, UserCog } from '@/components/icons';
import { KPICard, PageHeader, StatusBadge } from '@/components/shared';
import { LiveMap } from '@/components/shared/LiveMap';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { timeAgo } from '@/lib/geo';
import { getDriverById, getDriverJobs } from '@/services/driverService';
import { getDriverCashSummary } from '@/services/invoiceService';
import { RECEIPT_CATEGORIES, getMyReceipts } from '@/services/receiptService';

export const DriverDetails = () => {
  const { driver: id = '' } = useParams<{ driver: string }>();
  const { data: driver, isPending } = useQuery({ queryKey: ['admin', 'driver', id], queryFn: () => getDriverById(id), refetchInterval: 30_000 });
  const { data: jobs = [] } = useQuery({ queryKey: ['admin', 'driver', id, 'jobs'], queryFn: () => getDriverJobs(id) });
  const { data: cash } = useQuery({ queryKey: ['admin', 'driver', id, 'cash'], queryFn: () => getDriverCashSummary(id) });
  const { data: receipts = [] } = useQuery({ queryKey: ['admin', 'driver', id, 'receipts'], queryFn: () => getMyReceipts(id) });
  const back = <Button variant="outline" asChild><Link to="/admin/drivers"><ArrowLeft className="mr-2 h-4 w-4" /> All drivers</Link></Button>;

  if (isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (!driver) return <div className="space-y-4 py-10 text-center"><p>We could not find this driver.</p>{back}</div>;

  return (
    <div className="space-y-6">
      <PageHeader title={driver.name} description={[driver.zone, driver.vehiclePlate, driver.phone].filter(Boolean).join(', ')}>
        {back}
        {driver.phone && <Button variant="outline" asChild><a href={`tel:${driver.phone}`}><Phone className="mr-2 h-4 w-4" /> Call</a></Button>}
        <Button variant="outline" asChild><Link to={`/admin/users/${driver.id}`}><UserCog className="mr-2 h-4 w-4" /> Edit account</Link></Button>
      </PageHeader>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KPICard label="Open jobs" value={jobs.length} />
        <KPICard label="Deliveries" value={driver.totalDeliveries} />
        <KPICard label="Cash held" value={cash?.toRemit ?? 0} format="currency" />
        <KPICard label="Cash waiting for you" value={cash?.waiting ?? 0} format="currency" />
      </div>
      {(cash?.waiting ?? 0) > 0 && <Button asChild><Link to="/admin/cash">Confirm the cash handed in</Link></Button>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-lg">Open jobs</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {jobs.length === 0 ? <p className="text-sm text-muted-foreground">No open jobs.</p> : jobs.map((job) => (
              <Link key={job.id} to={`/admin/orders/${job.order.trackingCode}`} className="flex items-center justify-between rounded-lg border p-3 text-sm hover:border-primary/40">
                <span><b>{job.type === 'pickup' ? 'Pickup' : 'Delivery'}</b> {job.order.customerName}, {job.order.zone}</span>
                <span className="text-muted-foreground">{job.onTheWay ? 'On the way' : job.date}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-lg">Location</CardTitle></CardHeader>
          <CardContent>
            {driver.isOnline && driver.currentLocation ? (
              <>
                <p className="mb-2 text-sm text-muted-foreground">Seen {timeAgo(driver.currentLocation.updatedAt)}</p>
                <LiveMap points={[{ id: driver.id, label: driver.name, ...driver.currentLocation }]} />
              </>
            ) : <p className="text-sm text-muted-foreground">{driver.isOnline ? 'Online, without a location yet.' : 'Offline. Location is shared only while online.'}</p>}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-lg">Receipts</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {receipts.length === 0 ? <p className="text-sm text-muted-foreground">No receipts yet.</p> : receipts.slice(0, 10).map((receipt) => (
            <Link key={receipt.id} to={`/admin/receipts/${receipt.id}`} className="flex items-center justify-between rounded-lg border p-3 text-sm hover:border-primary/40">
              <span>{receipt.receiptDate}, {RECEIPT_CATEGORIES[receipt.category]}, KES {receipt.amount.toLocaleString()}</span>
              <StatusBadge status={receipt.status === 'waiting' ? 'pending' : receipt.status === 'declined' ? 'rejected' : 'approved'} />
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

export default DriverDetails;
