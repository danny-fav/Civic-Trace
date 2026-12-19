import { useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAppState } from '../context/AppStateContext.jsx';
import { validateChangePasswordForm } from '../utils/reportLogic.js';

export function ChangePasswordSection() {
  const { changePassword } = useAppState();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSuccessMessage(null);
    setSubmitError(null);

    const validation = validateChangePasswordForm({
      currentPassword,
      newPassword,
      newPasswordConfirm,
    });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});

    setSubmitting(true);
    try {
      await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      });
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setSuccessMessage('Password changed successfully. Other sessions have been signed out.');
    } catch (err) {
      const data = err?.data;
      if (data && typeof data === 'object') {
        const fieldErrors = {};
        let detail = null;
        for (const [key, value] of Object.entries(data)) {
          const message = Array.isArray(value) ? value[0] : value;
          if (typeof message !== 'string') continue;
          if (key === 'current_password') fieldErrors.currentPassword = message;
          else if (key === 'new_password') fieldErrors.newPassword = message;
          else if (key === 'new_password_confirm') {
            fieldErrors.newPasswordConfirm = message;
          } else if (key === 'detail' || key === 'non_field_errors') detail = message;
        }
        if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
        setSubmitError(
          detail ||
            (Object.keys(fieldErrors).length === 0
              ? 'Unable to change password. Please try again.'
              : null)
        );
      } else {
        setSubmitError('Unable to change password. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="change-password"
      className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5"
    >
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
          Change password
        </h2>
        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
          Confirm your current password, then choose a new password of at least 8 characters.
          Other active sessions will be signed out.
        </p>
      </div>

      {successMessage && (
        <div
          role="status"
          className="p-3 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMessage}
        </div>
      )}

      {submitError && (
        <div className="p-3 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {submitError}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="change-current-password"
            className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
          >
            Current password
          </label>
          <input
            id="change-current-password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            disabled={submitting}
            className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          />
          {errors.currentPassword && (
            <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              {errors.currentPassword}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="change-new-password"
              className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
            >
              New password
            </label>
            <input
              id="change-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              disabled={submitting}
              className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            />
            {errors.newPassword && (
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {errors.newPassword}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="change-confirm-password"
              className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
            >
              Confirm new password
            </label>
            <input
              id="change-confirm-password"
              type="password"
              value={newPasswordConfirm}
              onChange={(e) => setNewPasswordConfirm(e.target.value)}
              autoComplete="new-password"
              placeholder="Re-enter new password"
              disabled={submitting}
              className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            />
            {errors.newPasswordConfirm && (
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {errors.newPasswordConfirm}
              </p>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? 'Updating password...' : 'Change password'}
          </button>
        </div>
      </form>
    </section>
  );
}
