import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from '@/components/icons';
import { ReceiptDetails } from '@/pages/driver/Receipts';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/lib/supabase';

/** A receipt typed in by the office, or one sent with a photo. */
export const ReceiptRecord = () => {
  const { receipt: id = '' } = useParams<{ receipt: string }>();
  const { data: typed, isPending } = useQuery({
    queryKey: ['admin', 'receipt', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('receipts').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });
  if (isPending) return <Skeleton className="mx-auto h-96 max-w-2xl rounded-xl" />;
  if (!typed) return <ReceiptDetails />;
  const rows: [string, string | null][] = [
    ['For', typed.category], ['Date', typed.date], ['Reference', typed.reference_number],
    ['Details', typed.description], ['Notes', typed.notes], ['Voided because', typed.void_reason],
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Button variant="ghost" size="sm" asChild><Link to="/admin/receipts"><ArrowLeft className="mr-2 h-4 w-4" /> Receipts</Link></Button>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <h1 className="text-2xl font-bold">{typed.vendor}, KES {Number(typed.amount).toLocaleString()}</h1>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
};

export default ReceiptRecord;
