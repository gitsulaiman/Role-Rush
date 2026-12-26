import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { apiRequest } from '@/lib/api';

function fmtSignupDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function KpiCard({ label, value, helper }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-xs">
      <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">{label}</p>
      <p className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950 tabular-nums">{value}</p>
      {helper && <p className="mt-1 text-xs text-neutral-500">{helper}</p>}
    </div>
  );
}

export function AdminAnalytics({ token, onAuthError, onNotify, onForbidden }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const onAuthErrorRef = useRef(onAuthError);
  const onNotifyRef = useRef(onNotify);
  const onForbiddenRef = useRef(onForbidden);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
    onNotifyRef.current = onNotify;
    onForbiddenRef.current = onForbidden;
  }, [onAuthError, onNotify, onForbidden]);

  const fetchStatsPayload = useCallback(
    async (refresh = false) => {
      const qs = refresh ? '?refresh=true' : '';
      const data = await apiRequest(`/api/admin/stats${qs}`, {
        token,
        onAuthError: () => onAuthErrorRef.current?.(),
      });
      return data.stats;
    },
    [token]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const nextStats = await fetchStatsPayload(true);
      setStats(nextStats);
      setError('');
      onNotifyRef.current?.('success', 'Admin analytics refreshed.');
    } catch (err) {
      if (err?.status === 403 || /forbidden|admin access/i.test(err?.message || '')) {
        onNotifyRef.current?.('error', 'Admin access required.');
        onForbiddenRef.current?.();
        return;
      }
      const msg = err?.message || 'Could not load admin analytics.';
      setError(msg);
      onNotifyRef.current?.('error', msg);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const nextStats = await fetchStatsPayload();
        if (!active) return;
        setStats(nextStats);
        setError('');
      } catch (err) {
        if (!active) return;
        if (err?.status === 403 || /forbidden|admin access/i.test(err?.message || '')) {
          onNotifyRef.current?.('error', 'Admin access required.');
          onForbiddenRef.current?.();
          return;
        }
        setError(err?.message || 'Could not load admin analytics.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchStatsPayload]);

  if (loading) {
    return <p className="text-center text-neutral-400 py-16">Loading admin analytics…</p>;
  }

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xs">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-neutral-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-700 mb-2">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Platform Analytics · Aggregate Only</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-950">Admin Analytics</h2>
          <p className="text-xs text-neutral-500 mt-1">
            Privacy-safe platform adoption &amp; automation counters (zero PII, phones, or resume data).
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto rounded-full bg-neutral-950 text-white px-5 py-2.5 text-xs font-medium uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-50 transition-colors shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh Stats'}</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {stats && (
        <>
          {/* Top Row: 4 Balanced KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Total Users" value={stats.totalUsers ?? 0} helper="Registered accounts" />
            <KpiCard label="Active (7d)" value={stats.activeUsersLast7Days ?? 0} helper="Active in last 7 days" />
            <KpiCard label="Total Auto-Applied" value={stats.totalAutoApplied ?? 0} helper="Submitted via automation" />
            <KpiCard label="Resumes Uploaded" value={stats.usersWithResume ?? 0} helper="Vaults with parsed resume" />
          </div>

          {/* Second Row: Quick Breakdown Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard
              label="New Signups Today / 7 Days"
              value={`${stats.newUsersToday ?? 0} / ${stats.newUsersLast7Days ?? 0}`}
              helper="Last 24h vs last 7 days"
            />
            <KpiCard
              label="Total Jobs Matched"
              value={stats.totalJobsMatched ?? 0}
              helper="Tracked & matched records"
            />
            <KpiCard
              label="Auto-Applies Used Today"
              value={stats.dailyQuotaUsedToday ?? 0}
              helper="Platform-wide (last 24h)"
            />
          </div>

          {/* Recent Signups (Anonymized) */}
          <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-neutral-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-neutral-950">Recent Signups</h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Latest 10 registrations with masked email addresses only.
                </p>
              </div>
              {stats.generatedAt && (
                <span className="text-[11px] text-neutral-400">
                  Updated {fmtSignupDate(stats.generatedAt)}
                </span>
              )}
            </div>

            {!stats.recentSignups?.length ? (
              <p className="px-5 py-8 text-center text-sm text-neutral-400">No signups recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-neutral-50 border-b border-neutral-100 text-[11px] uppercase tracking-wider text-neutral-500">
                    <tr>
                      <th className="px-5 py-3 font-medium">Masked Email</th>
                      <th className="px-5 py-3 font-medium text-right">Date Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {stats.recentSignups.map((row, idx) => (
                      <tr key={`${row.maskedEmail}-${idx}`} className="hover:bg-neutral-50/60">
                        <td className="px-5 py-3 font-mono text-xs sm:text-sm text-neutral-950">
                          {row.maskedEmail}
                        </td>
                        <td className="px-5 py-3 text-xs text-neutral-500 text-right whitespace-nowrap">
                          {fmtSignupDate(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
