import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { APP_NAME } from '@/config/brand';

const TABS = [
  { key: 'terms', label: 'Terms of Service' },
  { key: 'privacy', label: 'Privacy Policy' },
  { key: 'disclaimer', label: 'Disclaimer' },
];

export function LegalModal({ open, initialTab = 'terms', onClose }) {
  const [selectedTab, setSelectedTab] = useState(null);
  const tab = selectedTab || initialTab;

  const handleClose = () => {
    setSelectedTab(null);
    onClose?.();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSelectedTab(null);
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={handleClose}
          role="dialog"
          aria-modal="true"
          aria-label="Legal & Privacy Information"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white text-neutral-950 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="text-base font-semibold tracking-tight">{APP_NAME} Legal &amp; Privacy</h2>
                <p className="text-xs text-neutral-500">Policy version v1.0 · DPDP Act Ready</p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close legal dialog"
                className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-neutral-600 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 px-5 pt-3 pb-2 border-b border-gray-100 overflow-x-auto">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSelectedTab(t.key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    tab === t.key
                      ? 'bg-neutral-950 text-white'
                      : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="px-5 py-4 max-h-[60vh] overflow-y-auto text-sm text-neutral-700 space-y-3 leading-relaxed">
              {tab === 'terms' && (
                <>
                  <h3 className="font-semibold text-neutral-950">Terms of Service</h3>
                  <p>
                    {APP_NAME} is a user-directed job tracking and application assistant. By creating an account or
                    enabling automation, you authorize {APP_NAME} to process the resume and profile details you supply
                    to match open listings and submit applications on open ATS boards you approve.
                  </p>
                  <p>
                    You remain responsible for verifying that all details in your resume, contact fields, and custom
                    screening answers are truthful and comply with each third-party job portal&apos;s terms of use.
                  </p>
                </>
              )}

              {tab === 'privacy' && (
                <>
                  <h3 className="font-semibold text-neutral-950">Privacy Policy (Purpose Limitation &amp; Encryption)</h3>
                  <p>
                    <strong>Purpose Limitation:</strong> Your resume text, contact details, and preferences are used
                    strictly for job matching and user-authorized applications. Your data is never sold, rented, or
                    shared with third-party marketers or data brokers.
                  </p>
                  <p>
                    <strong>Encryption &amp; Right to Erasure:</strong> Sensitive fields (such as your `+91` phone
                    number and optional portal session cookies) are encrypted at rest with `AES-256-GCM`. You may
                    revoke auto-apply consent or permanently delete your account and all stored MongoDB records at any
                    time from your profile settings.
                  </p>
                </>
              )}

              {tab === 'disclaimer' && (
                <>
                  <h3 className="font-semibold text-neutral-950">Automation Disclaimer</h3>
                  <p>
                    <strong>No Employment Guarantee:</strong> {APP_NAME} is an automation and productivity tool. It does
                    not guarantee recruiter responses, interview invitations, or job offers.
                  </p>
                  <p>
                    <strong>Third-Party Portals:</strong> Login-gated job boards (such as Naukri, LinkedIn, Indeed,
                    Internshala, and Wellfound) use a safe 1-click portal handoff so you submit directly from your own
                    authenticated browser without risking automated login bans.
                  </p>
                </>
              )}
            </div>

            <div className="px-5 py-3 border-t border-gray-100 bg-neutral-50 flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-full bg-neutral-950 text-white px-5 py-2 text-xs font-medium hover:bg-neutral-800 transition-colors"
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
