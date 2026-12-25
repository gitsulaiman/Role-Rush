import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink } from 'lucide-react';
import { API_BASE, apiRequest, isSafeHttpUrl } from '@/lib/api';

const TYPE_STYLES = {
  matched: 'bg-neutral-100 text-neutral-800 border-neutral-200',
  auto_applied: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  auto_apply_success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  manual_action_required: 'bg-amber-50 text-amber-800 border-amber-200',
};

const TYPE_LABELS = {
  matched: 'Match',
  auto_applied: 'Auto-Applied',
  auto_apply_success: 'Auto-Applied',
  manual_action_required: 'Finish Yourself',
};

function fmtTime(d) {
  return new Date(d).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationCenter({ token, onAuthError, refreshSignal = 0, onLiveNotification }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const seenIdsRef = useRef(new Set());
  const initializedRef = useRef(false);

  const onAuthErrorRef = useRef(onAuthError);
  const onLiveNotificationRef = useRef(onLiveNotification);
  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
    onLiveNotificationRef.current = onLiveNotification;
  }, [onAuthError, onLiveNotification]);

  useEffect(() => {
    let active = true;
    const fetchLatest = async () => {
      try {
        const data = await apiRequest('/api/notifications', {
          token,
          onAuthError: () => onAuthErrorRef.current?.(),
        });
        if (!active) return;
        const list = data.notifications || [];
        if (initializedRef.current) {
          for (const item of list) {
            if (!seenIdsRef.current.has(item._id)) {
              seenIdsRef.current.add(item._id);
              if (!item.isRead && (item.type === 'auto_apply_success' || item.type === 'auto_applied' || item.type === 'manual_action_required')) {
                onLiveNotificationRef.current?.(item);
              }
            }
          }
        } else {
          list.forEach((item) => seenIdsRef.current.add(item._id));
          initializedRef.current = true;
        }
        setNotifications(list);
        setUnreadCount(data.unreadCount || 0);
      } catch {
        // Silent background poll failure
      }
    };
    fetchLatest();
    const timer = setInterval(fetchLatest, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, refreshSignal]);

  // Real-time SSE listener using fetch stream with Authorization header
  useEffect(() => {
    if (!token || typeof ReadableStream === 'undefined') return undefined;
    const controller = new AbortController();
    let active = true;

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/notifications/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            if (!frame.includes('event: notification')) continue;
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            try {
              const notif = JSON.parse(dataLine.slice(6));
              if (!notif?._id || seenIdsRef.current.has(notif._id)) continue;
              seenIdsRef.current.add(notif._id);
              setNotifications((prev) => [notif, ...prev].slice(0, 50));
              if (!notif.isRead) setUnreadCount((c) => c + 1);
              if (
                notif.type === 'auto_apply_success' ||
                notif.type === 'auto_applied' ||
                notif.type === 'manual_action_required'
              ) {
                onLiveNotificationRef.current?.(notif);
              }
            } catch {
              // ignore malformed SSE JSON
            }
          }
        }
      } catch {
        // Fallback polling continues cleanly if SSE closes
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [token]);

  useEffect(() => {
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const markRead = async (id) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, {
        token,
        method: 'PATCH',
        body: { isRead: true },
        onAuthError,
      });
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/notifications/read-all', {
        token,
        method: 'PATCH',
        onAuthError,
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sm:relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative flex items-center justify-center w-9 h-9 rounded-full border border-gray-200 bg-white text-neutral-950 hover:border-neutral-950 transition-colors"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-neutral-950 text-white text-[10px] font-semibold flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id="notification-dropdown"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.16 }}
            className="absolute left-4 right-4 sm:left-auto sm:right-0 top-full mt-2 w-[calc(100%-2rem)] sm:w-96 rounded-2xl border border-neutral-200 bg-white text-neutral-950 shadow-xl overflow-hidden z-50"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200">
              <div className="text-sm font-semibold">
                Notifications {unreadCount > 0 && <span className="text-neutral-400 font-normal">({unreadCount} unread)</span>}
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={markAllRead}
                  className="text-xs font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-50"
                >
                  Mark all read
                </button>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-neutral-100">
              {notifications.length === 0 ? (
                <p className="py-10 text-center text-sm text-neutral-400">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`p-3.5 transition-colors ${n.isRead ? 'bg-white' : 'bg-neutral-50'}`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-[10px] uppercase tracking-wider font-medium px-2 py-0.5 rounded-full border ${
                          TYPE_STYLES[n.type] || TYPE_STYLES.matched
                        }`}
                      >
                        {TYPE_LABELS[n.type] || n.type}
                      </span>
                      <span className="text-[11px] text-neutral-400">{fmtTime(n.createdAt)}</span>
                    </div>
                    <p className="text-sm font-medium text-neutral-950">{n.title}</p>
                    <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">{n.message}</p>
                    <div className="flex items-center justify-between mt-2">
                      {isSafeHttpUrl(n.actionUrl) ? (
                        <a
                          href={n.actionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-neutral-950 underline underline-offset-2 hover:opacity-75"
                        >
                          Open job link
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span />
                      )}
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markRead(n._id)}
                          className="text-xs text-neutral-500 hover:text-neutral-950"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
