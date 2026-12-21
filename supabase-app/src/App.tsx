import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import './pages.css';

type Order = { id: string; reference: string; amount_kobo: number; status: string; created_at: string };
type Wallet = { balance_kobo: number };
type UserPasskey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };
type AppPage = 'home' | 'data' | 'settings' | 'support';
type DataPlan = { network: string; planCode: string; name: string; sellingPriceKobo: number };
type RecoveryStep = 'none' | 'email-sent' | 'phone-code' | 'new-password';
const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(kobo / 100);
async function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null && 'context' in error && error.context instanceof Response) {
    const body = await error.context.clone().json().catch(() => null) as { error?: unknown } | null;
    if (typeof body?.error === 'string') return body.error;
  }
  return error instanceof Error ? error.message : fallback;
}
const toSupabasePhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  return null;
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email');
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('none');
  const [amount, setAmount] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState<AppPage>('home');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passkeys, setPasskeys] = useState<UserPasskey[]>([]);
  const [dataNetwork, setDataNetwork] = useState('MTN');
  const [dataPlans, setDataPlans] = useState<DataPlan[]>([]);
  const [dataPlanCode, setDataPlanCode] = useState('');
  const [dataPhone, setDataPhone] = useState('');
  const [dataLoading, setDataLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecoveryStep('new-password');
    });
    return () => subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    if (!session?.user) return;
    const [walletResult, orderResult] = await Promise.all([
      supabase.from('wallets').select('balance_kobo').eq('user_id', session.user.id).maybeSingle(),
      supabase.from('orders').select('id,reference,amount_kobo,status,created_at').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(25),
    ]);
    if (walletResult.error) setMessage(walletResult.error.message); else setWallet(walletResult.data);
    if (orderResult.error) setMessage(orderResult.error.message); else setOrders(orderResult.data ?? []);
  }, [session]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function submitPhoneAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const normalizedPhone = toSupabasePhone(phone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number, for example 08012345678.');
      if (!/^\d{6}$/.test(password)) {
        throw new Error('Your password must be exactly 6 digits.');
      }
      const result = mode === 'register'
        ? await supabase.auth.signUp({ phone: normalizedPhone, password, options: { data: { display_name: displayName } } })
        : await supabase.auth.signInWithPassword({ phone: normalizedPhone, password });
      if (result.error) throw result.error;
      if (mode === 'register' && !result.data.session) {
        setPhoneOtpSent(true);
        setMessage('We sent a verification code by SMS. Enter it below to finish creating your account.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }

  async function submitEmailAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if (!/^\d{6}$/.test(password)) throw new Error('Your password must be exactly 6 digits.');
      const result = mode === 'register'
        ? await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName } } })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (mode === 'register' && !result.data.session) {
        setMessage('Account created. Check your email to confirm your address, then sign in.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }

  async function verifyPhoneCode(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const normalizedPhone = toSupabasePhone(phone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number.');
      const { error } = await supabase.auth.verifyOtp({ phone: normalizedPhone, token: otp, type: 'sms' });
      if (error) throw error;
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Code verification failed.'); }
    finally { setBusy(false); }
  }

  async function beginPasswordRecovery() {
    setBusy(true); setMessage('');
    try {
      if (authMethod === 'email') {
        if (!email.trim()) throw new Error('Enter the email address on your account first.');
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}${window.location.pathname}`,
        });
        if (error) throw error;
        setRecoveryStep('email-sent');
        setMessage('If an account exists for that email, a password reset link will be sent.');
      } else {
        const normalizedPhone = toSupabasePhone(phone);
        if (!normalizedPhone) throw new Error('Enter the 11-digit phone number on your account first.');
        const { error } = await supabase.auth.signInWithOtp({
          phone: normalizedPhone,
          options: { shouldCreateUser: false },
        });
        if (error) throw error;
        setRecoveryStep('phone-code');
        setMessage('If an account exists for that phone number, a verification code will be sent by SMS.');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not start password recovery.'); }
    finally { setBusy(false); }
  }

  async function verifyRecoveryPhone(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const normalizedPhone = toSupabasePhone(phone);
      if (!normalizedPhone) throw new Error('Enter a valid 11-digit Nigerian phone number.');
      const { error } = await supabase.auth.verifyOtp({ phone: normalizedPhone, token: otp, type: 'sms' });
      if (error) throw error;
      setRecoveryStep('new-password');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Code verification failed.'); }
    finally { setBusy(false); }
  }

  async function saveRecoveredPassword(event: FormEvent) {
    event.preventDefault(); setMessage('');
    if (!/^\d{6}$/.test(newPassword)) { setMessage('Choose a password with exactly 6 digits.'); return; }
    if (newPassword !== confirmPassword) { setMessage('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword(''); setConfirmPassword('');
      setRecoveryStep('none');
      setMessage('Your password has been reset.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not reset your password.'); }
    finally { setBusy(false); }
  }

  async function fundWallet(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    const nairaAmount = Number(amount);
    if (!Number.isFinite(nairaAmount) || nairaAmount < 100 || nairaAmount > 50000) {
      setMessage('Enter an amount between ₦100 and ₦50,000.'); setBusy(false); return;
    }
    try {
      const { data, error } = await supabase.functions.invoke('create-paystack-checkout', {
        body: { amountKobo: Math.round(nairaAmount * 100), email: checkoutEmail || session?.user.email },
      });
      if (error) throw error;
      if (!data?.authorizationUrl) throw new Error('Checkout URL was not returned.');
      window.location.assign(data.authorizationUrl);
    } catch (error) { setMessage(await getErrorMessage(error, 'Could not start checkout.')); setBusy(false); }
  }

  async function loadDataPlans(network: string) {
    setDataLoading(true);
    setDataPlans([]);
    setDataPlanCode('');
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: { action: 'plans', network },
      });
      if (error) throw error;
      const plans = data?.plans?.[network];
      if (!Array.isArray(plans)) throw new Error('ClubKonnect plans were not returned.');
      setDataPlans(plans);
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not load data plans.'));
    } finally {
      setDataLoading(false);
    }
  }

  async function buyData(event: FormEvent) {
    event.preventDefault();
    if (!dataPlanCode) {
      setMessage('Choose a data plan first.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('clubkonnect-data', {
        body: { action: 'buy', network: dataNetwork, planCode: dataPlanCode, phone: dataPhone },
      });
      if (error) throw error;
      if (!data?.success) throw new Error('The data purchase did not complete.');
      await refresh();
      setMessage(`Data purchase successful: ${data.planName}.`);
    } catch (error) {
      setMessage(await getErrorMessage(error, 'Could not buy data.'));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() { await supabase.auth.signOut(); setWallet(null); setOrders([]); }

  function passkeyAvailable() {
    return typeof window !== 'undefined' && window.isSecureContext && 'PublicKeyCredential' in window;
  }

  async function signInWithPasskey() {
    setBusy(true); setMessage('');
    try {
      if (!passkeyAvailable()) throw new Error('Passkey sign-in requires a supported browser and a secure HTTPS connection.');
      const { error } = await supabase.auth.signInWithPasskey();
      if (error) throw error;
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Passkey sign-in failed.'); }
    finally { setBusy(false); }
  }

  async function refreshPasskeys() {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) throw error;
    setPasskeys(data ?? []);
  }

  async function registerPasskey() {
    setBusy(true); setMessage('');
    try {
      if (!passkeyAvailable()) throw new Error('Passkeys require a supported browser and a secure HTTPS connection.');
      const { error } = await supabase.auth.registerPasskey();
      if (error) throw error;
      await refreshPasskeys();
      setMessage('Passkey added. You can now sign in with your device biometrics, PIN, or security key.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not add a passkey.'); }
    finally { setBusy(false); }
  }

  async function removePasskey(passkeyId: string) {
    if (!window.confirm('Remove this passkey from your account?')) return;
    setBusy(true); setMessage('');
    try {
      const { error } = await supabase.auth.passkey.delete({ passkeyId });
      if (error) throw error;
      await refreshPasskeys();
      setMessage('Passkey removed.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not remove the passkey.'); }
    finally { setBusy(false); }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!session || !newName.trim()) return;
    setBusy(true); setMessage('');
    try {
      const { error: authError } = await supabase.auth.updateUser({ data: { display_name: newName.trim() } });
      if (authError) throw authError;
      const { error: profileError } = await supabase.from('profiles').update({ display_name: newName.trim() }).eq('id', session.user.id);
      if (profileError) throw profileError;
      setMessage('Your name has been updated.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update your name.'); }
    finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault(); setMessage('');
    if (!/^\d{6}$/.test(newPassword)) { setMessage('Choose a password with exactly 6 digits.'); return; }
    if (newPassword !== confirmPassword) { setMessage('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword(''); setConfirmPassword('');
      setMessage('Your password has been changed.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not change your password.'); }
    finally { setBusy(false); }
  }

  if (loading) return <main className="shell"><p>Loading FlexTopUp…</p></main>;

  return <main className="shell">
    <header className="top"><div className="brand"><span className="bolt">⚡</span><div><h1>FlexTopUp</h1><p>Wallet & payments</p></div></div>{session && <button className="quiet" onClick={signOut}>Sign out</button>}</header>
    {message && <div className="notice" role="status">{message}</div>}
    {recoveryStep === 'new-password' ? <section className="panel auth">
      <h2>Choose a new password</h2>
      <p className="muted">Set a new six-digit numeric password for your account.</p>
      <form className="stack" onSubmit={saveRecoveredPassword}>
        <label>New 6-digit password<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
        <label>Confirm new password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Reset password'}</button>
      </form>
    </section> : recoveryStep === 'phone-code' ? <section className="panel auth">
      <h2>Verify your phone</h2>
      <p className="muted">Enter the SMS code sent to {phone} to reset your password.</p>
      <form className="stack" onSubmit={verifyRecoveryPhone}>
        <label>6-digit SMS code<input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify code'}</button>
      </form>
      <button className="link" onClick={() => { setRecoveryStep('none'); setMessage(''); }}>Back to sign in</button>
    </section> : recoveryStep === 'email-sent' ? <section className="panel auth">
      <h2>Check your email</h2>
      <p className="muted">Open the password reset link in your email. It will return you here to choose a new password.</p>
      <button className="link" onClick={() => { setRecoveryStep('none'); setMessage(''); }}>Back to sign in</button>
    </section> : !session ? <section className="panel auth">
      <h2>{phoneOtpSent ? 'Verify your phone' : mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
      <p className="muted">{phoneOtpSent ? `Enter the SMS code sent to ${phone}.` : 'Register or sign in with your email address or phone number.'}</p>
      {!phoneOtpSent && <div className="row">
        <button type="button" className={authMethod === 'email' ? 'primary' : 'secondary'} onClick={() => { setAuthMethod('email'); setMessage(''); }}>Email</button>
        <button type="button" className={authMethod === 'phone' ? 'primary' : 'secondary'} onClick={() => { setAuthMethod('phone'); setMessage(''); }}>Phone</button>
      </div>}
      {phoneOtpSent ? <form onSubmit={verifyPhoneCode} className="stack">
        <label>6-digit SMS code<input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify and create account'}</button>
      </form> : authMethod === 'email' ? <form onSubmit={submitEmailAuth} className="stack">
        {mode === 'register' && <label>Full name<input value={displayName} onChange={e => setDisplayName(e.target.value)} required autoComplete="name" /></label>}
        <label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>6-digit password<input type="password" value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in with email' : 'Create account with email'}</button>
      </form> : <form onSubmit={submitPhoneAuth} className="stack">
        {mode === 'register' && <label>Full name<input value={displayName} onChange={e => setDisplayName(e.target.value)} required autoComplete="name" /></label>}
        <label>Phone number<input value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d\s()-]/g, ''))} placeholder="08012345678" type="tel" inputMode="tel" autoComplete="tel" maxLength={14} required /></label>
        <label>6-digit password<input type="password" value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>}
      {!phoneOtpSent && <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setMessage(''); }}>{mode === 'login' ? 'New here? Create an account' : 'Already registered? Sign in'}</button>}
      {!phoneOtpSent && mode === 'login' && <button className="link" onClick={() => void beginPasswordRecovery()} disabled={busy}>Forgot password?</button>}
      {!phoneOtpSent && mode === 'login' && <button className="secondary passkey-login" onClick={() => void signInWithPasskey()} disabled={busy || !passkeyAvailable()}>{busy ? 'Please wait…' : 'Sign in with fingerprint / passkey'}</button>}
      <p className="footnote">{authMethod === 'phone' ? 'New phone accounts must verify by SMS.' : 'Email accounts may need to confirm their address before signing in.'} A 6-digit password is easy to remember but less secure than a longer password.</p>
    </section> : <>
      {page === 'home' ? <>
      <section className="balance"><div><span className="muted">Available wallet balance</span><strong>{naira(wallet?.balance_kobo ?? 0)}</strong></div><span className="walletIcon">₦</span></section>
      <section className="panel"><h2>Fund your wallet</h2><p className="muted">Secure payment powered by Paystack.</p>
        <form className="stack" onSubmit={fundWallet}><label>Amount (₦)<input type="number" min="100" max="50000" step="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 1000" required /></label>
          {!session.user.email && <label>Email for Paystack receipt<input type="email" value={checkoutEmail} onChange={e => setCheckoutEmail(e.target.value)} required /></label>}
          <button className="primary" disabled={busy}>{busy ? 'Starting secure checkout…' : 'Continue to Paystack'}</button></form>
      </section>
      <section className="panel"><div className="row"><div><h2>Recent orders</h2></div><button className="quiet" onClick={() => void refresh()}>Refresh</button></div>
        {orders.length === 0 ? <p className="empty">No wallet orders yet.</p> : <div className="orders">{orders.map(order => <article className="order" key={order.id}><div><strong>{naira(order.amount_kobo)}</strong><small>{new Date(order.created_at).toLocaleString()}</small><code>{order.reference}</code></div><span className={`status ${order.status}`}>{order.status}</span></article>)}</div>}
      </section>
      </> : page === 'data' ? <>
        <section className="panel">
          <h2>Buy data</h2>
          <p className="muted">Choose a network and plan. The price shown is the exact wallet debit.</p>
          <form className="stack" onSubmit={buyData}>
            <label>Network
              <select value={dataNetwork} onChange={e => { const network = e.target.value; setDataNetwork(network); void loadDataPlans(network); }} disabled={dataLoading}>
                <option value="MTN">MTN</option>
                <option value="GLO">GLO</option>
                <option value="9MOBILE">9Mobile</option>
                <option value="AIRTEL">Airtel</option>
              </select>
            </label>
            <div className="row">
              <button type="button" className="secondary" onClick={() => void loadDataPlans(dataNetwork)} disabled={dataLoading || busy}>
                {dataLoading ? 'Loading plans…' : 'Refresh plans'}
              </button>
            </div>
            <label>Plan
              <select value={dataPlanCode} onChange={e => setDataPlanCode(e.target.value)} disabled={dataLoading || dataPlans.length === 0}>
                <option value="">Choose a data plan</option>
                {dataPlans.map(plan => <option key={`${plan.network}-${plan.planCode}`} value={plan.planCode}>
                  {plan.name} — {naira(plan.sellingPriceKobo)}
                </option>)}
              </select>
            </label>
            <label>Phone number
              <input value={dataPhone} onChange={e => setDataPhone(e.target.value)} placeholder="08012345678" type="tel" inputMode="tel" required />
            </label>
            <button className="primary" disabled={busy || dataLoading || !dataPlanCode}>
              {busy ? 'Processing purchase…' : 'Buy data'}
            </button>
          </form>
        </section>
      </> : page === 'settings' ? <>
        <section className="panel">
          <h2>Account settings</h2>
          <p className="muted">Manage your profile and sign-in details.</p>
          <form className="stack" onSubmit={saveName}>
            <label>Full name<input value={newName || String(session.user.user_metadata?.display_name ?? '')} onChange={e => setNewName(e.target.value)} autoComplete="name" required /></label>
            <label>Email address<input value={session.user.email ?? 'Phone sign-in account'} readOnly /></label>
            {session.user.phone && <label>Phone number<input value={session.user.phone} readOnly /></label>}
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save name'}</button>
          </form>
        </section>
        <section className="panel">
          <h2>Fingerprint / passkey sign-in</h2>
          <p className="muted">Add a passkey to sign in using your device’s fingerprint, face recognition, PIN, or security key. What appears depends on your device.</p>
          <button className="primary passkey-add" onClick={() => void registerPasskey()} disabled={busy || !passkeyAvailable()}>
            {busy ? 'Please wait…' : 'Add a passkey'}
          </button>
          {!passkeyAvailable() && <p className="footnote">Passkeys need a supported browser over HTTPS.</p>}
          {passkeys.length > 0 && <div className="passkey-list">
            {passkeys.map(passkey => <div className="passkey-item" key={passkey.id}>
              <span><strong>{passkey.friendly_name || 'Passkey'}</strong><small>Added {new Date(passkey.created_at).toLocaleDateString()}</small></span>
              <button className="quiet" onClick={() => void removePasskey(passkey.id)} disabled={busy}>Remove</button>
            </div>)}
          </div>}
        </section>
        <section className="panel">
          <h2>Change password</h2>
          <p className="muted">Choose a new six-digit numeric password.</p>
          <form className="stack" onSubmit={changePassword}>
            <label>New 6-digit password<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
            <label>Confirm new password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" minLength={6} maxLength={6} pattern="[0-9]{6}" autoComplete="new-password" required /></label>
            <button className="primary" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
          </form>
        </section>
      </> : <>
        <section className="panel">
          <h2>Customer service</h2>
          <p className="muted">Need help with your account or a payment? Contact our support team.</p>
          <div className="support-links">
            <a className="support-link" href="tel:07078269788"><strong>Call us</strong><span>07078269788</span></a>
            <a className="support-link" href="https://wa.me/2347078269788" target="_blank" rel="noreferrer"><strong>WhatsApp</strong><span>Chat with support</span></a>
            <a className="support-link" href="mailto:flextopup2@gmail.com"><strong>Email</strong><span>flextopup2@gmail.com</span></a>
          </div>
          <p className="footnote">For payment questions, include your Paystack payment reference. Never share your password or verification code with anyone.</p>
        </section>
      </>}
      <nav className="app-nav" aria-label="Main navigation">
        <button className={page === 'home' ? 'active' : ''} onClick={() => { setPage('home'); setMessage(''); }}>Home</button>
        <button className={page === 'data' ? 'active' : ''} onClick={() => { setPage('data'); setMessage(''); if (dataPlans.length === 0) void loadDataPlans(dataNetwork); }}>Buy data</button>
        <button className={page === 'settings' ? 'active' : ''} onClick={() => { setPage('settings'); setMessage(''); void refreshPasskeys().catch(error => setMessage(error instanceof Error ? error.message : 'Could not load passkeys.')); }}>Settings</button>
        <button className={page === 'support' ? 'active' : ''} onClick={() => { setPage('support'); setMessage(''); }}>Customer service</button>
      </nav>
    </>}
  </main>;
}
