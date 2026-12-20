import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authApi } from '../../services/civicService.js';
import { resolvePostLoginPath, validateLoginForm } from '../../utils/reportLogic.js';

export function LoginPage() {
  const { login, isAuthLoading, authError } = useAppState();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealMessage, setAppealMessage] = useState('');
  const [appealSending, setAppealSending] = useState(false);
  const [appealResult, setAppealResult] = useState(null);

  const handleAppealSubmit = async (event) => {
    event.preventDefault();
    if (appealMessage.trim().length < 20) {
      setAppealResult({
        error: 'Please explain the appeal in at least 20 characters.',
      });
      return;
    }
    setAppealSending(true);
    setAppealResult(null);
    try {
      const result = await authApi.appealSuspension({
        email,
        message: appealMessage.trim(),
      });
      setAppealResult({ success: result.detail });
      setAppealMessage('');
    } catch (err) {
      setAppealResult({
        error: err?.data?.detail || 'Unable to submit the appeal. Please try again.',
      });
    } finally {
      setAppealSending(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validateLoginForm({ email, password });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});

    setSubmitting(true);
    try {
      const result = await login({ email, password });
      if (result.success) {
        // Redirect according to the backend-confirmed role, never
        // inferred from email or frontend selection.
        const role = result.user.role;
        const dashboardPath =
          role === 'admin' ? '/admin' : role === 'authority' ? '/authority' : '/dashboard';

        // Honor a safe internal return location (e.g. a public report the user
        // was viewing when they chose to sign in). Never trust arbitrary state:
        // resolvePostLoginPath rejects external/protocol-relative destinations.
        // A role-denied redirect falls back to the dashboard to avoid bouncing
        // the user back to a page their role cannot access.
        const returnPath = location.state?.denied
          ? null
          : resolvePostLoginPath(location.state?.from);

        navigate(returnPath || dashboardPath);
      }
    } catch {
      // Login errors are already stored in authError by the context.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">Sign in</h1>
          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
            Access your CivicTrace resident, authority, or administration workspace.
          </p>
        </div>

        {authError && (
          <div className="p-3 rounded bg-[#FEF3F2] dark:bg-[#4C1D1D] border border-[#FCA5A5] dark:border-[#7F1D1D] text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {authError}
          </div>
        )}

        {authError === 'Your account has been suspended.' && (
          <div className="rounded-lg border border-[#CBD5E1] dark:border-[#30414D] bg-[#F8FAFB] dark:bg-[#101820] p-4">
            <button
              type="button"
              onClick={() => setAppealOpen((open) => !open)}
              className="text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
            >
              {appealOpen ? 'Hide appeal form' : 'Seek an appeal'}
            </button>
            {appealOpen && (
              <form onSubmit={handleAppealSubmit} className="mt-3 space-y-3">
                <label htmlFor="appeal-message" className="block text-xs font-medium text-[#263746] dark:text-[#D4DEE5]">
                  Explain why the suspension should be reviewed
                </label>
                <textarea
                  id="appeal-message"
                  value={appealMessage}
                  onChange={(event) => setAppealMessage(event.target.value)}
                  rows={4}
                  maxLength={2000}
                  placeholder="Include relevant details, but do not share passwords or sensitive account credentials."
                  className="w-full rounded border border-[#CBD5E1] px-3 py-2 text-sm dark:border-[#30414D] dark:bg-[#192630] dark:text-[#F2F6F8]"
                />
                {appealResult?.error && (
                  <p className="text-xs text-red-700 dark:text-red-300">{appealResult.error}</p>
                )}
                {appealResult?.success && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">{appealResult.success}</p>
                )}
                <button
                  type="submit"
                  disabled={appealSending}
                  className="rounded bg-[#168C83] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-[#35B8A9] dark:text-[#101820]"
                >
                  {appealSending ? 'Submitting…' : 'Submit appeal'}
                </button>
              </form>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
            >
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="amina.bello@resident.ng"
              className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              disabled={submitting}
            />
            {errors.email && (
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {errors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 pr-10 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                disabled={submitting}
                className="absolute right-2.5 top-2.5 p-1 text-[#64748B] dark:text-[#A6B4BF]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {errors.password}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[#263746] dark:text-[#A6B4BF]">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                disabled={submitting}
                className="w-4 h-4 accent-[#168C83]"
              />
              <span>Remember session</span>
            </label>
            <Link
              to="/forgot-password"
              className="text-[#168C83] dark:text-[#35B8A9] font-medium hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={submitting || isAuthLoading}
            className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="text-xs text-center text-[#64748B] dark:text-[#A6B4BF]">
          New to CivicTrace?{' '}
          <Link
            to="/register"
            className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
          >
            Create a resident account
          </Link>
        </p>
      </div>
    </div>
  );
}
