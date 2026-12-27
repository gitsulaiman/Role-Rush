import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Trash2 } from 'lucide-react';
import { BeamsBackground } from '@/components/BeamsBackground';
import { BrandLogo } from '@/components/BrandLogo';
import { DeleteAccountModal } from '@/components/DeleteAccountModal';
import { LegalModal } from '@/components/LegalModal';
import { MorphPanel } from '@/components/MorphPanel';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { SortMenu } from '@/components/SortMenu';
import { NotificationCenter } from '@/components/NotificationCenter';
import { Toast } from '@/components/Toast';
import { APP_NAME, APP_TAGLINE } from '@/config/brand';
import { useCountUp } from '@/hooks/useCountUp';
import { apiRequest, invalidateApiCache, isSafeHttpUrl } from '@/lib/api';

const AutomationSettings = lazy(() =>
  import('@/components/AutomationSettings').then((mod) => ({ default: mod.AutomationSettings }))
);
const AdminAnalytics = lazy(() =>
  import('@/components/AdminAnalytics').then((mod) => ({ default: mod.AdminAnalytics }))
);

const STATUSES = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'];
const EMPTY = { company: '', role: '', status: 'Applied', appliedOn: '', jobUrl: '', location: '', notes: '' };

const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Stat({ value, label, className = '' }) {
  const animatedValue = useCountUp(value, 1200);
  return (
    <div className={`bg-white text-neutral-950 rounded-xl py-3 px-3 text-center shadow-xs ${className}`}>
      <div className="text-2xl font-bold tabular-nums text-neutral-950">{animatedValue}</div>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mt-0.5">{label}</div>
    </div>
  );
}

function AutomationBadge({ app }) {
  if (app.automationStatus === 'ready_for_handoff' || app.applyType === 'portal_handoff' && app.automationStatus === 'queued') {
    return (
      <span className="inline-flex items-center rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-800">
        1-Click Portal Handoff
      </span>
    );
  }
  if (app.automationStatus === 'queued') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
        Ready to Auto-Apply
      </span>
    );
  }
  if (app.automationStatus === 'needs_manual_action') {
    return (
      <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700">
        Action Needed
      </span>
    );
  }
  if (app.applicationSource === 'auto' && app.automationStatus === 'applied') {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
        Auto-Applied
      </span>
    );
  }
  if (app.automationStatus === 'dismissed') {
    return (
      <span className="inline-flex items-center rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-500">
        Dismissed
      </span>
    );
  }
  return null;
}

const PLATFORM_FILTERS = [
  { key: 'All', label: 'All' },
  { key: 'Naukri', label: 'Naukri' },
  { key: 'LinkedIn', label: 'LinkedIn' },
  { key: 'Internshala', label: 'Internshala' },
  { key: 'Wellfound', label: 'Wellfound' },
  { key: 'DirectAutoApply', label: 'Direct Auto-Apply' },
];

export function Tracker({ token, user, onUserUpdated, onLogout, onAuthError, onAccountDeleted }) {
  const [view, setView] = useState(() =>
    typeof window !== 'undefined' && window.location.pathname === '/admin' ? 'admin' : 'board'
  ); // 'board' | 'automation' | 'admin'
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [matchingBusy, setMatchingBusy] = useState(false);
  const [notifSignal, setNotifSignal] = useState(0);
  const [toast, setToast] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [legalTab, setLegalTab] = useState(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const toastTimerRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const isAdmin = Boolean(user?.isAdmin);
  const effectiveView = view === 'admin' && user && !isAdmin ? 'board' : view;

  const navigateView = useCallback((nextView) => {
    setView(nextView);
    if (typeof window !== 'undefined') {
      const targetPath = nextView === 'admin' ? '/admin' : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setView(window.location.pathname === '/admin' ? 'admin' : 'board');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (view === 'admin' && user && !isAdmin && typeof window !== 'undefined' && window.location.pathname === '/admin') {
      window.history.replaceState(null, '', '/');
    }
  }, [view, user, isAdmin]);

  const showToast = useCallback((type, message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setToast({ id, type, message });
    toastTimerRef.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const onAuthErrorRef = useRef(onAuthError);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  }, [onAuthError]);

  const load = useCallback(async () => {
    try {
      invalidateApiCache('/api/applications');
      const data = await apiRequest('/api/applications', {
        token,
        cache: true,
        onAuthError: () => onAuthErrorRef.current?.(),
      });
      setApps(Array.isArray(data) ? data : []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiRequest('/api/applications', {
          token,
          cache: true,
          onAuthError: () => onAuthErrorRef.current?.(),
        });
        if (!active) return;
        setApps(Array.isArray(data) ? data : []);
        setError('');
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    const prefetchTimer = setTimeout(() => {
      import('@/components/AutomationSettings').catch(() => {});
    }, 600);
    return () => {
      active = false;
      clearTimeout(prefetchTimer);
    };
  }, [token]);

  const refreshAll = () => {
    load();
    setNotifSignal((s) => s + 1);
  };

  const handleLiveNotification = useCallback(
    (notif) => {
      if (!notif) return;
      if (notif.type === 'auto_apply_success') {
        const label = notif.title
          ? notif.title.startsWith('✓')
            ? notif.title
            : `✓ ${notif.title}`
          : '✓ Auto-applied to job';
        showToast('success', label);
      } else if (notif.type === 'manual_action_required') {
        showToast('error', notif.title || notif.message || 'Action required on an application');
      } else if (notif.title) {
        showToast('success', notif.title);
      }
      load();
    },
    [load, showToast]
  );

  const countStatus = (s) => apps.filter((a) => a.status === s).length;
  const reviewQueueCount = apps.filter(
    (a) => a.automationStatus === 'queued' || a.automationStatus === 'ready_for_handoff'
  ).length;
  const manualActionCount = apps.filter((a) => a.automationStatus === 'needs_manual_action').length;

  const deferredSearch = useDeferredValue(search);

  const visible = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return apps
      .filter((a) => {
        if (filter === 'All') return a.automationStatus !== 'dismissed';
        if (filter === 'ReviewQueue') {
          return a.automationStatus === 'queued' || a.automationStatus === 'ready_for_handoff';
        }
        if (filter === 'NeedsAction') return a.automationStatus === 'needs_manual_action';
        return a.status === filter;
      })
      .filter((a) => {
        if (platformFilter === 'All') return true;
        if (platformFilter === 'DirectAutoApply') return a.applyType === 'auto_ats';
        return (a.sourcePlatform || '').toLowerCase() === platformFilter.toLowerCase();
      })
      .filter(
        (a) =>
          !q ||
          a.company.toLowerCase().includes(q) ||
          a.role.toLowerCase().includes(q) ||
          (a.sourcePlatform || '').toLowerCase().includes(q) ||
          (a.location || '').toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (sort === 'company') return a.company.localeCompare(b.company);
        const diff = new Date(a.appliedOn) - new Date(b.appliedOn);
        return sort === 'oldest' ? diff : -diff;
      });
  }, [apps, filter, platformFilter, deferredSearch, sort]);

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const body = { ...form };
    if (!body.appliedOn) delete body.appliedOn;
    if (!body.jobUrl) delete body.jobUrl;
    try {
      await apiRequest(editingId ? `/api/applications/${editingId}` : '/api/applications', {
        token,
        method: editingId ? 'PUT' : 'POST',
        body,
        onAuthError,
      });
      closeForm();
      load();
      showToast('success', editingId ? 'Application updated!' : 'Application added to your tracker!');
    } catch (err) {
      setError(err.message);
      showToast('error', err.message || 'Could not save changes. Please check your inputs.');
    }
  };

  const edit = (a) => {
    setEditingId(a._id);
    setForm({
      company: a.company,
      role: a.role,
      status: a.status,
      appliedOn: a.appliedOn ? a.appliedOn.slice(0, 10) : '',
      jobUrl: a.jobUrl || '',
      location: a.location || '',
      notes: a.notes || '',
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const changeStatus = async (a, status) => {
    try {
      await apiRequest(`/api/applications/${a._id}`, {
        token,
        method: 'PUT',
        body: { status },
        onAuthError,
      });
      load();
      showToast('success', `${a.company} marked as ${status}.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const remove = async (a) => {
    if (!window.confirm(`Delete your ${a.company} application?`)) return;
    try {
      await apiRequest(`/api/applications/${a._id}`, {
        token,
        method: 'DELETE',
        onAuthError,
      });
      load();
      showToast('success', `Deleted ${a.company} application.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const approveQueued = async (a) => {
    setBusyId(a._id);
    try {
      const res = await apiRequest(`/api/applications/${a._id}/approve`, {
        token,
        method: 'POST',
        onAuthError,
      });
      if (res.status === 'applied') {
        showToast('success', `Auto-applied to ${a.company} (${a.role})!`);
      } else {
        showToast('error', `${a.company}: ${res.reason}`);
      }
      refreshAll();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const dismissQueued = async (a) => {
    setBusyId(a._id);
    try {
      await apiRequest(`/api/applications/${a._id}/dismiss`, {
        token,
        method: 'POST',
        onAuthError,
      });
      load();
      showToast('success', `Dismissed ${a.company} from review queue.`);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const markManualDone = async (a) => {
    setBusyId(a._id);
    try {
      await apiRequest(`/api/applications/${a._id}/mark-manual-done`, {
        token,
        method: 'POST',
        onAuthError,
      });
      showToast('success', `Marked ${a.company} as Applied!`);
      refreshAll();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const portalHandoff = async (a) => {
    const pitch =
      a.coverNote ||
      `Hi ${a.company} Hiring Team, I'm interested in the ${a.role} opening and have attached my profile for review.`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pitch);
      }
      showToast('success', `Pitch copied! Opening ${a.sourcePlatform || 'portal'} listing...`);
    } catch {
      showToast('success', `Opening ${a.sourcePlatform || 'portal'} listing...`);
    }
    if (isSafeHttpUrl(a.jobUrl)) {
      window.open(a.jobUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const runMatcherFromBoard = async () => {
    setMatchingBusy(true);
    try {
      const res = await apiRequest('/api/automation/run-match', {
        token,
        method: 'POST',
        onAuthError,
      });
      const m = res.matchResult;
      const a = res.applyResult;
      let msg = `Found ${m.matchedCount} new match(es) out of ${m.fetchedCount} jobs.`;
      if (a) msg += ` Applied: ${a.applied}, Finish yourself: ${a.manualActionRequired}.`;
      showToast('success', msg);
      refreshAll();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setMatchingBusy(false);
    }
  };

  const tabOptions = [
    { key: 'All', label: 'All', count: apps.filter((a) => a.automationStatus !== 'dismissed').length },
    { key: 'ReviewQueue', label: 'Review Queue', count: reviewQueueCount },
    { key: 'NeedsAction', label: 'Finish Yourself', count: manualActionCount },
    ...STATUSES.map((s) => ({ key: s, label: s, count: countStatus(s) })),
  ];

  return (
    <div className="min-h-screen bg-neutral-50/50 text-neutral-950 overflow-x-hidden">
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <LegalModal open={Boolean(legalTab)} initialTab={legalTab || 'terms'} onClose={() => setLegalTab(null)} />
      <DeleteAccountModal
        open={deleteAccountOpen}
        token={token}
        requiresPassword={user?.hasPassword !== false}
        onClose={() => setDeleteAccountOpen(false)}
        onAuthError={onAuthError}
        onAccountDeleted={onAccountDeleted || onLogout}
      />

      {/* Top Navbar */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <nav className="relative flex items-center justify-between max-w-5xl mx-auto px-4 h-16 gap-4">
          {/* Left: RoleRush Logo + Wordmark */}
          <button
            type="button"
            onClick={() => {
              navigateView('board');
              setMenuOpen(false);
            }}
            className="text-left focus:outline-none"
          >
            <BrandLogo />
          </button>

          {/* Desktop Center: Pill View Switcher */}
          <div className="hidden md:flex items-center justify-center">
            <SegmentedTabs
              centered
              layoutId="view-pill"
              value={effectiveView}
              onChange={navigateView}
              options={[
                { key: 'board', label: 'Tracker Board' },
                { key: 'automation', label: 'Automation & Profile' },
                ...(isAdmin ? [{ key: 'admin', label: 'Admin Analytics' }] : []),
              ]}
            />
          </div>

          {/* Right: Bell + Desktop Sign Out / Mobile Hamburger */}
          <div className="flex items-center gap-3" ref={menuRef}>
            <NotificationCenter
              token={token}
              onAuthError={onAuthError}
              refreshSignal={notifSignal}
              onLiveNotification={handleLiveNotification}
            />

            <button
              onClick={onLogout}
              className="hidden md:inline-flex items-center rounded-full border border-gray-200 bg-white px-4 py-1.5 text-xs font-medium uppercase tracking-wider text-neutral-800 hover:border-neutral-950 transition-colors whitespace-nowrap"
            >
              {user?.name && <span className="hidden lg:inline">{user.name} &middot; </span>}
              Sign out
            </button>

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-menu"
              onClick={() => setMenuOpen((v) => !v)}
              className="md:hidden flex items-center justify-center w-9 h-9 rounded-full border border-gray-200 bg-white text-neutral-950 hover:border-neutral-950 transition-colors"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {menuOpen ? (
                  <>
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </>
                ) : (
                  <>
                    <line x1="4" y1="7" x2="20" y2="7" />
                    <line x1="4" y1="12" x2="20" y2="12" />
                    <line x1="4" y1="17" x2="20" y2="17" />
                  </>
                )}
              </svg>
            </button>

            {/* Mobile Dropdown Drawer */}
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  id="mobile-nav-menu"
                  role="menu"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.16 }}
                  className="md:hidden absolute right-4 top-full mt-2 w-60 rounded-2xl border border-gray-200 bg-white text-neutral-950 shadow-xl overflow-hidden z-50"
                >
                  {user?.name && (
                    <div className="px-4 py-2.5 border-b border-neutral-100 text-xs text-neutral-500 truncate">
                      Signed in as <span className="font-medium text-neutral-950">{user.name}</span>
                    </div>
                  )}
                  <div className="p-1.5 space-y-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        navigateView('board');
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        effectiveView === 'board'
                          ? 'bg-neutral-950 text-white'
                          : 'text-neutral-800 hover:bg-neutral-100'
                      }`}
                    >
                      Tracker Board
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        navigateView('automation');
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        effectiveView === 'automation'
                          ? 'bg-neutral-950 text-white'
                          : 'text-neutral-800 hover:bg-neutral-100'
                      }`}
                    >
                      Automation & Profile
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          navigateView('admin');
                          setMenuOpen(false);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                          effectiveView === 'admin'
                            ? 'bg-neutral-950 text-white'
                            : 'text-neutral-800 hover:bg-neutral-100'
                        }`}
                      >
                        Admin Analytics
                      </button>
                    )}
                    <div className="my-1 border-t border-neutral-100" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium text-neutral-700 hover:bg-neutral-100 transition-colors"
                    >
                      Sign Out
                    </button>
                    <div className="my-1 border-t border-neutral-100" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setDeleteAccountOpen(true);
                      }}
                      className="w-full text-left text-sm font-medium text-red-600 hover:bg-red-50 rounded-xl px-3 py-2.5 flex items-center gap-2 transition-colors"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Delete Account</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6 pb-12">
        {effectiveView !== 'admin' && (
          /* Hero Stats Section wrapped in subtle monochromatic BeamsBackground */
          <BeamsBackground
            intensity="subtle"
            className="bg-black/95 text-white overflow-hidden relative rounded-2xl py-8 px-6 text-center max-w-5xl mx-auto mb-6"
          >
            <p className="text-xs tracking-[0.28em] uppercase text-white/65 mb-2">{APP_TAGLINE}</p>
            <h1 className="text-4xl font-bold tracking-tight text-white">{APP_NAME}</h1>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-6 max-w-3xl mx-auto">
              <Stat value={apps.filter((a) => a.automationStatus !== 'dismissed').length} label="Total" />
              <Stat value={reviewQueueCount} label="Ready" />
              <Stat value={countStatus('Interview')} label="Interview" />
              <Stat value={countStatus('Offer')} label="Offer" />
              <Stat value={manualActionCount} label="Action Required" className="col-span-2 md:col-span-1" />
            </div>
          </BeamsBackground>
        )}

        {effectiveView === 'admin' ? (
          !user ? (
            <p className="text-center text-neutral-400 py-16">Verifying admin session…</p>
          ) : (
            <Suspense fallback={<p className="text-center text-neutral-400 py-16">Loading admin analytics…</p>}>
              <AdminAnalytics
                token={token}
                onAuthError={onAuthError}
                onNotify={showToast}
                onForbidden={() => navigateView('board')}
              />
            </Suspense>
          )
        ) : effectiveView === 'automation' ? (
          <Suspense fallback={<p className="text-center text-neutral-400 py-16">Loading settings…</p>}>
            <AutomationSettings
              token={token}
              user={user}
              onUserUpdated={onUserUpdated}
              onAuthError={onAuthError}
              onDataUpdated={refreshAll}
              onNotify={showToast}
              onAccountDeleted={onAccountDeleted || onLogout}
              onOpenDeleteAccount={() => setDeleteAccountOpen(true)}
            />
          </Suspense>
        ) : (
          <>
            <div className="mb-8 flex flex-col sm:flex-row gap-3 items-stretch sm:items-start">
              <div className="flex-1">
                <MorphPanel open={showForm} onOpenChange={setShowForm} triggerLabel="+ Add an application">
                  <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <h2 className="col-span-full text-lg font-medium">{editingId ? 'Edit entry' : 'New entry'}</h2>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Company
                      <input
                        name="company"
                        value={form.company}
                        onChange={change}
                        required
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Role
                      <input
                        name="role"
                        value={form.role}
                        onChange={change}
                        required
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Status
                      <select
                        name="status"
                        value={form.status}
                        onChange={change}
                        className="bg-neutral-950 border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white"
                      >
                        {STATUSES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Applied on
                      <input
                        name="appliedOn"
                        type="date"
                        value={form.appliedOn}
                        onChange={change}
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Job URL (optional)
                      <input
                        name="jobUrl"
                        type="url"
                        value={form.jobUrl}
                        onChange={change}
                        placeholder="https://..."
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white placeholder-white/30"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      City / Location (optional)
                      <input
                        name="location"
                        value={form.location}
                        onChange={change}
                        placeholder="Bengaluru, Remote - India..."
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white placeholder-white/30"
                      />
                    </label>
                    <label className="col-span-full flex flex-col gap-1 text-xs uppercase tracking-wider text-white/50">
                      Notes
                      <input
                        name="notes"
                        value={form.notes}
                        onChange={change}
                        placeholder="Recruiter, next step, link"
                        className="bg-transparent border-b border-white/25 py-1.5 text-white text-sm focus:outline-none focus:border-white placeholder-white/30"
                      />
                    </label>
                    <div className="col-span-full flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-5 pt-1">
                      <button
                        type="submit"
                        className="w-full sm:w-auto rounded-full bg-white text-neutral-950 px-5 py-2 text-sm font-medium hover:bg-white/90 transition-colors"
                      >
                        {editingId ? 'Save changes' : 'Add to log'}
                      </button>
                      <button
                        type="button"
                        onClick={closeForm}
                        className="w-full sm:w-auto text-sm text-white/60 hover:text-white transition-colors py-1"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </MorphPanel>
              </div>
              {!showForm && (
                <button
                  type="button"
                  disabled={matchingBusy}
                  onClick={runMatcherFromBoard}
                  className="w-full sm:w-auto rounded-full border border-neutral-200 bg-white px-5 py-3.5 text-sm font-medium text-neutral-950 shadow-sm hover:border-neutral-950 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {matchingBusy ? 'Searching jobs…' : 'Run Job Matcher'}
                </button>
              )}
            </div>

            {error && (
              <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                {error}
              </p>
            )}

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
              <SegmentedTabs options={tabOptions} value={filter} onChange={setFilter} layoutId="status-pill" />
              <div className="flex items-center gap-3 w-full md:w-auto">
                <input
                  placeholder="Search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="flex-1 min-w-0 md:w-40 md:flex-none rounded-full border border-neutral-200 bg-neutral-50 px-4 py-1.5 text-sm focus:outline-none focus:border-neutral-950"
                />
                <SortMenu value={sort} onChange={setSort} />
              </div>
            </div>

            {/* Platform Filter Pills */}
            <div className="flex flex-wrap items-center gap-2 mb-6">
              {PLATFORM_FILTERS.map((pf) => {
                const active = platformFilter === pf.key;
                return (
                  <button
                    key={pf.key}
                    type="button"
                    onClick={() => setPlatformFilter(pf.key)}
                    className={`rounded-full px-3.5 py-1 text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-700 border-gray-200 hover:border-neutral-950'
                    }`}
                  >
                    {pf.label}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <p className="text-center text-neutral-400 py-16">Loading…</p>
            ) : visible.length === 0 ? (
              <p className="text-center text-neutral-400 py-16">
                {apps.length === 0
                  ? 'No live matches yet — save your target roles and click Run Matcher Now.'
                  : 'No entries match this filter.'}
              </p>
            ) : (
              <ul className="space-y-4">
                {visible.map((a) => (
                  <li
                    key={a._id}
                    className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 hover:border-neutral-300 transition-colors"
                  >
                    {/* Full-Width Card Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-neutral-950 text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                          {a.company[0].toUpperCase()}
                        </div>
                        <span className="font-semibold text-neutral-950 truncate">{a.company}</span>
                      </div>
                      {a.sourcePlatform && a.sourcePlatform !== 'Manual' && (
                        <span className="flex-shrink-0 inline-flex items-center rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-800">
                          {a.sourcePlatform}
                        </span>
                      )}
                    </div>

                    {/* Full-Width Card Body (Zero Left Indentation) */}
                    <div className="w-full mt-3">
                      {(typeof a.matchScore === 'number' ||
                        (a.automationStatus && a.automationStatus !== 'none')) && (
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          {typeof a.matchScore === 'number' && (
                            <span className="inline-flex items-center rounded-full bg-neutral-950 text-white px-2.5 py-0.5 text-[11px] font-semibold tracking-wide">
                              {a.matchScore}% MATCH
                            </span>
                          )}
                          <AutomationBadge app={a} />
                        </div>
                      )}

                      <h3 className="text-sm sm:text-base font-medium text-neutral-950 line-clamp-2 leading-snug break-words">
                        {a.role}
                      </h3>

                      <p className="text-xs text-neutral-500 mt-1 break-words">
                        {a.location ? `${a.location} · ` : ''}
                        {fmt(a.appliedOn)}
                      </p>

                      {a.notes && (
                        <p className="text-xs text-neutral-500 mt-1.5 line-clamp-2 leading-relaxed break-words">
                          {a.notes}
                        </p>
                      )}

                      {a.automationStatus === 'ready_for_handoff' && a.coverNote && (
                        <p className="text-xs text-neutral-700 bg-neutral-50 border border-gray-200 rounded-xl px-3 py-2.5 mt-2.5 whitespace-pre-line break-words">
                          {a.coverNote}
                        </p>
                      )}

                      {a.automationStatus === 'needs_manual_action' && a.failureReason && (
                        <p className="text-xs text-red-600 mt-1.5 break-words">{a.failureReason}</p>
                      )}

                      {/* Symmetrical Action Row */}
                      {(a.automationStatus === 'ready_for_handoff' ||
                        a.automationStatus === 'queued' ||
                        a.automationStatus === 'needs_manual_action' ||
                        isSafeHttpUrl(a.jobUrl)) && (
                        <div className="mt-3 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
                          {a.automationStatus === 'ready_for_handoff' && (
                            <>
                              <button
                                type="button"
                                onClick={() => portalHandoff(a)}
                                className="col-span-2 sm:col-span-1 h-9 px-4 rounded-full bg-neutral-950 text-white text-xs font-medium inline-flex items-center justify-center hover:bg-neutral-800 transition-colors"
                              >
                                1-Click Apply &amp; Copy Pitch
                              </button>
                              {isSafeHttpUrl(a.jobUrl) && (
                                <a
                                  href={a.jobUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-9 px-3.5 rounded-full border border-neutral-300 text-xs font-medium text-neutral-700 inline-flex items-center justify-center gap-1.5 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                                >
                                  <span>Job Link</span>
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              )}
                              <button
                                type="button"
                                disabled={busyId === a._id}
                                onClick={() => markManualDone(a)}
                                className="h-9 px-3.5 rounded-full border border-neutral-300 text-xs font-medium text-neutral-800 inline-flex items-center justify-center hover:border-neutral-950 disabled:opacity-50 transition-colors"
                              >
                                Mark Applied
                              </button>
                              <button
                                type="button"
                                disabled={busyId === a._id}
                                onClick={() => dismissQueued(a)}
                                className="h-9 px-3.5 rounded-full border border-neutral-200 text-xs font-medium text-neutral-500 inline-flex items-center justify-center hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                              >
                                Dismiss
                              </button>
                            </>
                          )}

                          {a.automationStatus === 'queued' && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === a._id}
                                onClick={() => approveQueued(a)}
                                className="h-9 px-4 rounded-full bg-neutral-950 text-white text-xs font-medium inline-flex items-center justify-center hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                              >
                                {busyId === a._id ? 'Applying…' : 'Approve & Apply'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === a._id}
                                onClick={() => dismissQueued(a)}
                                className="h-9 px-4 rounded-full border border-neutral-300 text-xs font-medium text-neutral-700 inline-flex items-center justify-center hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                              >
                                Dismiss
                              </button>
                              {isSafeHttpUrl(a.jobUrl) && (
                                <a
                                  href={a.jobUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="col-span-2 sm:col-span-1 h-9 px-3.5 rounded-full border border-neutral-200 text-xs font-medium text-neutral-700 inline-flex items-center justify-center gap-1.5 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                                >
                                  <span>Job Link</span>
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </>
                          )}

                          {a.automationStatus === 'needs_manual_action' && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === a._id}
                                onClick={() => markManualDone(a)}
                                className="h-9 px-4 rounded-full bg-neutral-950 text-white text-xs font-medium inline-flex items-center justify-center hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                              >
                                Mark Applied
                              </button>
                              {isSafeHttpUrl(a.jobUrl) && (
                                <a
                                  href={a.jobUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-9 px-3.5 rounded-full border border-neutral-300 text-xs font-medium text-neutral-700 inline-flex items-center justify-center gap-1.5 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                                >
                                  <span>Job Link</span>
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </>
                          )}

                          {a.automationStatus !== 'ready_for_handoff' &&
                            a.automationStatus !== 'queued' &&
                            a.automationStatus !== 'needs_manual_action' &&
                            isSafeHttpUrl(a.jobUrl) && (
                              <a
                                href={a.jobUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-9 px-3.5 rounded-full border border-neutral-200 text-xs font-medium text-neutral-700 inline-flex items-center justify-center gap-1.5 w-fit hover:border-neutral-950 hover:text-neutral-950 transition-colors"
                              >
                                <span>Job Link</span>
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                              </a>
                            )}
                        </div>
                      )}
                    </div>

                    {/* Symmetrical Card Footer */}
                    <div className="flex items-center justify-between pt-3 mt-3 border-t border-gray-100">
                      <select
                        value={a.status}
                        onChange={(e) => changeStatus(a, e.target.value)}
                        aria-label={`Application status for ${a.company}`}
                        className="text-xs font-medium uppercase tracking-wide border border-neutral-300 rounded-full px-3 py-1 bg-white focus:outline-none focus:border-neutral-950"
                      >
                        {STATUSES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <div className="flex items-center gap-4 text-xs uppercase tracking-wide font-medium">
                        <button onClick={() => edit(a)} className="text-neutral-500 hover:text-neutral-950">
                          Edit
                        </button>
                        <button onClick={() => remove(a)} className="text-neutral-500 hover:text-red-600">
                          Delete
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>

      <footer className="max-w-5xl mx-auto px-4 pb-8 pt-2 border-t border-gray-200/70 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500">
        <span>{APP_NAME} · {APP_TAGLINE}</span>
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => setLegalTab('terms')} className="hover:text-neutral-950 transition-colors">
            Terms of Service
          </button>
          <button type="button" onClick={() => setLegalTab('privacy')} className="hover:text-neutral-950 transition-colors">
            Privacy Policy
          </button>
          <button type="button" onClick={() => setLegalTab('disclaimer')} className="hover:text-neutral-950 transition-colors">
            Disclaimer
          </button>
        </div>
      </footer>
    </div>
  );
}
