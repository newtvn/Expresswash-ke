import { supabase } from '@/lib/supabase';
import { deviceName } from '@/lib/deviceName';

export const SIGN_INS_PER_PAGE = 50;

export interface SignInEntry extends Record<string, unknown> {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  role: string;
  signedInAt: string;
  method: string;
  ip: string;
  device: string;
}

export interface SignInFilters {
  search?: string;
  role?: string;
  userId?: string;
  /** Nairobi calendar days, YYYY-MM-DD */
  from?: string;
  to?: string;
}

const METHODS: Record<string, string> = {
  password: 'Password',
  oauth: 'Google',
  otp: 'Email link',
  magiclink: 'Email link',
  'email/signup': 'New account',
  recovery: 'Password reset',
  invite: 'Invitation',
};

const startOfDay = (day: string, plusDays = 0) =>
  new Date(new Date(`${day}T00:00:00+03:00`).getTime() + plusDays * 86_400_000).toISOString();

/** Newest first. Pass the last entry of one page to get the next. */
export const getSignIns = async (filters: SignInFilters = {}, after?: SignInEntry): Promise<SignInEntry[]> => {
  const { data, error } = await supabase.rpc('sign_in_log_page', {
    p_search: filters.search?.trim() || null,
    p_role: filters.role || null,
    p_user: filters.userId || null,
    p_from: filters.from ? startOfDay(filters.from) : null,
    p_to: filters.to ? startOfDay(filters.to, 1) : null,
    p_before: after?.signedInAt ?? null,
    p_before_id: after?.id ?? null,
    p_limit: SIGN_INS_PER_PAGE,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, string | boolean | null>[]).map((row) => {
    const method = METHODS[row.method as string] ?? (row.method as string) ?? '';
    return {
      id: row.id as string,
      userId: row.user_id as string | null,
      name: row.name as string,
      email: row.email as string,
      role: row.role as string,
      signedInAt: row.signed_in_at as string,
      method: row.second_step ? `${method || 'Signed in'}, with code` : method,
      ip: (row.ip as string) ?? '',
      device: deviceName(row.user_agent as string),
    };
  });
};
