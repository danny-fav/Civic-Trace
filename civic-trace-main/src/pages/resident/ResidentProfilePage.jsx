import { useState, useCallback } from 'react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { ChangePasswordSection } from '../../components/ChangePasswordSection.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';
import { ErrorBanner } from '../../components/StateFeedback.jsx';

export function ResidentProfilePage() {
  const { currentUser, updateProfile } = useAppState();
  const activeUser = currentUser?.role === 'resident' ? currentUser : null;

  const [name, setName] = useState(activeUser?.name || '');
  const [stateName, setStateName] = useState(activeUser?.state || '');
  const [lga, setLga] = useState(activeUser?.lga || '');

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [savedUser, setSavedUser] = useState(null);

  const selectedStateObj =
    NIGERIAN_STATES.find((s) => s.name === stateName) || NIGERIAN_STATES[0];

  const handleSave = useCallback(async (e) => {
    e.preventDefault();
    setSaveError(null);
    if (!name.trim()) {
      setSaveError('Please enter your full name.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateProfile({
        name: name.trim(),
        state: stateName,
        lga: lga,
      });
      if (updated) {
        setSavedUser(updated);
      }
    } catch (err) {
      setSaveError(
        err?.data?.detail ||
        err?.message ||
        'Unable to save profile changes. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  }, [name, stateName, lga, updateProfile]);

  return (
    <DashboardLayout
      roleScope="resident"
      title="Profile & preferences"
      subtitle="Manage your resident details and ward location."
    >
      <div className="max-w-2xl space-y-6">
        {saveError && (
          <ErrorBanner
            title="Unable to save profile changes"
            message={saveError}
            onRetry={() => setSaveError(null)}
          />
        )}

        {savedUser && (
          <div
            role="status"
            className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3.5 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-200"
          >
            <span>Profile saved.</span>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="resident-name"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Full name
              </label>
              <input
                id="resident-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={isSaving}
                className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="resident-email"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Email address
              </label>
              <input
                id="resident-email"
                type="email"
                value={activeUser?.email || ''}
                disabled
                readOnly
                className="w-full px-3.5 py-2.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8]/60 dark:bg-[#101820]/60 text-sm text-[#64748B] dark:text-[#A6B4BF] cursor-not-allowed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="resident-state"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                State
              </label>
              <select
                id="resident-state"
                value={stateName}
                onChange={(e) => {
                  const nextState = e.target.value;
                  setStateName(nextState);
                  const found = NIGERIAN_STATES.find((s) => s.name === nextState);
                  if (found) setLga(found.lgas[0]);
                }}
                disabled={isSaving}
                className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              >
                {NIGERIAN_STATES.map((st) => (
                  <option key={st.name} value={st.name}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="resident-lga"
                className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Local Government Area
              </label>
              <select
                id="resident-lga"
                value={lga}
                onChange={(e) => setLga(e.target.value)}
                disabled={isSaving}
                className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              >
                {selectedStateObj.lgas.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className={`px-5 py-2.5 rounded text-sm font-semibold text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                isSaving
                  ? 'bg-[#94A3B8]'
                  : 'bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820]'
              }`}
            >
              {isSaving ? 'Saving...' : 'Save profile changes'}
            </button>
          </div>
        </form>

        <ChangePasswordSection />
      </div>
    </DashboardLayout>
  );
}
