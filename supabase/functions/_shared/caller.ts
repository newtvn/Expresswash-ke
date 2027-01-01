import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface Caller {
  id: string;
  role: string;
  name: string;
}

/** The signed-in person behind a request, with their current role. */
export async function getCaller(req: Request): Promise<Caller | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data } = await supabase.auth.getUser(token);
  if (!data?.user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, name, is_active')
    .eq('id', data.user.id)
    .maybeSingle();
  if (!profile?.is_active) return null;

  return { id: data.user.id, role: String(profile.role), name: String(profile.name ?? '') };
}

export const isOffice = (caller: Caller | null): boolean =>
  !!caller && ['admin', 'super_admin', 'finance'].includes(caller.role);
