import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote } from '@/components/icons';
import { EmptyState, PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { HAND_IN_METHODS, decideHandIn, getHandIns } from '@/services/cashService';

/** The office counts the cash and confirms it. Until then the driver still holds it. */
export const CashHandIns = () => {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState<string>();
  const [note, setNote] = useState('');
  const { data = [], isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'cash-hand-ins'],
    queryFn: () => getHandIns(),
    refetchInterval: 60_000,
  });
  const decide = useMutation({
    mutationFn: ({ id, confirm }: { id: string; confirm: boolean }) => decideHandIn(id, confirm, confirm ? undefined : note),
    onSuccess: (_, { confirm }) => {
      toast.success(confirm ? 'Cash confirmed' : 'Sent back to the driver');
      setRejecting(undefined);
      setNote('');
      queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const waiting = data.filter((row) => row.status === 'pending');
  const done = data.filter((row) => row.status !== 'pending');

  return (
    <div className="space-y-6">
      <PageHeader title="Cash from drivers" description="Count the cash, or check the till or bank message, then confirm it" />
      {isPending ? <Skeleton className="h-60 rounded-xl" /> : isError ? (
        <Button variant="outline" onClick={() => refetch()}>Could not load. Try again</Button>
      ) : (
        <>
          {waiting.length === 0 ? <EmptyState icon={Banknote} title="Nothing to confirm" description="Cash that a driver hands in appears here." /> : waiting.map((row) => (
            <Card key={row.id}>
              <CardContent className="space-y-3 pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xl font-bold">KES {row.amount.toLocaleString()}</p>
                    <p className="text-sm text-muted-foreground">
                      {row.driverName ?? 'Driver'}, {HAND_IN_METHODS[row.method].toLowerCase()}{row.reference && `, ${row.reference}`}, {new Date(row.createdAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                    {row.note && <p className="text-sm">{row.note}</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" disabled={decide.isPending} onClick={() => { setRejecting(row.id); setNote(''); }}>Not right</Button>
                    <Button disabled={decide.isPending} onClick={() => decide.mutate({ id: row.id, confirm: true })}>Confirm</Button>
                  </div>
                </div>
                {rejecting === row.id && (
                  <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); decide.mutate({ id: row.id, confirm: false }); }}>
                    <Input autoFocus required className="min-w-60 flex-1" aria-label="What is wrong" placeholder="What is wrong? The driver sees this." value={note} onChange={(event) => setNote(event.target.value)} />
                    <Button type="submit" variant="destructive" disabled={decide.isPending}>Send back</Button>
                  </form>
                )}
              </CardContent>
            </Card>
          ))}
          {done.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Earlier</h2>
              {done.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <span>{new Date(row.createdAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}, {row.driverName}, KES {row.amount.toLocaleString()}{row.decisionNote && `. ${row.decisionNote}`}</span>
                  <StatusBadge status={row.status} />
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default CashHandIns;
