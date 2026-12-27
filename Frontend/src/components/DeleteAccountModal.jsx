import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';

export function DeleteAccountModal({
  open,
  token,
  requiresPassword = true,
  onClose,
  onAuthError,
  onAccountDeleted,
}) {
  const [confirmInput, setConfirmInput] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (!open) return null;

  const isValidConfirm = requiresPassword ? Boolean(confirmInput.trim()) : confirmInput.trim() === 'DELETE';

  const handleClose = () => {
    if (deleting) return;
    setConfirmInput('');
    setError('');
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValidConfirm) {
      setError(
        requiresPassword
          ? 'Please enter your current password to confirm.'
          : 'Please type DELETE in all caps to confirm.'
      );
      return;
    }
    setError('');
    setDeleting(true);
    try {
      const body = requiresPassword ? { password: confirmInput } : { confirmation: 'DELETE' };
      const res = await apiRequest('/api/auth/account', {
        token,
        method: 'DELETE',
        body,
        onAuthError,
      });
      setConfirmInput('');
      onClose?.();
      localStorage.removeItem('jt_token');
      onAccountDeleted?.(res.message || 'Your account and all data have been permanently deleted.');
    } catch (err) {
      setError(err.message || 'Could not delete your account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Account Deletion"
      onClick={handleClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md mx-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4"
      >
        <div>
          <h4 className="text-lg font-semibold text-neutral-950">Permanently Delete Account?</h4>
          <p className="text-xs text-neutral-500 mt-1">
            This permanently erases all of your records from MongoDB Atlas:
          </p>
        </div>

        <ul className="text-xs text-neutral-700 space-y-1.5 rounded-xl bg-neutral-50 border border-gray-200 p-3.5 list-disc list-inside">
          <li>Encrypted Applicant Vault (resume, +91 mobile, links)</li>
          <li>Automation Profile, matching rules &amp; consent records</li>
          <li>All tracked, queued &amp; auto-applied job applications</li>
          <li>Notification history &amp; your core RoleRush account</li>
        </ul>

        <label className="block text-xs uppercase tracking-wider text-neutral-600 font-medium">
          {requiresPassword ? 'Enter your current password to confirm' : 'Type DELETE to confirm'}
          <input
            type={requiresPassword ? 'password' : 'text'}
            autoComplete={requiresPassword ? 'current-password' : 'off'}
            value={confirmInput}
            onChange={(e) => {
              setConfirmInput(e.target.value);
              if (error) setError('');
            }}
            placeholder={requiresPassword ? 'Current password' : 'DELETE'}
            required
            className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-sm text-neutral-950 focus:outline-none focus:border-neutral-950"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={deleting}
            onClick={handleClose}
            className="w-full sm:w-auto rounded-full border border-neutral-300 px-5 py-2.5 text-xs font-medium text-neutral-800 hover:border-neutral-950 disabled:opacity-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={deleting || !isValidConfirm}
            className="w-full sm:w-auto rounded-full bg-red-600 text-white px-5 py-2.5 text-xs font-medium inline-flex items-center justify-center gap-2 hover:bg-red-700 disabled:opacity-50 transition-colors"
          >
            {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>{deleting ? 'Deleting Account…' : 'Permanently Delete Account'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
