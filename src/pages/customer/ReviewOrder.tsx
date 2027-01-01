import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2 } from '@/components/icons';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ORDER_STATUS } from '@/constants/orderStatus';
import { useAuth } from '@/hooks/useAuth';
import { getOrderById } from '@/services/orderService';
import { getDeliveredOrdersWithoutReview, submitReview } from '@/services/reviewService';
import { StarRating } from './Reviews';

export const ReviewOrder = () => {
  const { order: code = '' } = useParams<{ order: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [service, setService] = useState(0);
  const [driver, setDriver] = useState(0);
  const [comment, setComment] = useState('');

  const { data, isPending } = useQuery({
    queryKey: ['reviews', 'order', code, user?.id],
    queryFn: async () => {
      const order = await getOrderById(code);
      if (!order?.id || !user) return null;
      const open = await getDeliveredOrdersWithoutReview(user.id);
      return { order, open: open.some((entry) => entry.id === order.id) };
    },
    enabled: !!user?.id,
    staleTime: 0,
  });

  const send = useMutation({
    mutationFn: async () => {
      const result = await submitReview(
        { orderId: data!.order.id!, rating: service, serviceRating: service, driverRating: driver || service, comment: comment.trim() },
        user!.id,
      );
      if (!result.success) throw new Error(result.error ?? 'Your review was not sent');
    },
    onSuccess: () => {
      toast.success('Thank you for your review');
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      navigate(`/portal/orders/${code}`, { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const back = (
    <Button variant="outline" asChild>
      <Link to={`/portal/orders/${code}`}><ArrowLeft className="mr-2 h-4 w-4" /> Back to the order</Link>
    </Button>
  );
  if (isPending) return <Skeleton className="mx-auto h-72 max-w-lg rounded-xl" />;
  if (!data || data.order.status !== ORDER_STATUS.DELIVERED || !data.open) {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <p>
          {!data
            ? 'We could not find this order.'
            : data.order.status !== ORDER_STATUS.DELIVERED
              ? 'You can review this order once it is delivered.'
              : 'You have already reviewed this order. Thank you.'}
        </p>
        {back}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <PageHeader title="How did we do?" description={`Order ${data.order.trackingCode}`}>{back}</PageHeader>
      <Card>
        <CardContent className="space-y-6 pt-6">
          <div className="space-y-2"><Label>The cleaning</Label><StarRating rating={service} onRate={setService} interactive /></div>
          <div className="space-y-2"><Label>The driver</Label><StarRating rating={driver} onRate={setDriver} interactive /></div>
          <div className="space-y-2">
            <Label htmlFor="review-comment">Anything to add? (optional)</Label>
            <Textarea id="review-comment" rows={4} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />
          </div>
          <Button size="lg" className="w-full" disabled={service === 0 || send.isPending} onClick={() => send.mutate()}>
            {send.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Send review
          </Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default ReviewOrder;
