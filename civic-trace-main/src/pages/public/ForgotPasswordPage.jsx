import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { authApi } from '../../services/civicService.js';
import { validatePasswordResetRequestForm } from '../../utils/reportLogic.js';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [requestError, setRequestError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validatePasswordResetRequestForm({ email });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setRequestError(null);
    setSubmitting(true);
    try {
      await authApi.requestPasswordReset(email.trim());
      setSubmitted(true);
    } catch (err) {
      setRequestError(
        err?.status === 429
          ? 'Too many reset requests. Please wait a while and try again.'
          : err?.data?.detail || 'Unable to send reset instructions. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
            Forgot password
          </h1>
          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
            Enter your account email and we will send a single-use reset link if an account
            exists.
          </p>
        </div>

        {submitted ? (
          <div
            role="status"
            className="p-4 rounded bg-[#F0FDF4] dark:bg-[#14532D] border border-[#86EFAC] dark:border-[#16A34A] text-sm text-[#166534] dark:text-[#86EFAC] flex items-start gap-3"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Check your email</p>
              <p>
                If an account with that email exists, a password reset link has been sent. The
                link expires and can only be used once.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {requestError && (
              <div className="p-3 rounded bg-[#FEF3F2] dark:bg-[#4C1D1D] border border-[#FCA5A5] dark:border-[#7F1D1D] text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {requestError}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="forgot-email"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Email address
              </label>
              <input
                id="forgot-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.ng"
                disabled={submitting}
                className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
              {errors.email && (
                <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {errors.email}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Sending...' : 'Send reset link'}
            </button>
          </form>
        )}

        <p className="text-xs text-center text-[#64748B] dark:text-[#A6B4BF]">
          Remembered your password?{' '}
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
