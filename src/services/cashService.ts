import { supabase } from '@/lib/supabase';

export interface OrderToCollect {
  id: string;
  trackingCode: string;
  customerName: string;
  customerPhone?: string;
  status: number;
  total: number;
  paid: number;
  due: number;
}

export interface CashHandIn {
  id: string;
  driverId: string;
  driverName?: string;
  amount: number;
  method: 'office' | 'mpesa' | 'bank';
  reference?: string;
  note?: string;
  status: 'pending' | 'confirmed' | 'rejected';
  createdAt: string;
  decisionNote?: string;
}

export const HAND_IN_METHODS = { office: 'Given to the office', mpesa: 'Paid to the M-Pesa till', bank: 'Banked' } as const;

const mapHandIn = (row: Record<string, unknown>): CashHandIn => ({
  id: row.id as string,
  driverId: row.driver_id as string,
  amount: Number(row.amount),
  method: row.method as CashHandIn['method'],
  reference: (row.reference as string) ?? undefined,
  note: (row.note as string) ?? undefined,
  status: row.status as CashHandIn['status'],
  createdAt: row.created_at as string,
  decisionNote: (row.decision_note as string) ?? undefined,
});

export async function getOrdersToCollect(): Promise<OrderToCollect[]> {
  const { data, error } = await supabase.rpc('driver_orders_to_collect');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: row.id as string,
    trackingCode: row.tracking_code as string,
    customerName: (row.customer_name as string) ?? '',
    customerPhone: (row.customer_phone as string) ?? undefined,
    status: Number(row.status),
    total: Number(row.total),
    paid: Number(row.paid),
    due: Number(row.due),
  }));
}

/** Saving the same request id twice records the cash once. */
export async function collectCash(orderId: string, amount: number, requestId: string): Promise<{ outstanding: number }> {
  const { data, error } = await supabase.rpc('collect_cash', { p_order_id: orderId, p_amount: amount, p_request_id: requestId });
  if (error) throw new Error(error.message);
  return { outstanding: Number((data as Record<string, unknown>).outstanding ?? 0) };
}

export async function handInCash(input: {
  amount: number;
  method: CashHandIn['method'];
  reference?: string;
  note?: string;
  requestId: string;
}): Promise<CashHandIn> {
  const { data, error } = await supabase.rpc('hand_in_cash', {
    p_amount: input.amount,
    p_method: input.method,
    p_request_id: input.requestId,
    p_reference: input.reference || null,
    p_note: input.note || null,
  });
  if (error) throw new Error(error.message);
  return mapHandIn(data as Record<string, unknown>);
}

/** Drivers see their own, the office sees all. The newest come first. */
export async function getHandIns(status?: CashHandIn['status']): Promise<CashHandIn[]> {
  let query = supabase.from('cash_handins').select('*').order('created_at', { ascending: false }).limit(100);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map(mapHandIn);
  const ids = [...new Set(rows.map((row) => row.driverId))];
  if (ids.length === 0) return rows;
  const { data: people } = await supabase.from('profiles').select('id, name').in('id', ids);
  const names = new Map((people ?? []).map((person) => [person.id as string, person.name as string]));
  return rows.map((row) => ({ ...row, driverName: names.get(row.driverId) }));
}

export async function decideHandIn(id: string, confirm: boolean, note?: string): Promise<void> {
  const { error } = await supabase.rpc('decide_cash_handin', { p_id: id, p_confirm: confirm, p_note: note || null });
  if (error) throw new Error(error.message);
}
