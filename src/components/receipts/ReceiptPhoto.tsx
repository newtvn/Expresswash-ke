import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getReceiptPhoto } from '@/services/receiptService';

export const ReceiptPhoto = ({ path }: { path: string }) => {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['receipt-photo', path],
    queryFn: () => getReceiptPhoto(path),
    staleTime: 8 * 60 * 1000,
  });
  if (isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (isError) return <Button variant="outline" onClick={() => refetch()}>The photo did not open. Try again</Button>;
  return (
    <div className="space-y-2">
      {!data.isPdf && <a href={data.url} target="_blank" rel="noopener noreferrer"><img src={data.url} alt="The receipt" className="mx-auto max-h-[70vh] w-full rounded-xl border object-contain" /></a>}
      <Button variant="outline" size="sm" asChild>
        <a href={data.url} target="_blank" rel="noopener noreferrer">Open full size <ExternalLink className="ml-2 h-4 w-4" /></a>
      </Button>
    </div>
  );
};
