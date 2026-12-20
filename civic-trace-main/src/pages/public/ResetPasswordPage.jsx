import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { authApi } from '../../services/civicService.js';
import { validatePasswordResetConfirmForm } from '../../utils/reportLogic.js';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [resetError, setResetError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validatePasswordResetConfirmForm({ password, confirmPassword });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setResetError(null);
    setSubmitting(true);
    try {
      await authApi.confirmPasswordReset({
        token,
        password,
        password_confirm: confirmPassword,
      });
      setResetDone(true);
    } catch (err) {
      const data = err?.data;
      if (data && typeof data === 'object') {
        const fieldErrors = {};
        let detail = null;
        for (const [key, value] of Object.entries(data)) {
          const message = Array.isArray(value) ? value[0] : value;
          if (typeof message !== 'string') continue;
          if (key === 'detail' || key === 'non_field_errors') detail = message;
          else if (key === 'password') fieldErrors.password = message;
          else if (key === 'password_confirm') fieldErrors.confirmPassword = message;
          else fieldErrors.password = fieldErrors.password || message;
        }
        if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
        setResetError(detail || (Object.keys(fieldErrors).length === 0 ? 'Unable to reset password.' : null));
      } else {
        setResetError('Unable to reset password. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
            Reset password
          </h1>
          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
            Choose a new password for your CivicTrace account.
          </p>
        </div>

        {!token ? (
          <div className="space-y-4">
            <div className="p-3 rounded bg-[#FEF3F2] dark:bg-[#4C1D1D] border border-[#FCA5A5] dark:border-[#7F1D1D] text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              This reset link is missing a token. Request a new password reset email.
            </div>
            <Link
              to="/forgot-password"
              className="block text-center w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors"
            >
              Request a new reset link
            </Link>
          </div>
        ) : resetDone ? (
          <div className="space-y-4">
            <div
              role="status"
              className="p-4 rounded bg-[#F0FDF4] dark:bg-[#14532D] border border-[#86EFAC] dark:border-[#16A34A] text-sm text-[#166534] dark:text-[#86EFAC] flex items-start gap-3"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold">Password reset</p>
                <p>Your password has been changed. You can now sign in with your new password.</p>
              </div>
            </div>
            <Link
              to="/login"
              className="block text-center w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors"
            >
              Go to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {resetError && (
              <div className="p-3 rounded bg-[#FEF3F2] dark:bg-[#4C1D1D] border border-[#FCA5A5] dark:border-[#7F1D1D] text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {resetError}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="reset-password"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                New password
              </label>
              <input
                id="reset-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                disabled={submitting}
                className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
              {errors.password && (
                <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {errors.password}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reset-confirm"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Confirm new password
              </label>
              <input
                id="reset-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                disabled={submitting}
                className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
              {errors.confirmPassword && (
                <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {errors.confirmPassword}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Resetting...' : 'Reset password'}
            </button>
          </form>
        )}

        <p className="text-xs text-center text-[#64748B] dark:text-[#A6B4BF]">
          <Link
            to="/login"
            className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
          >
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
