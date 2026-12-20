import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Info } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.jsx';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';
import { validateRegisterForm } from '../../utils/reportLogic.js';

export function RegisterPage() {
  const { register, isAuthLoading, authError } = useAppState();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [stateName, setStateName] = useState(NIGERIAN_STATES[0].name);
  const [lga, setLga] = useState(NIGERIAN_STATES[0].lgas[0]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validateRegisterForm({
      fullName,
      email,
      state: stateName,
      lga,
      password,
      confirmPassword,
      acceptTerms,
    });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});

    setSubmitting(true);
    try {
      const result = await register({
        fullName,
        email,
        state: stateName,
        lga,
        password,
        confirmPassword,
        acceptTerms,
      });
      if (result.success) {
        setRegistered(true);
      }
    } catch {
      // Registration errors are already stored in authError by the context.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8 space-y-6">
        {!registered ? (
          <>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
                Create resident account
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                Submit infrastructure reports, support community issues, and track official responses.
              </p>
            </div>

            {authError && (
              <div className="p-3 rounded bg-[#FEF3F2] dark:bg-[#4C1D1D] border border-[#FCA5A5] dark:border-[#7F1D1D] text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                {authError}
              </div>
            )}

            <div className="p-3 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] flex items-start gap-2.5 text-xs text-[#263746] dark:text-[#A6B4BF]">
              <Info className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9] shrink-0 mt-0.5" />
              <span>
                Public registration creates a Resident account. Government authority staff accounts
                require platform administrator approval.
              </span>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="reg-name"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Full name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Amina Bello"
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  disabled={submitting}
                />
                {errors.fullName && (
                  <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {errors.fullName}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-email"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Email address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.ng"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-state"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    State
                  </label>
                  <select
                    id="reg-state"
                    value={stateName}
                    onChange={(e) => {
                      const nextState = e.target.value;
                      setStateName(nextState);
                      const found = NIGERIAN_STATES.find((s) => s.name === nextState);
                      if (found) setLga(found.lgas[0]);
                    }}
                    disabled={submitting}
                    className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                  {errors.state && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {errors.state}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-lga"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    Local Government Area
                  </label>
                  <select
                    id="reg-lga"
                    value={lga}
                    onChange={(e) => setLga(e.target.value)}
                    disabled={submitting}
                    className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    {(NIGERIAN_STATES.find((s) => s.name === stateName) || NIGERIAN_STATES[0]).lgas.map(
                      (item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      )
                    )}
                  </select>
                  {errors.lga && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {errors.lga}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-password"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Password
                </label>
                <input
                  id="reg-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  disabled={submitting}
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
                  htmlFor="reg-confirm"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Confirm password
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  disabled={submitting}
                />
                {errors.confirmPassword && (
                  <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {errors.confirmPassword}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label className="inline-flex items-start gap-2.5 cursor-pointer text-xs text-[#263746] dark:text-[#A6B4BF]">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    disabled={submitting}
                    className="w-4 h-4 mt-0.5 accent-[#168C83]"
                  />
                  <span>
                    I agree to the{' '}
                    <Link to="/legal/terms" target="_blank" className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">
                      Terms of Use
                    </Link>{' '}
                    and{' '}
                    <Link to="/legal/privacy" target="_blank" className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">
                      Privacy Policy
                    </Link>.
                  </span>
                </label>
                {errors.acceptTerms && (
                  <p className="text-xs text-red-700 dark:text-red-300">{errors.acceptTerms}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || isAuthLoading}
                className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? 'Creating account...' : 'Create resident account'}
              </button>
            </form>

            <p className="text-xs text-center text-[#64748B] dark:text-[#A6B4BF]">
              Already registered?{' '}
              <Link
                to="/login"
                className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
              >
                Sign in
              </Link>
            </p>
            </>
        ) : (
          <>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
                Account created
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                Your CivicTrace resident account has been created successfully.
              </p>
            </div>

            <div className="p-4 rounded bg-[#F0FDF4] dark:bg-[#14532D] border border-[#86EFAC] dark:border-[#16A34A] text-sm text-[#166534] dark:text-[#86EFAC] flex items-center gap-3">
              <span className="w-6 h-6 rounded-full bg-[#16A34A] dark:bg-[#22C55E] flex items-center justify-center text-white text-xs font-bold">✓</span>
              <span>You can now sign in to access your dashboard.</span>
            </div>

            <button
              type="button"
              onClick={() => navigate('/login')}
              disabled={submitting || isAuthLoading}
              className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Go to sign in
            </button>
          </>
        )}
      </div>
    </div>
  );
}
