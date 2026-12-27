import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { SignIn } from '@/components/SignIn';
import { Toast } from '@/components/Toast';
import { VerifyEmail } from '@/components/VerifyEmail';
import { invalidateApiCache } from '@/lib/api';

const Tracker = lazy(() =>
  import('@/components/Tracker').then((mod) => ({ default: mod.Tracker }))
);

const AUTH_API = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth`;

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('jt_token'));
  const [user, setUser] = useState(null);
  const [isVerifyRoute, setIsVerifyRoute] = useState(
    () => typeof window !== 'undefined' && window.location.pathname === '/verify-email'
  );
  const [globalToast, setGlobalToast] = useState(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    const onPopState = () => {
      setIsVerifyRoute(window.location.pathname === '/verify-email');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const showGlobalToast = useCallback((type, message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setGlobalToast({ id, type, message });
    toastTimerRef.current = setTimeout(() => {
      setGlobalToast((current) => (current?.id === id ? null : current));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const logout = useCallback(() => {
    invalidateApiCache();
    localStorage.removeItem('jt_token');
    setToken(null);
    setUser(null);
  }, []);

  const handleAccountDeleted = useCallback(
    (message) => {
      logout();
      showGlobalToast('success', message || 'Your account and all data have been permanently deleted.');
    },
    [logout, showGlobalToast]
  );

  useEffect(() => {
    if (!token || user) return;
    let active = true;
    fetch(`${AUTH_API}/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch(() => {
        if (active) logout();
      });
    return () => {
      active = false;
    };
  }, [token, user, logout]);

  const handleAuthed = (newToken, newUser) => {
    if (typeof window !== 'undefined' && window.location.pathname === '/login') {
      window.history.replaceState(null, '', '/');
    }
    setIsVerifyRoute(false);
    setToken(newToken);
    setUser(newUser);
  };

  const handleVerifiedGoToLogin = useCallback(
    (msg) => {
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/login');
      }
      setIsVerifyRoute(false);
      if (msg) showGlobalToast('success', msg);
    },
    [showGlobalToast]
  );

  return (
    <>
      <Toast toast={globalToast} onDismiss={() => setGlobalToast(null)} />
      {isVerifyRoute ? (
        <VerifyEmail onGoToLogin={handleVerifiedGoToLogin} />
      ) : !token ? (
        <SignIn onAuthed={handleAuthed} />
      ) : (
        <Suspense
          fallback={
            <div className="min-h-screen bg-white flex items-center justify-center text-sm text-neutral-500">
              Loading RoleRush…
            </div>
          }
        >
          <Tracker
            token={token}
            user={user}
            onUserUpdated={setUser}
            onLogout={logout}
            onAuthError={logout}
            onAccountDeleted={handleAccountDeleted}
          />
        </Suspense>
      )}
    </>
  );
}
