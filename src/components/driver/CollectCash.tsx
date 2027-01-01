import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote, Loader2 } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { collectCash } from '@/services/cashService';

/** Records cash from a customer. The id stays the same until it is saved, so a retry never counts twice. */
export const CollectCash = ({ orderId, due, onDone }: { orderId: string; due: number; onDone?: () => void }) => {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String(due));
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const value = Number(amount);

  const save = useMutation({
    mutationFn: () => collectCash(orderId, value, requestId),
    onSuccess: ({ outstanding }) => {
      toast.success(outstanding > 0 ? `Saved. KES ${outstanding.toLocaleString()} is still owed.` : 'Saved. The order is fully paid.');
      setRequestId(crypto.randomUUID());
      setAmount(String(outstanding));
      queryClient.invalidateQueries({ queryKey: ['driver'] });
      onDone?.();
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex-1">
        <Label htmlFor={`cash-${orderId}`}>Cash received (KES)</Label>
        <Input
          id={`cash-${orderId}`} type="number" inputMode="decimal" min="1" max={due} step="0.01" value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={!(value > 0) || value > due || save.isPending}>
        {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Banknote className="mr-2 h-4 w-4" />} Save
      </Button>
    </form>
  );
};
