import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useSession } from '../session';
import { businessName } from '../lib';
import { BusyButton, Logo, TextField } from '../ui';

const Box = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <main className="grid min-h-screen grid-rows-[auto_1fr] lg:grid-cols-2 lg:grid-rows-1">
    <div className="grid grid-cols-2 lg:grid-cols-1 lg:grid-rows-2">
      {['expresswash', 'goalhub'].map((slug) => (
        <div key={slug} data-brand={slug} className="brand-band flex flex-col items-start justify-end gap-3 p-4 sm:p-6 lg:p-10">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white lg:h-20 lg:w-20"><Logo slug={slug} className="h-9 w-9 lg:h-14 lg:w-14" /></span>
          <b className="brand-head text-lg lg:text-4xl">{businessName(slug)}</b>
        </div>
      ))}
    </div>
    <div className="mx-auto w-full max-w-sm space-y-6 self-center px-4 py-8">
      <div><p className="text-sm font-medium text-muted-foreground">Group Finance</p><h1 className="mt-1 text-2xl font-semibold">{title}</h1><p className="mt-1 text-muted-foreground">{text}</p></div>
      {children}
    </div>
  </main>
);
const useNext = () => {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return from?.startsWith('/') && !from.startsWith('//') ? from : '/all/home';
};

export function SignIn() {
  const { step, notice, signIn } = useSession();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const submit = useMutation({ mutationFn: () => signIn(email, password) });
  if (step === 'in') return <Navigate to={next} replace />;
  if (step === 'code') return <Navigate to="/sign-in/code" replace state={{ from: next }} />;
  return (
    <Box title="Sign in" text="For the finance manager, admins and the owner.">
      {notice && <p role="status" className="rounded-xl border bg-secondary p-3 text-sm">{notice}</p>}
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit.mutate(); }}>
        <TextField label="Email" type="email" autoComplete="username" required autoFocus value={email} onValue={setEmail} />
        <TextField label="Password" type="password" autoComplete="current-password" required value={password} onValue={setPassword} />
        <BusyButton type="submit" size="lg" className="w-full" busy={submit.isPending || step === 'loading'}>Continue</BusyButton>
      </form>
    </Box>
  );
}

interface Setup { factorId: string; qr?: string; secret?: string }

/** The second step. The first time it also links the person's authenticator app. */
export function SignInCode() {
  const { step, refresh, signOut } = useSession();
  const next = useNext();
  const [code, setCode] = useState('');
  const started = useRef(false);
  const setup = useMutation({
    mutationFn: async (): Promise<Setup> => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw new Error(error.message);
      const ready = data.totp[0];
      if (ready) return { factorId: ready.id };
      // A setup that was never finished is replaced.
      for (const factor of data.all.filter((item) => item.status === 'unverified')) await supabase.auth.mfa.unenroll({ factorId: factor.id });
      const { data: made, error: failed } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Finance portal', issuer: 'Group Finance' });
      if (failed) throw new Error(failed.message);
      return { factorId: made.id, qr: made.totp.qr_code, secret: made.totp.secret };
    },
  });
  const verify = useMutation({
    mutationFn: async (value: string) => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.data!.factorId, code: value });
      if (error) throw new Error('That code is not right. Use the newest one in your app.');
      await refresh();
    },
    onError: () => setCode(''),
  });
  const { mutate: start } = setup;
  useEffect(() => { if (step === 'code' && !started.current) { started.current = true; start(); } }, [step, start]);

  if (step === 'in') return <Navigate to={next} replace />;
  if (step === 'password') return <Navigate to="/sign-in" replace state={{ from: next }} />;
  const first = !!setup.data?.qr;
  return (
    <Box title={first ? 'Set up your sign-in code' : 'Enter your code'} text={first ? 'Scan this with an authenticator app, such as Google Authenticator. Then type the six numbers it shows.' : 'Type the six numbers from your authenticator app.'}>
      {first && (
        <div className="space-y-3 rounded-2xl border p-4 text-center">
          <img src={setup.data!.qr} alt="Code to scan with your authenticator app" className="mx-auto h-44 w-44" />
          <p className="text-sm text-muted-foreground">Or type this key into the app</p>
          <p className="select-all break-all font-mono text-sm">{setup.data!.secret}</p>
        </div>
      )}
      <div className="flex justify-center">
        <InputOTP maxLength={6} value={code} autoFocus disabled={!setup.data || verify.isPending} aria-label="Six number code" onChange={(value) => { setCode(value); if (value.length === 6) verify.mutate(value); }}>
          <InputOTPGroup>{[0, 1, 2, 3, 4, 5].map((index) => <InputOTPSlot key={index} index={index} className="h-12 w-11 text-lg" />)}</InputOTPGroup>
        </InputOTP>
      </div>
      {verify.isPending && <p role="status" className="text-center text-sm text-muted-foreground">Checking</p>}
      {setup.isError && <Button variant="outline" className="w-full" onClick={() => setup.mutate()}>Try again</Button>}
      <Button variant="ghost" className="w-full" onClick={() => signOut()}>Use another account</Button>
    </Box>
  );
}
