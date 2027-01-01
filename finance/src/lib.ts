import { useQuery } from '@tanstack/react-query';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

export type BusinessSlug = 'expresswash' | 'goalhub';
export type BusinessParam = BusinessSlug | 'all';
export const BUSINESSES: Record<BusinessParam, string> = { all: 'All', expresswash: 'Expresswash', goalhub: 'Goalhub' };
export const businessName = (slug: string) => BUSINESSES[slug as BusinessParam] ?? slug;
export const isBusiness = (value?: string): value is BusinessParam => !!value && value in BUSINESSES;

export const CASH_ACCOUNTS: Record<string, string> = { bank: 'Bank', mpesa: 'M-Pesa Expresswash', mpesa_goalhub: 'M-Pesa Goalhub', cash: 'Cash' };
/** The accounts a business can have a statement for. */
export const accountsFor = (business: BusinessParam) =>
  Object.keys(CASH_ACCOUNTS).filter((key) => business === 'all' || key !== (business === 'goalhub' ? 'mpesa' : 'mpesa_goalhub'));
export const PAY_METHODS = { mpesa: 'M-Pesa', bank_transfer: 'Bank transfer', cash: 'Cash' } as const;

const amounts = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Negative amounts are in brackets, as on any statement of account. */
export const money = (value: unknown) => {
  const number = Number(value) || 0;
  return number < 0 ? `(${amounts.format(-number)})` : amounts.format(number);
};
export const kes = (value: unknown) => (Number(value) < 0 ? `(KES ${amounts.format(-Number(value))})` : `KES ${amounts.format(Number(value) || 0)}`);

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
export const monthStart = (day = today()) => `${day.slice(0, 7)}-01`;
export const addMonths = (month: string, count: number) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
};
export const monthEnd = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
};
export const day = (value?: string | null) =>
  value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' }).format(new Date(value.length === 10 ? `${value}T00:00:00+03:00` : value)) : '';
export const moment = (value?: string | null) =>
  value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' }).format(new Date(value)) : '';
export const monthName = (value: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 7)}-01T00:00:00Z`));
/** "ticket_sale_recorded" reads as "Ticket sale recorded". */
export const words = (value?: string | null) => (value ? (value.charAt(0).toUpperCase() + value.slice(1)).replace(/_/g, ' ') : '');

export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useRpc<T>(name: string, args: Record<string, unknown> = {}, enabled = true) {
  return useQuery({ queryKey: [name, args], queryFn: () => rpc<T>(name, args), enabled });
}

export function useBusiness() {
  const business = useParams().business as BusinessParam;
  return { business, name: businessName(business), readOnly: business === 'all' };
}

/** Dates and searches live in the address, so a page can be shared or refreshed. */
export function useFilters(defaults: Record<string, string>) {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? defaults[key] ?? '';
  const set = (values: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(values)) {
      if (!value || value === defaults[key]) next.delete(key); else next.set(key, value);
    }
    return next;
  }, { replace: true });
  return { get, set };
}
export function useDates() {
  const { get, set } = useFilters({ from: monthStart(), to: today() });
  return { from: get('from'), to: get('to'), set };
}

/** The address of the same section for another business. Records stay behind. */
export function useSwitchPath() {
  const { pathname, search } = useLocation();
  const [, , section = 'home', sub] = pathname.split('/');
  const keep = section === 'reports' || section === 'month-close' ? `/${sub ?? ''}` : '';
  return (business: string) => `/${business}/${section}${keep}${section === 'reports' ? search : ''}`.replace(/\/$/, '');
}
