import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LockKeyhole, ShieldCheck, Store } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type StaffProfile = {
  display_name: string | null;
  role: 'owner' | 'manager' | 'sales' | 'stock';
  is_active: boolean;
};

export default function AuthGate({ children }: { children: (profile: StaffProfile, onSignOut: () => Promise<void>) => ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let mounted = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) setSession(nextSession);
    });
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setLoading(false);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  const userId = session?.user.id;

  useEffect(() => {
    if (!supabase || !userId) { setProfile(null); return; }
    let mounted = true;
    setLoading(true);
    supabase.from('staff_profiles')
      .select('display_name, role, is_active')
      .eq('user_id', userId)
      .single()
      .then(({ data, error: profileError }) => {
        if (!mounted) return;
        if (profileError || !data) {
          setError('This login has not been created by the PCR Owner. Ask the Owner to create your staff account.');
          void supabase?.auth.signOut();
        } else if (!data.is_active) {
          setError('This staff account is inactive. Please contact the Owner.');
          void supabase?.auth.signOut();
        } else {
          setError('');
          setProfile(data as StaffProfile);
        }
        setLoading(false);
      });
    return () => { mounted = false; };
  }, [userId]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (signInError) setError(signInError.message);
    setBusy(false);
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  }

  if (!isSupabaseConfigured || !supabase) {
    return <div className="auth-shell"><section className="auth-card"><div className="auth-brand"><Store size={24}/><span>PCR <b>MENS WEAR</b></span></div><h1>Connect your store database</h1><p>Supabase environment settings are not configured for this deployment.</p><div className="auth-message">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your local environment or hosting settings, then restart/redeploy the app.</div></section></div>;
  }

  if (loading) return <div className="auth-shell"><div className="auth-loading"><span className="auth-spinner"/>Checking secure session…</div></div>;

  if (session && profile) return <>{children(profile, signOut)}</>;

  return <div className="auth-shell"><section className="auth-card">
    <div className="auth-brand"><div className="auth-mark">P</div><span>PCR <b>MENS WEAR</b></span></div>
    <div className="auth-icon"><LockKeyhole size={21}/></div>
    <label className="auth-eyebrow">PCR STORE WORKSPACE</label>
    <h1>Welcome back</h1><p>Sign in with your staff account to manage the store.</p>
    <form onSubmit={signIn}>
      <label>Email address<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
      <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/></label>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="auth-submit" type="submit" disabled={busy}>{busy?'Signing in…':'Sign in securely'}</button>
    </form>
    <div className="auth-foot"><ShieldCheck size={15}/> Staff access only · Accounts are created by the Owner</div>
    <a className="auth-home-link" href="/"><Store size={15}/> Back to customer home</a>
  </section></div>;
}
