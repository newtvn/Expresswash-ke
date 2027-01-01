import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, CreditCard, Loader2 } from '@/components/icons';
import { PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { getOrderById } from '@/services/orderService';
import { getOrderBalance, initiateSTKPush, isValidPhoneNumber } from '@/services/paymentService';

const money = (value: number) => `KES ${value.toLocaleString()}`;

export const PayOrder = () => {
  const { order: code = '' } = useParams<{ order: string }>();
  const { user } = useAuth();
  const [phone, setPhone] = useState(user?.phone ?? '');

  useEffect(() => {
    const saved = user?.phone;
    if (saved) setPhone((current) => current || saved);
  }, [user?.phone]);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['customer', 'order-balance', code],
    queryFn: async () => {
      const order = await getOrderById(code);
      if (!order?.id) return null;
      return { order, balance: await getOrderBalance(order.id, order.total ?? 0) };
    },
    staleTime: 0,
  });

  const pay = useMutation({
    mutationFn: async () => {
      const result = await initiateSTKPush({
        phoneNumber: phone,
        amount: data!.balance.due,
        accountReference: data!.order.id!,
        transactionDesc: `Payment for ${code}`,
      });
      if (!result.success) throw new Error(result.errorMessage ?? 'The payment did not start. Please try again.');
      if (!result.redirectUrl) throw new Error('The payment page did not open. Please try again.');
      window.location.assign(result.redirectUrl);
    },
  });

  const back = (
    <Button variant="outline" asChild>
      <Link to={`/portal/orders/${code}`}><ArrowLeft className="mr-2 h-4 w-4" /> Back to the order</Link>
    </Button>
  );

  if (isPending) return <Skeleton className="mx-auto h-72 max-w-lg rounded-xl" />;
  if (isError || !data) {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <p>{isError ? 'We could not load this order.' : 'We could not find this order.'}</p>
        <div className="flex justify-center gap-2">
          {isError && <Button onClick={() => refetch()}>Try again</Button>}
          {back}
        </div>
      </div>
    );
  }

  const { order, balance } = data;
  if (order.status >= 13 || balance.due <= 0) {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
        <p className="text-lg font-semibold">
          {order.status >= 13 ? 'This order is closed, so there is nothing to pay.' : 'This order is fully paid. Thank you.'}
        </p>
        {back}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <PageHeader title="Pay for your order" description={`Order ${code}`}>{back}</PageHeader>
      <Card>
        <CardContent className="space-y-5 pt-6">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Order total</dt><dd>{money(order.total ?? 0)}</dd></div>
            {balance.paid > 0 && (
              <div className="flex justify-between"><dt className="text-muted-foreground">Already paid</dt><dd>- {money(balance.paid)}</dd></div>
            )}
            <div className="flex justify-between border-t pt-3 text-lg font-bold"><dt>To pay</dt><dd>{money(balance.due)}</dd></div>
          </dl>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (isValidPhoneNumber(phone)) pay.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="pay-phone">Phone number</Label>
              <Input
                id="pay-phone" type="tel" autoComplete="tel" placeholder="0712 345 678" value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
              {phone && !isValidPhoneNumber(phone) && (
                <p className="text-sm text-destructive">Enter a Kenyan mobile number, for example 0712 345 678.</p>
              )}
            </div>
            {pay.isError && <p role="alert" className="text-sm text-destructive">{pay.error.message}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={!isValidPhoneNumber(phone) || pay.isPending || pay.isSuccess}>
              {pay.isPending || pay.isSuccess
                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                : <CreditCard className="mr-2 h-4 w-4" />}
              Pay {money(balance.due)}
            </Button>
          </form>
          <p className="text-sm text-muted-foreground">
            You finish on PesaPal's secure page with M-Pesa, Airtel Money or a card, then come back here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default PayOrder;
