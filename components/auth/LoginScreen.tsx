'use client';

import { BooranLogo } from '@/components/ui/BooranLogo';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { authApi } from '@/lib/api';
import { LockKeyhole, Eye, EyeOff } from 'lucide-react';

export function LoginScreen() {
  const { login, authError, retry } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [activationToken, setActivationToken] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [activated, setActivated] = useState(false);
  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('activate');
    if (token) setActivationToken(token);
  }, []);
  return <main className="min-h-dvh bg-[#171b22] px-4 py-10 text-white flex items-center justify-center">
    <div className="w-full max-w-md">
      <div className="mb-8 flex flex-col items-center gap-3">
        <BooranLogo className="w-72 p-3" sizes="288px" priority />
        <p className="text-sm font-medium tracking-wide text-slate-300">Sales Floor OS</p>
      </div>
      <section className="rounded-3xl border border-white/10 bg-white p-6 text-slate-900 shadow-2xl sm:p-8">
        <LockKeyhole className="mb-4 text-red-600" size={28} />
        <h1 className="text-2xl font-bold">{activationToken ? 'Activate your staff account' : 'Sign in to your showroom'}</h1>
        <p className="mt-2 text-sm text-slate-500">{activationToken ? 'Enter your six-digit setup code and choose your own password.' : 'Use your account to access your authorised locations.'}</p>
        {activated && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Account activated. Sign in with your new password.</p>}
        {authError && <div role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{authError}<button onClick={retry} className="ml-2 underline">Retry connection</button></div>}
        <form className="mt-6 space-y-5" onSubmit={async (event) => {
          event.preventDefault(); setSubmitting(true); setError(null);
          try {
            if (activationToken) {
              await authApi.activate(activationToken, setupCode, password);
              window.history.replaceState(null, '', window.location.pathname + window.location.search);
              setActivationToken(''); setSetupCode(''); setPassword(''); setVisible(false); setActivated(true);
            } else {
              await login(email, password);
            }
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Unable to complete account access.');
          } finally { setSubmitting(false); }
        }}>
          {activationToken
            ? <label className="block text-sm font-semibold">Setup code<input type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required value={setupCode} onChange={(event) => setSetupCode(event.target.value)} className="mt-2 block min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-normal" /></label>
            : <label className="block text-sm font-semibold">Email address<input type="email" required autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 block min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-normal" /></label>}
          <label className="block text-sm font-semibold" htmlFor="login-password">{activationToken ? 'New password (at least 12 characters)' : 'Password'}</label>
          <div className="relative !mt-2"><input id="login-password" type={visible ? 'text' : 'password'} required minLength={activationToken ? 12 : undefined} maxLength={256} autoComplete={activationToken ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} className="block min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-3 pr-12" /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)} className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-slate-500">{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button disabled={submitting} className="min-h-12 w-full rounded-xl bg-red-600 px-4 font-bold text-white hover:bg-red-700 disabled:opacity-60">{activationToken ? (submitting ? 'Activating…' : 'Activate account') : (submitting ? 'Signing in…' : 'Sign in')}</button>
        </form>
      </section>
      <p className="mt-6 text-center text-xs text-slate-400">Booran Motors · Authorised staff access</p>
    </div>
  </main>;
}
