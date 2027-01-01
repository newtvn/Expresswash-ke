import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, ChevronRight } from '@/components/icons';
import { toast } from 'sonner';
import { ReceiptForm } from '@/components/receipts/ReceiptForm';
import { ReceiptPhoto } from '@/components/receipts/ReceiptPhoto';
import { PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { PAID_WITH, RECEIPT_CATEGORIES, getMyReceipts, getReceipt, type ExpenseReceipt } from '@/services/receiptService';

const money = (value: number) => `KES ${value.toLocaleString()}`;
const badge = (receipt: ExpenseReceipt) =>
  receipt.status === 'waiting' ? 'pending' : receipt.status === 'declined' ? 'rejected' : 'approved';
const Back = () => (
  <Button variant="ghost" size="sm" asChild>
    <Link to={useLocation().pathname.startsWith('/admin') ? '/admin/receipts' : '/driver/receipts'}><ArrowLeft className="mr-2 h-4 w-4" /> Receipts</Link>
  </Button>
);

export const Receipts = () => {
  const { user } = useAuth();
  const { data = [], isPending, isError, refetch } = useQuery({
    queryKey: ['driver', 'receipts', user?.id],
    queryFn: () => getMyReceipts(user!.id),
    enabled: !!user?.id,
  });
  const owed = data.filter((entry) => entry.status === 'approved' && entry.paidWith === 'own_money' && !entry.reimbursedAt)
    .reduce((sum, entry) => sum + entry.amount, 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Receipts" description="Fuel and anything else you paid for work">
        <Button size="lg" asChild><Link to="/driver/receipts/new"><Camera className="mr-2 h-4 w-4" /> Add a receipt</Link></Button>
      </PageHeader>
      {owed > 0 && <p className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">You will be paid back {money(owed)}.</p>}
      {isPending ? <Skeleton className="h-40 rounded-xl" /> : isError ? (
        <Button variant="outline" onClick={() => refetch()}>Could not load. Try again</Button>
      ) : data.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">You have not sent any receipts yet.</p>
      ) : data.map((receipt) => (
        <Link key={receipt.id} to={`/driver/receipts/${receipt.id}`} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4 hover:border-primary/40">
          <div>
            <p className="font-semibold">{money(receipt.amount)}</p>
            <p className="text-sm text-muted-foreground">{RECEIPT_CATEGORIES[receipt.category]}{receipt.supplier && `, ${receipt.supplier}`}, {receipt.receiptDate}</p>
          </div>
          <div className="flex items-center gap-2"><StatusBadge status={badge(receipt)} /><ChevronRight className="h-4 w-4 text-muted-foreground" /></div>
        </Link>
      ))}
    </div>
  );
};

export const NewReceipt = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  if (!user) return null;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Back />
      <PageHeader title="Add a receipt" description="Take a photo. We fill in the rest and you check it." />
      <ReceiptForm
        userId={user.id}
        driver={user.role === 'driver'}
        business="expresswash"
        onSaved={() => {
          toast.success('Sent to finance. You get a message when it is approved.');
          queryClient.invalidateQueries({ queryKey: ['driver'] });
          navigate('/driver/receipts', { replace: true });
        }}
      />
    </div>
  );
};

export const ReceiptDetails = () => {
  const { receipt: id = '' } = useParams<{ receipt: string }>();
  const { data: receipt, isPending } = useQuery({ queryKey: ['driver', 'receipt', id], queryFn: () => getReceipt(id) });
  if (isPending) return <Skeleton className="mx-auto h-96 max-w-2xl rounded-xl" />;
  if (!receipt) return <div className="space-y-4 py-10 text-center"><p>We could not find this receipt.</p><Back /></div>;
  const rows: [string, string | undefined][] = [
    ['For', RECEIPT_CATEGORIES[receipt.category]],
    ['Shop or station', receipt.supplier],
    ['Receipt number', receipt.receiptNumber],
    ['Date', receipt.receiptDate],
    ['Litres', receipt.litres?.toLocaleString()],
    ['Number plate', receipt.vehiclePlate],
    ['Odometer', receipt.odometer ? `${receipt.odometer.toLocaleString()} km` : undefined],
    ['Paid with', PAID_WITH[receipt.paidWith]],
    ['Paid back', receipt.paidWith === 'own_money' && receipt.status === 'approved'
      ? receipt.reimbursedAt ? new Date(receipt.reimbursedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' }) : 'Not yet' : undefined],
    ['Note', receipt.note],
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Back />
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{money(receipt.amount)}</h1><StatusBadge status={badge(receipt)} /></div>
          {receipt.decisionNote && <p className="rounded-lg bg-muted p-3 text-sm">Finance: {receipt.decisionNote}</p>}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
          </dl>
          <ReceiptPhoto path={receipt.path} />
        </CardContent>
      </Card>
    </div>
  );
};
