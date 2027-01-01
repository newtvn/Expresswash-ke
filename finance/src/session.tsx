import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

const IDLE_MINUTES = 30;
const LAST_ACTIVE = 'finance-last-active';

export interface Person { id: string; name: string; email: string; owner: boolean; /** The owner or an admin: approves any amount that someone else asked for. */ approver: boolean }
type Step = 'loading' | 'password' | 'code' | 'in';
interface Session {
  step: Step; person: Person | null; notice: string;
  signIn: (email: string, password: string) => Promise<void>;
  /** Call after the code is accepted. */
  refresh: () => Promise<void>;
  signOut: (notice?: string) => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

async function readSession(): Promise<{ step: Step; person: Person | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { step: 'password', person: null };
  const { data: profile, error } = await supabase.from('profiles').select('id, name, email, role, is_active').eq('id', session.user.id).single();
  if (error && error.code !== 'PGRST116') throw new Error('We could not check your access. Check your connection and try again.');
  if (!profile || profile.is_active === false || !['finance', 'admin', 'super_admin'].includes(profile.role)) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error('This account cannot open the finance portal. Ask the owner to add you.');
  }
  const person = { id: profile.id, name: profile.name || profile.email, email: profile.email, owner: profile.role === 'super_admin', approver: profile.role !== 'finance' };
  const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return { step: level?.currentLevel === 'aal2' ? 'in' : 'code', person };
}

const idleTooLong = () => Date.now() - Number(localStorage.getItem(LAST_ACTIVE) ?? 0) > IDLE_MINUTES * 60_000;
const markActive = () => localStorage.setItem(LAST_ACTIVE, String(Date.now()));

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<{ step: Step; person: Person | null; notice: string }>({ step: 'loading', person: null, notice: '' });

  const signOut = useCallback(async (notice = '') => {
    await supabase.auth.signOut({ scope: 'local' });
    queryClient.clear();
    setState({ step: 'password', person: null, notice });
  }, [queryClient]);

  const refresh = useCallback(async () => { setState({ ...(await readSession()), notice: '' }); }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'The email or password is not right.' : error.message);
    markActive();
    await refresh();
  }, [refresh]);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session && idleTooLong()) return signOut('You were signed out after 30 minutes without activity.');
      try { await refresh(); } catch (error) { setState({ step: 'password', person: null, notice: (error as Error).message }); }
    })();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { queryClient.clear(); setState((current) => ({ step: 'password', person: null, notice: current.notice })); }
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient, refresh, signOut]);

  useEffect(() => {
    if (state.step !== 'in' && state.step !== 'code') return;
    let last = 0;
    const active = () => { if (Date.now() - last > 10_000) { last = Date.now(); markActive(); } };
    const check = () => { if (idleTooLong()) signOut('You were signed out after 30 minutes without activity.'); };
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((name) => window.addEventListener(name, active, { passive: true }));
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 30_000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, active));
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, [state.step, signOut]);

  const value = useMemo(() => ({ ...state, signIn, refresh, signOut }), [state, signIn, refresh, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs SessionProvider');
  return session;
}
