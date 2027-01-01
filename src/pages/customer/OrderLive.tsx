import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Phone, Truck } from '@/components/icons';
import { PageHeader } from '@/components/shared';
import { LiveMap, type MapPoint } from '@/components/shared/LiveMap';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getOrderById, getOrderLive } from '@/services/orderService';
import { distanceKm, timeAgo } from '@/lib/geo';

export const OrderLive = () => {
  const { order: code = '' } = useParams<{ order: string }>();
  const { data: order, isPending } = useQuery({
    queryKey: ['customer', 'order', code],
    queryFn: () => getOrderById(code),
  });
  const live = useQuery({
    queryKey: ['customer', 'order-live', order?.id],
    queryFn: () => getOrderLive(order!.id!),
    enabled: !!order?.id,
    staleTime: 0,
    refetchInterval: 10000,
  });

  const back = (
    <Button variant="outline" asChild>
      <Link to={`/portal/orders/${code}`}><ArrowLeft className="mr-2 h-4 w-4" /> Back to the order</Link>
    </Button>
  );
  if (isPending || (order && live.isPending)) return <Skeleton className="h-96 rounded-xl" />;
  if (!order || live.isError) {
    return (
      <div className="space-y-4 text-center">
        <p>{order ? 'We could not load the map. It tries again by itself.' : 'We could not find this order.'}</p>
        {back}
      </div>
    );
  }

  const data = live.data;
  const points: MapPoint[] = [];
  if (data?.onTheWay && data.driver) points.push({ id: 'driver', ...data.driver, label: 'The driver', letter: 'D' });
  if (data?.onTheWay && data.destination) points.push({ id: 'you', ...data.destination, label: 'Your address', letter: 'Y' });
  const distance = data?.driver && data.destination ? distanceKm(data.driver, data.destination) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Driver on the map" description={`Order ${code}`}>{back}</PageHeader>
      {data?.onTheWay ? (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="flex items-center gap-3">
                <div className="rounded-full bg-primary/10 p-3"><Truck className="h-5 w-5 text-primary" /></div>
                <div>
                  <p className="font-semibold">{data.driverName || 'Your driver'} is on the way</p>
                  <p className="text-sm text-muted-foreground">
                    {[
                      data.vehiclePlate,
                      distance !== null && `about ${distance < 1 ? 'less than 1' : distance.toFixed(1)} km away`,
                      data.seenAt && `seen ${timeAgo(data.seenAt)}`,
                    ].filter(Boolean).join(', ')}
                  </p>
                </div>
              </div>
              {data.driverPhone && (
                <Button asChild><a href={`tel:${data.driverPhone}`}><Phone className="mr-2 h-4 w-4" /> Call driver</a></Button>
              )}
            </CardContent>
          </Card>
          {data.driver
            ? <LiveMap points={points} className="h-[60vh]" />
            : <p className="rounded-xl border p-6 text-center text-muted-foreground">The driver's phone is not sharing a location right now. You can still call them.</p>}
        </>
      ) : (
        <Card>
          <CardContent className="space-y-3 py-12 text-center">
            <Truck className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="font-semibold">The driver is not on the way to you yet</p>
            <p className="text-sm text-muted-foreground">
              The map opens here when the driver sets off for your pickup or delivery. We also send you a message.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default OrderLive;
