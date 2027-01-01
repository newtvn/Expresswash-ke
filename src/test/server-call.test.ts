import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isServerCall } from '../../supabase/functions/_shared/serverCall';

const token = (role: string) => `h.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.s`;
const call = (key?: string) =>
  isServerCall(new Request('https://x.test', { headers: key ? { authorization: `Bearer ${key}` } : {} }));

describe('isServerCall', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    const env: Record<string, string> = { SUPABASE_SERVICE_ROLE_KEY: 'given-key', SUPABASE_URL: 'https://p.test' };
    vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
    vi.stubGlobal('fetch', fetchMock.mockReset());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('accepts the key the function was given', async () => {
    expect(await call('given-key')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('accepts another service role key only when Supabase accepts it', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    expect(await call(token('service_role'))).toBe(true);
    expect(await call(token('service_role'))).toBe(false);
  });
  it('refuses no key, the public key, people and nonsense', async () => {
    for (const key of [undefined, token('anon'), token('authenticated'), 'nonsense']) expect(await call(key)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses when Supabase cannot be reached', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'));
    expect(await call(token('service_role'))).toBe(false);
  });
});
