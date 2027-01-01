/** The role written in a token. Only a hint: the token still has to be checked. */
function roleInToken(token: string): string | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))).role ?? null;
  } catch {
    return null;
  }
}

/**
 * True when our own server or a scheduled job is calling with the service role key.
 * A project can have more than one valid form of that key, so a key that is not the
 * one this function was given is checked with Supabase.
 */
export async function isServerCall(req: Request): Promise<boolean> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return false;
  if (token === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true;
  if (roleInToken(token) !== 'service_role') return false;

  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/admin/users?page=1&per_page=1`, {
    headers: { apikey: token, Authorization: `Bearer ${token}` },
  }).catch(() => null);
  return !!response?.ok;
}
