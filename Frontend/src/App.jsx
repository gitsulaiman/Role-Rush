import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { SignIn } from '@/components/SignIn';
import { Toast } from '@/components/Toast';
import { invalidateApiCache } from '@/lib/api';

const Tracker = lazy(() =>
  import('@/components/Tracker').then((mod) => ({ default: mod.Tracker }))
);

const AUTH_API = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth`;

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('jt_token'));
  const [user, setUser] = useState(null);
  const [globalToast, setGlobalToast] = useState(null);
  const toastTimerRef = useRef(null);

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
    setToken(newToken);
    setUser(newUser);
  };

  return (
    <>
      <Toast toast={globalToast} onDismiss={() => setGlobalToast(null)} />
      {!token ? (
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
            onLogout={logout}
            onAuthError={logout}
            onAccountDeleted={handleAccountDeleted}
          />
        </Suspense>
      )}
    </>
  );
}
