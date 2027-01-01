import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CreditCard } from '@/components/icons';
import { InvoiceDownloadButton, PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getInvoiceById } from '@/services/invoiceService';

const money = (value: number) => `KES ${Number(value).toLocaleString()}`;
const day = (value?: string) => (value ? new Date(value).toLocaleDateString('en-KE', { dateStyle: 'medium' }) : 'Not set');

/** One invoice, for the customer and for the office. */
export const InvoiceDetails = () => {
  const { invoice: id = '' } = useParams<{ invoice: string }>();
  const office = useLocation().pathname.startsWith('/admin');
  const list = office ? '/admin/invoices' : '/portal/invoices';
  const { data: invoice, isPending, isError, refetch } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => getInvoiceById(id),
  });
  const back = <Button variant="outline" asChild><Link to={list}><ArrowLeft className="mr-2 h-4 w-4" /> All invoices</Link></Button>;

  if (isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (isError || !invoice) {
    return (
      <div className="space-y-4 text-center">
        <p>{isError ? 'We could not load this invoice.' : 'We could not find this invoice.'}</p>
        <div className="flex justify-center gap-2">{isError && <Button onClick={() => refetch()}>Try again</Button>}{back}</div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={`Invoice ${invoice.invoiceNumber}`} description={invoice.customerName}>
        {back}
        <InvoiceDownloadButton invoiceId={invoice.id} pdfUrl={invoice.pdfUrl} size="default" />
      </PageHeader>
      <Card>
        <CardContent className="space-y-6 pt-6">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div><dt className="text-muted-foreground">Status</dt><dd className="mt-1"><StatusBadge status={invoice.status} /></dd></div>
            <div><dt className="text-muted-foreground">Order</dt><dd className="mt-1">
              {invoice.orderNumber ? <Link className="text-primary hover:underline" to={`${office ? '/admin' : '/portal'}/orders/${invoice.orderNumber}`}>{invoice.orderNumber}</Link> : 'None'}
            </dd></div>
            <div><dt className="text-muted-foreground">Issued</dt><dd className="mt-1">{day(invoice.issuedAt)}</dd></div>
            <div><dt className="text-muted-foreground">Due</dt><dd className="mt-1">{day(invoice.dueAt)}</dd></div>
          </dl>
          <Table>
            <TableHeader><TableRow><TableHead>Item</TableHead><TableHead className="text-right">Number</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
            <TableBody>
              {invoice.items.map((item, index) => (
                <TableRow key={index}>
                  <TableCell>{item.description}</TableCell>
                  <TableCell className="text-right">{item.quantity}</TableCell>
                  <TableCell className="text-right">{money(item.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <dl className="ml-auto max-w-xs space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd>{money(invoice.subtotal)}</dd></div>
            {invoice.discount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd>- {money(invoice.discount)}</dd></div>}
            <div className="flex justify-between"><dt className="text-muted-foreground">VAT</dt><dd>{money(invoice.vatAmount)}</dd></div>
            <div className="flex justify-between border-t pt-2 text-base font-bold"><dt>Total</dt><dd>{money(invoice.total)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Paid</dt><dd>{money(invoice.amountPaid)}</dd></div>
            <div className="flex justify-between font-semibold"><dt>Left to pay</dt><dd>{money(invoice.balance)}</dd></div>
          </dl>
          {!office && invoice.balance > 0 && invoice.orderNumber && invoice.status !== 'cancelled' && (
            <Button size="lg" className="w-full" asChild>
              <Link to={`/portal/orders/${invoice.orderNumber}/pay`}><CreditCard className="mr-2 h-4 w-4" /> Pay {money(invoice.balance)}</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default InvoiceDetails;
