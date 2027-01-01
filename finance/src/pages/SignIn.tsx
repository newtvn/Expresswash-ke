import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useSession } from '../session';
import { businessName } from '../lib';
import { BusyButton, Logo, TextField } from '../ui';

/** Both businesses in one scene: the two photos melt into each other behind the form. */
const Box = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <main className="sign-in grid min-h-screen content-end gap-8 p-4 sm:content-center sm:p-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-center lg:gap-16 lg:px-20">
    <div aria-hidden="true" className="sign-in-photo sign-in-expresswash" />
    <div aria-hidden="true" className="sign-in-photo sign-in-goalhub" />
    <div className="relative mx-auto w-full max-w-md text-white lg:mx-0 lg:mt-72 lg:max-w-xl">
      <p className="sign-in-rise brand-head text-3xl leading-tight sm:text-4xl lg:text-6xl">Two businesses,<br />one portal.</p>
      <ul className="sign-in-rise mt-5 flex flex-wrap gap-x-7 gap-y-3 [animation-delay:.25s] lg:mt-9">
        {['expresswash', 'goalhub'].map((slug) => (
          <li key={slug} className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white lg:h-12 lg:w-12"><Logo slug={slug} className="h-7 w-7 lg:h-8 lg:w-8" /></span>
            <b data-brand={slug} className="brand-name text-lg lg:text-xl">{businessName(slug)}</b>
          </li>
        ))}
      </ul>
    </div>
    <div className="sign-in-rise relative mx-auto w-full max-w-md space-y-6 rounded-3xl bg-white p-6 shadow-2xl [animation-delay:.45s] sm:p-8">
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
