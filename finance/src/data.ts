import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Account, Bill } from './types';

export const useAccounts = () => useQuery({
  queryKey: ['accounts'], staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase.from('chart_of_accounts').select('id, code, name, account_type, system_key, active').order('code');
    if (error) throw new Error(error.message);
    return data as Account[];
  },
});
export const accountOptions = (accounts: Account[] = [], types?: string[]): [string, string][] =>
  accounts.filter((account) => account.active && (!types || types.includes(account.account_type))).map((account) => [account.id, `${account.code} ${account.name}`]);

export const BILL_COLUMNS = 'id, business, bill_number, status, issue_date, due_date, total, tax_total, amount_paid, balance_due, notes, posted_journal_entry_id, metadata, contacts(name)';
export const useBills = ({ business, supplier }: { business: string; supplier?: string }, enabled = true) => useQuery({
  queryKey: ['bills', business, supplier], enabled,
  queryFn: async () => {
    let query = supabase.from('bills').select(BILL_COLUMNS).neq('status', 'void').order('balance_due', { ascending: false }).order('issue_date', { ascending: false }).limit(200);
    if (business !== 'all') query = query.eq('business', business);
    if (supplier) query = query.eq('supplier_contact_id', supplier);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data as unknown as Bill[];
  },
});
