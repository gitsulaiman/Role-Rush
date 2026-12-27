import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MailCheck } from 'lucide-react';
import { BeamsBackground } from '@/components/BeamsBackground';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { BrandLogo } from '@/components/BrandLogo';
import { FallingPassword } from '@/components/FallingPassword';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';
import { LegalModal } from '@/components/LegalModal';
import { APP_NAME, APP_TAGLINE } from '@/config/brand';

const API = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth`;

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'yopmail.com',
  'yopmail.fr',
  '10minutemail.com',
  '10minutemail.net',
  'throwawaymail.com',
  'trashmail.com',
  'fakeinbox.com',
  'dispostable.com',
  'getnada.com',
  'maildrop.cc',
  'sharklasers.com',
  'mohmal.com',
  'emailondeck.com',
  'burnermail.io',
]);

function validateClientEmail(raw, checkDisposable = false) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/\s/.test(trimmed)) return 'Email cannot contain spaces.';
  const normalized = trimmed.toLowerCase();
  const basicRe = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
  if (normalized.length > 254 || !basicRe.test(normalized)) {
    return 'Enter a valid email address with a domain (e.g. name@domain.com).';
  }
  const domain = normalized.split('@')[1] || '';
  if (domain.includes('..')) return 'Email domain is invalid.';
  if (checkDisposable) {
    for (const d of DISPOSABLE_DOMAINS) {
      if (domain === d || domain.endsWith(`.${d}`)) {
        return 'Disposable/temporary emails are not allowed. Use a permanent email.';
      }
    }
  }
  return '';
}

export function SignIn({ onAuthed }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [emailTouched, setEmailTouched] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [legalTab, setLegalTab] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordFailureKey, setPasswordFailureKey] = useState(0);
  const [pendingVerification, setPendingVerification] = useState(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState('');

  const emailInlineError =
    emailTouched || form.email.trim().length > 0
      ? validateClientEmail(form.email, mode === 'register')
      : '';

  const change = (e) => {
    if (error) setError('');
    if (unverifiedEmail) setUnverifiedEmail('');
    if (resendNotice) setResendNotice('');
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleResendVerification = async (targetEmail) => {
    const cleanEmail = String(targetEmail || '').trim().toLowerCase();
    if (!cleanEmail || resending) return;
    setResending(true);
    setResendNotice('');
    setError('');
    try {
      const res = await fetch(`${API}/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not resend verification email right now.');
        return;
      }
      setResendNotice(data.message || 'Verification email sent! Check your inbox.');
    } catch {
      setError('Could not reach the server. Check that the backend is running.');
    } finally {
      setResending(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setUnverifiedEmail('');
    setResendNotice('');
    setEmailTouched(true);
    const trimmedEmail = form.email.trim().toLowerCase();
    const clientErr =
      !trimmedEmail
        ? 'Email address is required.'
        : validateClientEmail(trimmedEmail, mode === 'register');
    if (clientErr) {
      setError(clientErr);
      return;
    }
    if (mode === 'register' && !consentAccepted) {
      setError('Please tick the consent checkbox to create your account.');
      return;
    }
    setBusy(true);
    try {
      const payload =
        mode === 'login'
          ? { email: trimmedEmail, password: form.password }
          : { ...form, email: trimmedEmail, name: form.name.trim(), consentAccepted: true, consentVersion: 'v1.0' };
      const res = await fetch(`${API}/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && data.code === 'EMAIL_NOT_VERIFIED') {
          setUnverifiedEmail(trimmedEmail);
          setError(data.message || data.error || 'Please verify your email address before logging in.');
          return;
        }
        setError(data.error || data.message || 'Something went wrong.');
        if (mode === 'login' || res.status === 401 || res.status === 400) {
          setPasswordFailureKey((k) => k + 1);
        }
        return;
      }

      if (data.requiresVerification || !data.token) {
        setPendingVerification({
          email: data.email || trimmedEmail,
          emailSent: Boolean(data.emailSent),
          message:
            data.message ||
            'Account created! Please check your email inbox to verify your account before signing in.',
        });
        return;
      }

      localStorage.setItem('jt_token', data.token);
      onAuthed(data.token, data.user);
    } catch {
      setError('Could not reach the server. Check that the backend is running.');
      setPasswordFailureKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleCredential = async (credential) => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`${API}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credential,
          consentAccepted: mode === 'register' ? consentAccepted : false,
          consentVersion: 'v1.0',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.needsConsent) {
          setMode('register');
        }
        setError(data.error || 'Could not sign in with Google.');
        return;
      }
      localStorage.setItem('jt_token', data.token);
      onAuthed(data.token, data.user);
    } catch {
      setError('Could not reach the server. Check that the backend is running.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BeamsBackground intensity="subtle" className="min-h-screen flex items-center justify-center">
      <LegalModal open={Boolean(legalTab)} initialTab={legalTab || 'terms'} onClose={() => setLegalTab(null)} />

      <div className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md mx-auto">
          <div className="flex justify-center pt-8 sm:pt-12 mb-4">
            <BrandLogo darkText={false} />
          </div>

          <div className="text-center mb-6">
            <p className="text-xs tracking-[0.3em] uppercase text-white/55 mb-2">{APP_TAGLINE}</p>
            <h1 className="text-4xl font-bold tracking-tight text-white">{APP_NAME}</h1>
          </div>

          <div className="rounded-2xl border border-white/15 bg-neutral-950/75 backdrop-blur-md p-6 sm:p-8 shadow-2xl">
            {pendingVerification ? (
              <div className="text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                  <MailCheck className="w-6 h-6 text-white" aria-hidden="true" />
                </div>
                <h2 className="text-xl font-semibold text-white">Check your email to verify your account</h2>
                <p className="text-sm text-white/75 leading-relaxed">
                  {pendingVerification.message}
                </p>
                <p className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-mono text-white/90 break-all">
                  {pendingVerification.email}
                </p>
                {!pendingVerification.emailSent && (
                  <p className="text-xs text-amber-300/90 leading-relaxed">
                    Email delivery (SMTP/Resend) is not active on this server yet—you can also verify your email right away with Google below.
                  </p>
                )}
                {resendNotice && (
                  <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-2 text-xs text-emerald-200">
                    {resendNotice}
                  </p>
                )}
                {error && (
                  <p role="alert" className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs text-white/90">
                    {error}
                  </p>
                )}
                <div className="flex flex-col gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={resending}
                    onClick={() => handleResendVerification(pendingVerification.email)}
                    className="w-full rounded-full bg-white text-neutral-950 py-2.5 text-sm font-medium hover:bg-white/90 transition-colors disabled:opacity-60"
                  >
                    {resending ? 'Sending…' : 'Resend verification email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingVerification(null);
                      setMode('login');
                      setError('');
                      setResendNotice('');
                    }}
                    className="w-full rounded-full border border-white/20 text-white/85 py-2.5 text-xs font-medium uppercase tracking-wider hover:border-white transition-colors"
                  >
                    Back to Sign in
                  </button>
                </div>

                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/15" />
                  <span className="text-[11px] uppercase tracking-wider text-white/45">or verify with Google</span>
                  <div className="h-px flex-1 bg-white/15" />
                </div>

                <GoogleAuthButton
                  dark
                  label="Continue with Google"
                  disabled={busy}
                  onCredential={handleGoogleCredential}
                  onError={setError}
                />
              </div>
            ) : (
              <>
                <div className="flex justify-center mb-6">
                  <SegmentedTabs
                    dark
                    centered
                    layoutId="auth-mode-pill"
                    options={[
                      { key: 'login', label: 'Sign in' },
                      { key: 'register', label: 'Create account' },
                    ]}
                    value={mode}
                    onChange={(v) => {
                      setMode(v);
                      setError('');
                      setUnverifiedEmail('');
                      setResendNotice('');
                      setPasswordFailureKey(0);
                    }}
                  />
                </div>

            <AnimatePresence mode="wait">
              <motion.form
                key={mode}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                onSubmit={submit}
                className="flex flex-col gap-4"
              >
                {mode === 'register' && (
                  <label className="flex flex-col gap-1.5 text-xs uppercase tracking-wider text-white/60">
                    Full Name
                    <input
                      name="name"
                      placeholder="Your full name"
                      value={form.name}
                      onChange={change}
                      required
                      className="auth-input w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-white text-sm placeholder-white/35 focus:outline-none focus:border-white transition-colors"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1.5 text-xs uppercase tracking-wider text-white/60">
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={form.email}
                    onChange={change}
                    onBlur={() => setEmailTouched(true)}
                    aria-invalid={Boolean(emailInlineError)}
                    required
                    className={`auth-input w-full rounded-xl border bg-white/5 px-3.5 py-2.5 text-white text-sm placeholder-white/35 focus:outline-none transition-colors ${
                      emailInlineError ? 'border-red-400 focus:border-red-400' : 'border-white/15 focus:border-white'
                    }`}
                  />
                  {emailInlineError && (
                    <span role="alert" className="text-[11px] normal-case tracking-normal text-red-300 mt-0.5">
                      {emailInlineError}
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1.5 text-xs uppercase tracking-wider text-white/60">
                  Password
                  <FallingPassword
                    value={form.password}
                    onChange={change}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    failureKey={passwordFailureKey}
                  />
                </label>

                {mode === 'register' && (
                  <label className="flex items-start gap-2.5 text-xs text-white/75 leading-relaxed cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      name="consentAccepted"
                      checked={consentAccepted}
                      onChange={(e) => {
                        setConsentAccepted(e.target.checked);
                        if (error) setError('');
                      }}
                      className="mt-0.5 w-4 h-4 accent-white flex-shrink-0"
                    />
                    <span>
                      I agree to RoleRush&apos;s{' '}
                      <button
                        type="button"
                        onClick={() => setLegalTab('terms')}
                        className="underline text-white hover:text-white/80"
                      >
                        Terms of Service
                      </button>{' '}
                      &amp;{' '}
                      <button
                        type="button"
                        onClick={() => setLegalTab('privacy')}
                        className="underline text-white hover:text-white/80"
                      >
                        Privacy Policy
                      </button>
                      , and give explicit consent to store my encrypted resume/profile data and submit job applications
                      on my behalf. I understand RoleRush is an automation tool and does not guarantee interviews or
                      job offers.
                    </span>
                  </label>
                )}

                <AnimatePresence>
                  {error && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      role="alert"
                      className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-xs text-white/90 space-y-2"
                    >
                      <p>{error}</p>
                      {unverifiedEmail && (
                        <button
                          type="button"
                          disabled={resending}
                          onClick={() => handleResendVerification(unverifiedEmail)}
                          className="rounded-full bg-white text-neutral-950 px-3.5 py-1 text-[11px] font-semibold hover:bg-white/90 disabled:opacity-60 transition-colors"
                        >
                          {resending ? 'Sending…' : 'Resend verification email'}
                        </button>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {resendNotice && (
                  <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-2 text-xs text-emerald-200">
                    {resendNotice}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || Boolean(emailInlineError)}
                  className="mt-2 w-full rounded-full bg-white text-neutral-950 py-2.5 text-sm font-medium hover:bg-white/90 transition-colors disabled:opacity-60"
                >
                  {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
                </button>
              </motion.form>
            </AnimatePresence>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/15" />
              <span className="text-[11px] uppercase tracking-wider text-white/45">
                or verify &amp; sign in with Google
              </span>
              <div className="h-px flex-1 bg-white/15" />
            </div>

            <GoogleAuthButton
              dark
              label={mode === 'register' ? 'Sign up with Google' : 'Continue with Google'}
              disabled={busy}
              onCredential={handleGoogleCredential}
              onError={setError}
            />
              </>
            )}
          </div>

          <div className="mt-5 flex items-center justify-center gap-4 text-xs text-white/50">
            <button type="button" onClick={() => setLegalTab('terms')} className="hover:text-white transition-colors">
              Terms of Service
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-white transition-colors">
              Privacy Policy
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalTab('disclaimer')} className="hover:text-white transition-colors">
              Disclaimer
            </button>
          </div>
        </div>
      </div>
    </BeamsBackground>
  );
}
