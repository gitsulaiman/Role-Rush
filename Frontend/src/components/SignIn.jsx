import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BeamsBackground } from '@/components/BeamsBackground';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { BrandLogo } from '@/components/BrandLogo';
import { FallingPassword } from '@/components/FallingPassword';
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

  const emailInlineError =
    emailTouched || form.email.trim().length > 0
      ? validateClientEmail(form.email, mode === 'register')
      : '';

  const change = (e) => {
    if (error) setError('');
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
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
        setError(data.error || 'Something went wrong.');
        if (mode === 'login' || res.status === 401 || res.status === 400) {
          setPasswordFailureKey((k) => k + 1);
        }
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
                    <motion.p
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      role="alert"
                      className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs text-white/90"
                    >
                      {error}
                    </motion.p>
                  )}
                </AnimatePresence>

                <button
                  type="submit"
                  disabled={busy || Boolean(emailInlineError)}
                  className="mt-2 w-full rounded-full bg-white text-neutral-950 py-2.5 text-sm font-medium hover:bg-white/90 transition-colors disabled:opacity-60"
                >
                  {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
                </button>
              </motion.form>
            </AnimatePresence>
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
