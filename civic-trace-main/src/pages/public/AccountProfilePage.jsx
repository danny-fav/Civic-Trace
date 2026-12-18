import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, UserRound } from 'lucide-react';
import { ErrorBanner } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { NIGERIAN_STATES, USER_ROLES } from '../../utils/civicConstants.js';

const WORKSPACE_PATHS = {
  [USER_ROLES.RESIDENT]: '/dashboard',
  [USER_ROLES.AUTHORITY]: '/authority',
  [USER_ROLES.ADMIN]: '/admin',
};

const ROLE_LABELS = {
  [USER_ROLES.RESIDENT]: 'Resident',
  [USER_ROLES.AUTHORITY]: 'Authority',
  [USER_ROLES.ADMIN]: 'Administrator',
};

export function AccountProfilePage() {
  const { currentUser, updateProfile } = useAppState();
  const [name, setName] = useState(currentUser?.name || '');
  const [stateName, setStateName] = useState(currentUser?.state || '');
  const [lga, setLga] = useState(currentUser?.lga || '');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [isSaved, setIsSaved] = useState(false);

  const selectedState = NIGERIAN_STATES.find((state) => state.name === stateName);
  const workspacePath = WORKSPACE_PATHS[currentUser?.role] || '/';

  const handleSave = async (event) => {
    event.preventDefault();
    setSaveError(null);
    setIsSaved(false);

    if (!name.trim()) {
      setSaveError('Please enter your full name.');
      return;
    }

    setIsSaving(true);
    try {
      await updateProfile({ name: name.trim(), state: stateName, lga });
      setIsSaved(true);
    } catch (error) {
      setSaveError(
        error?.data?.detail ||
          error?.message ||
          'Unable to save profile changes. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const fieldClassName =
    'w-full rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#102A43] outline-none transition focus:border-[#168C83] dark:border-[#30414D] dark:bg-[#101820] dark:text-[#F2F6F8]';

  return (
    <div className="min-h-[65vh] bg-[#F5F7F8] px-4 py-10 dark:bg-[#101820] sm:px-6 lg:py-14">
      <div className="mx-auto max-w-3xl">
        <Link
          to={workspacePath}
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[#526579] transition-colors hover:text-[#126A64] dark:text-[#A6B4BF] dark:hover:text-[#76D2C7]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to workspace
        </Link>

        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#168C83] dark:text-[#35B8A9]">
            Account settings
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#102A43] dark:text-[#F2F6F8] sm:text-3xl">
            Edit your profile
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#64748B] dark:text-[#A6B4BF]">
            Keep your name and location up to date. Your email and account role are managed
            separately.
          </p>
        </div>

        {saveError && (
          <div className="mb-5">
            <ErrorBanner
              title="Unable to save profile changes"
              message={saveError}
              onRetry={() => setSaveError(null)}
            />
          </div>
        )}

        {isSaved && (
          <p
            role="status"
            className="mb-5 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            Your profile has been updated.
          </p>
        )}

        <form
          onSubmit={handleSave}
          className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#30414D] dark:bg-[#192630]"
        >
          <div className="flex items-center gap-3 border-b border-[#E2E8F0] px-5 py-4 dark:border-[#30414D] sm:px-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E8F1F1] text-[#126A64] dark:bg-[#24433F] dark:text-[#76D2C7]">
              <UserRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                {currentUser?.name || currentUser?.email}
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                {ROLE_LABELS[currentUser?.role] || 'CivicTrace account'}
              </p>
            </div>
          </div>

          <div className="grid gap-5 px-5 py-5 sm:grid-cols-2 sm:px-6 sm:py-6">
            <div>
              <label
                htmlFor="account-name"
                className="mb-1.5 block text-sm font-medium text-[#263746] dark:text-[#D4DEE5]"
              >
                Full name
              </label>
              <input
                id="account-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={150}
                required
                disabled={isSaving}
                className={fieldClassName}
              />
            </div>

            <div>
              <label
                htmlFor="account-email"
                className="mb-1.5 block text-sm font-medium text-[#263746] dark:text-[#D4DEE5]"
              >
                Email address
              </label>
              <input
                id="account-email"
                type="email"
                value={currentUser?.email || ''}
                readOnly
                disabled
                className={`${fieldClassName} cursor-not-allowed bg-[#F5F7F8] text-[#64748B] dark:bg-[#101820] dark:text-[#A6B4BF]`}
              />
            </div>

            <div>
              <label
                htmlFor="account-state"
                className="mb-1.5 block text-sm font-medium text-[#263746] dark:text-[#D4DEE5]"
              >
                State
              </label>
              <select
                id="account-state"
                value={stateName}
                onChange={(event) => {
                  setStateName(event.target.value);
                  setLga('');
                }}
                disabled={isSaving}
                className={fieldClassName}
              >
                <option value="">Select a state</option>
                {NIGERIAN_STATES.map((state) => (
                  <option key={state.name} value={state.name}>
                    {state.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="account-lga"
                className="mb-1.5 block text-sm font-medium text-[#263746] dark:text-[#D4DEE5]"
              >
                Local Government Area
              </label>
              <select
                id="account-lga"
                value={lga}
                onChange={(event) => setLga(event.target.value)}
                disabled={isSaving || !selectedState}
                className={fieldClassName}
              >
                <option value="">Select an LGA</option>
                {selectedState?.lgas.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-[#E2E8F0] bg-[#FAFBFC] px-5 py-4 dark:border-[#30414D] dark:bg-[#151F28] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              Email and role changes require administrator support.
            </p>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center justify-center rounded-md bg-[#126A64] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0E5954] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#35B8A9] dark:text-[#101820] dark:hover:bg-[#76D2C7]"
            >
              {isSaving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
