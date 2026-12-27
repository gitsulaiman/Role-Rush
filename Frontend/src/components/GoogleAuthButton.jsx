import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/api';

let gsiScriptPromise = null;

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!gsiScriptPromise) {
    gsiScriptPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-google-gsi="true"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.google));
        existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset.googleGsi = 'true';
      script.onload = () => resolve(window.google);
      script.onerror = () => reject(new Error('Failed to load Google Sign-In script.'));
      document.head.appendChild(script);
    });
  }
  return gsiScriptPromise;
}

export function GoogleAuthButton({
  label = 'Continue with Google',
  dark = false,
  disabled = false,
  onCredential,
  onError,
}) {
  const envClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
  const [config, setConfig] = useState({
    loaded: Boolean(envClientId),
    googleEnabled: Boolean(envClientId),
    googleClientId: envClientId,
  });
  const [scriptReady, setScriptReady] = useState(false);
  const btnContainerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;
  }, [onCredential, onError]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiRequest('/api/auth/providers', {
          cache: true,
          ttlMs: 300000,
        });
        if (!active) return;
        const clientId = data.googleClientId || envClientId || '';
        setConfig({
          loaded: true,
          googleEnabled: Boolean(data.googleEnabled && clientId) || Boolean(envClientId),
          googleClientId: clientId,
        });
      } catch {
        if (active) {
          setConfig({
            loaded: true,
            googleEnabled: Boolean(envClientId),
            googleClientId: envClientId,
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [envClientId]);

  useEffect(() => {
    if (!config.googleEnabled || !config.googleClientId) return undefined;
    let active = true;
    loadGoogleIdentityScript()
      .then((google) => {
        if (!active || !google?.accounts?.id || !btnContainerRef.current) return;
        google.accounts.id.initialize({
          client_id: config.googleClientId,
          callback: (resp) => {
            if (resp?.credential) {
              onCredentialRef.current?.(resp.credential);
            } else {
              onErrorRef.current?.('Google authentication did not return a credential.');
            }
          },
        });
        btnContainerRef.current.innerHTML = '';
        google.accounts.id.renderButton(btnContainerRef.current, {
          theme: dark ? 'outline' : 'outline',
          size: 'large',
          shape: 'pill',
          text: label.toLowerCase().includes('sign up') ? 'signup_with' : 'continue_with',
          width: Math.min(340, btnContainerRef.current.clientWidth || 320),
        });
        setScriptReady(true);
      })
      .catch(() => {
        if (active) setScriptReady(false);
      });
    return () => {
      active = false;
    };
  }, [config.googleEnabled, config.googleClientId, dark, label]);

  if (!config.loaded) {
    return (
      <div className="w-full h-10 rounded-full border border-neutral-200/40 animate-pulse" aria-hidden="true" />
    );
  }

  if (!config.googleEnabled || !config.googleClientId) {
    return (
      <button
        type="button"
        disabled
        title="Google OAuth coming soon (set GOOGLE_CLIENT_ID on the server)"
        className={`w-full inline-flex items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-xs font-medium cursor-not-allowed transition-colors ${
          dark
            ? 'border-white/15 bg-white/5 text-white/60'
            : 'border-gray-200 bg-neutral-100 text-neutral-500'
        }`}
      >
        <span>{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide border ${
            dark
              ? 'border-white/20 bg-white/10 text-white/75'
              : 'border-gray-300 bg-white text-neutral-600'
          }`}
        >
          Coming Soon
        </span>
      </button>
    );
  }

  return (
    <div className={`w-full flex flex-col items-center ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div ref={btnContainerRef} className="min-h-[42px] w-full flex justify-center" />
      {!scriptReady && (
        <span className={`text-[11px] mt-1 ${dark ? 'text-white/50' : 'text-neutral-400'}`}>
          Loading Google Sign-In…
        </span>
      )}
    </div>
  );
}
