import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { BeamsBackground } from '@/components/BeamsBackground';
import { BrandLogo } from '@/components/BrandLogo';
import { APP_NAME, APP_TAGLINE } from '@/config/brand';

const API = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth`;

export function VerifyEmail({ onGoToLogin }) {
  const [status, setStatus] = useState(() => {
    const token =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') : '';
    return token ? 'verifying' : 'error';
  });
  const [message, setMessage] = useState(() => {
    const token =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') : '';
    return token
      ? 'Verifying your email address…'
      : 'Verification link is missing or malformed.';
  });

  const onGoToLoginRef = useRef(onGoToLogin);
  useEffect(() => {
    onGoToLoginRef.current = onGoToLogin;
  }, [onGoToLogin]);

  useEffect(() => {
    const rawToken =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('token')?.trim() || ''
        : '';
    if (!rawToken) return undefined;

    let active = true;
    let redirectTimer = null;

    (async () => {
      try {
        const res = await fetch(`${API}/verify-email?token=${encodeURIComponent(rawToken)}`);
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setStatus('error');
          setMessage(data.error || 'Verification link is invalid or has expired.');
          return;
        }
        setStatus('success');
        setMessage(data.message || 'Email verified successfully! Redirecting to sign in…');
        redirectTimer = setTimeout(() => {
          onGoToLoginRef.current?.('Email verified! Sign in to continue.');
        }, 1800);
      } catch {
        if (!active) return;
        setStatus('error');
        setMessage('Could not reach the server to verify your email.');
      }
    })();

    return () => {
      active = false;
      if (redirectTimer) clearTimeout(redirectTimer);
    };
  }, []);

  return (
    <BeamsBackground intensity="subtle" className="min-h-screen flex items-center justify-center">
      <div className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md mx-auto">
          <div className="flex justify-center mb-4">
            <BrandLogo darkText={false} />
          </div>

          <div className="text-center mb-6">
            <p className="text-xs tracking-[0.3em] uppercase text-white/55 mb-2">{APP_TAGLINE}</p>
            <h1 className="text-3xl font-bold tracking-tight text-white">{APP_NAME}</h1>
          </div>

          <div className="rounded-2xl border border-white/15 bg-neutral-950/80 backdrop-blur-md p-6 sm:p-8 shadow-2xl text-center space-y-4">
            <div className="flex justify-center">
              {status === 'verifying' && <Loader2 className="w-10 h-10 text-white animate-spin" aria-hidden="true" />}
              {status === 'success' && <CheckCircle2 className="w-10 h-10 text-emerald-400" aria-hidden="true" />}
              {status === 'error' && <XCircle className="w-10 h-10 text-red-400" aria-hidden="true" />}
            </div>

            <h2 className="text-xl font-semibold text-white">
              {status === 'verifying'
                ? 'Verifying Email'
                : status === 'success'
                ? 'Email Verified'
                : 'Verification Failed'}
            </h2>

            <p className="text-sm text-white/75 leading-relaxed">{message}</p>

            <button
              type="button"
              onClick={() =>
                onGoToLogin?.(status === 'success' ? 'Email verified! Sign in to continue.' : '')
              }
              className="w-full rounded-full bg-white text-neutral-950 py-2.5 text-sm font-medium hover:bg-white/90 transition-colors"
            >
              {status === 'success' ? 'Go to Sign in' : 'Back to Sign in'}
            </button>
          </div>
        </div>
      </div>
    </BeamsBackground>
  );
}
