import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Loader2, XCircle } from '@/components/icons';
import { ReceiptDownloadButton } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getOrderByUUID } from '@/services/orderService';
import { getPaymentById } from '@/services/paymentService';

const WAITING = ['pending', 'processing'];
const CHECK_FOR_MS = 2 * 60 * 1000;

/** The customer lands here from the payment page. Only the server can say it is paid. */
export const PaymentResult = () => {
  const { payment: paymentId = '' } = useParams<{ payment: string }>();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), CHECK_FOR_MS);
    return () => clearTimeout(timer);
  }, [paymentId]);

  const { data: payment, isPending, isError, refetch } = useQuery({
    queryKey: ['payment', paymentId],
    queryFn: () => getPaymentById(paymentId),
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data && WAITING.includes(query.state.data.status) ? (slow ? 30000 : 3000) : false,
  });
  const { data: order } = useQuery({
    queryKey: ['payment-order', payment?.orderId],
    queryFn: () => getOrderByUUID(payment!.orderId!),
    enabled: !!payment?.orderId,
  });

  if (isPending) return <Skeleton className="mx-auto h-72 max-w-lg rounded-xl" />;
  if (isError || !payment) {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <p>{isError ? 'We could not check this payment. Your money is safe.' : 'We could not find this payment.'}</p>
        {isError ? <Button onClick={() => refetch()}>Check again</Button> : <Button asChild><Link to="/portal/payments">All payments</Link></Button>}
      </div>
    );
  }

  const waiting = WAITING.includes(payment.status);
  const paid = payment.status === 'completed';
  const refunded = payment.status === 'refunded';
  const Icon = paid || refunded ? CheckCircle2 : waiting ? (slow ? Clock : Loader2) : XCircle;
  const title = paid
    ? 'Payment received'
    : refunded
      ? 'This payment was refunded'
      : waiting
        ? slow ? 'Still waiting for confirmation' : 'Checking your payment'
        : 'The payment did not go through';
  const detail = paid
    ? 'Thank you. Your receipt is ready.'
    : refunded
      ? 'The money was sent back to you.'
      : waiting
        ? slow
          ? 'This can take a few minutes. You can leave this page. We tell you as soon as it is confirmed, so please do not pay again yet.'
          : 'This usually takes a few seconds.'
        : 'You have not been charged for this order. You can try again.';

  return (
    <Card className="mx-auto max-w-lg">
      <CardContent className="space-y-6 py-10 text-center" aria-live="polite">
        <Icon
          className={`mx-auto h-14 w-14 ${paid || refunded ? 'text-green-600' : waiting ? 'text-primary' : 'text-destructive'} ${waiting && !slow ? 'animate-spin' : ''}`}
        />
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-muted-foreground">{detail}</p>
        </div>
        <dl className="space-y-2 rounded-xl border p-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Amount</dt><dd className="font-semibold">KES {Number(payment.amount).toLocaleString()}</dd></div>
          {order && <div className="flex justify-between"><dt className="text-muted-foreground">Order</dt><dd>{order.trackingCode}</dd></div>}
          {(payment.mpesaReceiptNumber || payment.providerReference) && (
            <div className="flex justify-between"><dt className="text-muted-foreground">Receipt number</dt><dd>{payment.mpesaReceiptNumber ?? payment.providerReference}</dd></div>
          )}
        </dl>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          {!paid && !refunded && !waiting && order && (
            <Button asChild><Link to={`/portal/orders/${order.trackingCode}/pay`}>Try again</Link></Button>
          )}
          {paid && <ReceiptDownloadButton paymentId={payment.id} size="default" />}
          {order && <Button variant={paid ? 'default' : 'outline'} asChild><Link to={`/portal/orders/${order.trackingCode}`}>See my order</Link></Button>}
        </div>
      </CardContent>
    </Card>
  );
};

export default PaymentResult;
