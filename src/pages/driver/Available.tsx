import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Loader2, MapPin, Package } from '@/components/icons';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { useDriverPresence } from '@/hooks/useDriverPresence';
import { getDriverJobs } from '@/services/driverService';
import { acceptOrderPickup, getAvailablePickups } from '@/services/orderService';

export const Available = () => {
  const { user } = useAuth();
  const { ready, online, changing, setOnline } = useDriverPresence();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: pickups = [], isPending, isError, refetch } = useQuery({
    queryKey: ['driver', 'available'],
    queryFn: getAvailablePickups,
    enabled: online,
    refetchInterval: 10000,
  });

  const accept = useMutation({
    mutationFn: async (orderId: string) => {
      const result = await acceptOrderPickup(orderId);
      if (!result.success) throw new Error(result.error ?? 'This pickup was not accepted');
      const jobs = await getDriverJobs(user!.id);
      return jobs.find((job) => job.order.id === orderId);
    },
    onSuccess: (job) => {
      toast.success('The pickup is yours. The customer has been told.');
      queryClient.invalidateQueries({ queryKey: ['driver'] });
      navigate(job ? `/driver/jobs/${job.id}` : '/driver/jobs');
    },
    onError: (error) => {
      toast.error(error.message);
      queryClient.invalidateQueries({ queryKey: ['driver', 'available'] });
    },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="New pickups" description="Your area comes first. The first driver to accept gets the order." />
      {ready && !online ? (
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <p>Go online to see new pickups.</p>
            <Button size="lg" disabled={changing} onClick={() => setOnline(true)}>Go online</Button>
          </CardContent>
        </Card>
      ) : isPending ? (
        Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-32 rounded-xl" />)
      ) : isError ? (
        <div className="space-y-3 py-10 text-center">
          <p>We could not load the pickups.</p>
          <Button onClick={() => refetch()}>Try again</Button>
        </div>
      ) : pickups.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">No new pickups right now. This list updates by itself.</p>
      ) : (
        pickups.map((pickup) => (
          <Card key={pickup.id}>
            <CardContent className="space-y-3 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{pickup.area || pickup.zone}</span>
                {pickup.serviceType === 'express' && <Badge>Express</Badge>}
                {pickup.sameZone && <Badge variant="secondary">Your area</Badge>}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{pickup.zone}</span>
                <span className="flex items-center gap-1"><Calendar className="h-4 w-4" />{pickup.pickupDate}</span>
                <span className="flex items-center gap-1"><Package className="h-4 w-4" />{pickup.itemCount} {pickup.itemCount === 1 ? 'item' : 'items'}</span>
              </div>
              <Button size="lg" className="w-full" disabled={accept.isPending} onClick={() => accept.mutate(pickup.id)}>
                {accept.isPending && accept.variables === pickup.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Accept
              </Button>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
};

export default Available;
