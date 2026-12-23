import { useEffect, useState } from 'react';
import { LogIn, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type CustomerProfile = { user_id: string; phone: string };

function normalizeIndianMobile(value: string) {
  const digits = value.replace(/\\D/g, '');
  if (digits.length === 10) return '+91' + digits;
  if (digits.length === 12 && digits.startsWith('91')) return '+' + digits;
  return null;
}

export default function CustomerAccount() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) { setChecking(false); return; }
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next);
    });
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setChecking(false); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user.id) { setProfile(null); return; }
    let active = true;
    supabase.from('customer_profiles').select('user_id, phone').eq('user_id', session.user.id).maybeSingle()
      .then(({ data }) => { if (active) setProfile(data as CustomerProfile | null); });
    return () => { active = false; };
  }, [session?.user.id]);

  async function sendCode() {
    if (!supabase) return;
    const normalized = normalizeIndianMobile(phone);
    if (!normalized) { setError('Enter a valid 10-digit Indian mobile number.'); return; }
    setBusy(true); setError(''); setMessage('');
    const { error: sendError } = await supabase.auth.signInWithOtp({
      phone: normalized,
      options: { shouldCreateUser: true },
    });
    if (sendError) setError(sendError.message);
    else { setPhone(normalized); setOtpSent(true); setMessage('Verification code sent. Please check your mobile.'); }
    setBusy(false);
  }

  async function verifyCode() {
    if (!supabase) return;
    const normalized = normalizeIndianMobile(phone);
    if (!normalized || !/^\\d{6}$/.test(otp.trim())) { setError('Enter the 6-digit verification code.'); return; }
    setBusy(true); setError(''); setMessage('');
    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      phone: normalized, token: otp.trim(), type: 'sms',
    });
    if (verifyError || !data.user) {
      setError(verifyError?.message || 'Verification could not be completed. Please try again.');
      setBusy(false);
      return;
    }
    const { error: profileError } = await supabase.from('customer_profiles').upsert(
      { user_id: data.user.id, phone: normalized },
      { onConflict: 'user_id' },
    );
    if (profileError) {
      setError('Your number was verified, but the customer profile could not be saved. Please contact the store.');
    } else {
      setMessage('Mobile number verified. You are signed in.');
      setOpen(false); setOtpSent(false); setOtp('');
    }
    setBusy(false);
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setProfile(null); setSession(null); setOtpSent(false); setOtp(''); setMessage('You have signed out.');
    setBusy(false);
  }

  if (checking) return <span className="shop-account-status">Checking account…</span>;
  if (profile) return <div className="shop-account-wrap">
    <button className="shop-account-button" onClick={() => void signOut()} disabled={busy}>
      <UserRound size={16}/><span>My account</span><LogOut size={14}/>
    </button>
  </div>;

  return <div className="shop-account-wrap">
    <button className="shop-account-button" onClick={() => { setOpen(v => !v); setError(''); }}>
      <LogIn size={16}/><span>Customer login</span>
    </button>
    {open && <div className="shop-account-panel">
      <div className="shop-account-panel-heading"><div><span className="shop-eyebrow">PCR CUSTOMER ACCOUNT</span><h2>Sign in with mobile</h2></div><button onClick={() => setOpen(false)} aria-label="Close customer login">×</button></div>
      <p>Use your Indian mobile number to receive a one-time verification code.</p>
      <label>Mobile number
        <div className="shop-phone-input"><span>+91</span><input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={phone.replace(/^\\+91/, '')} onChange={e => setPhone(e.target.value.replace(/\\D/g, '').slice(0, 10))} placeholder="10-digit mobile number" disabled={otpSent}/></div>
      </label>
      {otpSent && <label>6-digit verification code<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\\D/g, '').slice(0, 6))} placeholder="Enter OTP"/></label>}
      {error && <div className="shop-account-error" role="alert">{error}</div>}
      {message && <div className="shop-account-message" role="status">{message}</div>}
      {!otpSent
        ? <button className="shop-add-button" onClick={() => void sendCode()} disabled={busy}>{busy ? 'SENDING…' : 'SEND VERIFICATION CODE'}</button>
        : <><button className="shop-add-button" onClick={() => void verifyCode()} disabled={busy}>{busy ? 'VERIFYING…' : 'VERIFY & SIGN IN'}</button><button className="shop-account-resend" onClick={() => { setOtpSent(false); setOtp(''); setError(''); setMessage(''); }} disabled={busy}>Change mobile number</button></>}
      <div className="shop-account-secure"><ShieldCheck size={14}/> Customer access only. Staff accounts use Staff login.</div>
    </div>}
  </div>;
}
