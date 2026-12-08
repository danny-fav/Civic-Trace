import { useCallback, useEffect, useState } from 'react';
import { Plus, Tag, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { categoriesApi } from '../../services/civicService.js';
import { mapCategoryFromApi } from '../../utils/reportApiMapping.js';
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';

export function AdminCategoriesPage() {
  const { accessToken } = useAppState();

  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [slaHours, setSlaHours] = useState('48');
  const [leadAgency, setLeadAgency] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchCategories = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      setError(null);
      setCategories([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await categoriesApi.list(accessToken);
      const mapped = Array.isArray(data) ? data.map(mapCategoryFromApi) : [];
      setCategories(mapped);
    } catch (err) {
      setError(err.message || 'Unable to load categories.');
      setCategories([]);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const handleAdd = async (e) => {
    e.preventDefault();
    setFormError('');

    const cleanLabel = label.trim();
    const cleanDescription = description.trim();
    const cleanLeadAgency = leadAgency.trim();
    const sla = Number(slaHours);

    if (cleanLabel.length < 3) {
      setFormError('Enter a category name of at least 3 characters.');
      return;
    }
    if (cleanDescription.length < 10) {
      setFormError('Enter a brief scope description (at least 10 characters).');
      return;
    }
    if (!Number.isInteger(sla) || sla < 6 || sla > 720) {
      setFormError('SLA must be an integer between 6 and 720 hours.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: cleanLabel,
        slug: cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: cleanDescription,
        sla_hours: sla,
        is_active: true,
        lead_agency: cleanLeadAgency,
      };
      const created = await categoriesApi.create(payload, accessToken);
      const mapped = mapCategoryFromApi(created);
      setCategories((prev) => [...prev, mapped]);
      setLabel('');
      setDescription('');
      setSlaHours('48');
      setLeadAgency('');
    } catch (err) {
      if (err.status === 400 && err.data) {
        const messages = Object.values(err.data).flat();
        setFormError(messages.join(' ') || 'Validation failed. Please check your entries.');
      } else if (err.status === 403) {
        setFormError('Platform administrator role required.');
      } else if (err.status === 401) {
        setFormError('Your session has expired. Please sign in again.');
      } else {
        setFormError(err.message || 'Unable to create category.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DashboardLayout
      roleScope="admin"
      title="Category management"
      subtitle="Configure supported infrastructure categories, SLA response windows, and active status."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-3">
          {loading ? (
            <div className="h-48 flex items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
            </div>
          ) : error ? (
            <ErrorBanner
              title="Unable to load categories"
              message={error}
              onRetry={fetchCategories}
            />
          ) : categories.length === 0 ? (
            <EmptyState
              title="No active categories"
              description="No categories have been created yet. Use the form to add the first category."
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {categories.map((cat) => (
                <div
                  key={cat.slug}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        {cat.name}
                      </h2>
                      <span
                        className="px-2 py-0.5 rounded text-[11px] font-semibold border bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800"
                      >
                        Active
                      </span>
                    </div>
                    <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">{cat.description}</p>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                      SLA target: {cat.slaHours}h · Lead: {cat.leadAgency || '—'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Add category
          </h2>
          <form onSubmit={handleAdd} className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="cat-name"
                className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Category label
              </label>
              <input
                id="cat-name"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Pedestrian bridges"
                disabled={submitting}
                className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="cat-desc"
                className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                Scope description
              </label>
              <textarea
                id="cat-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe issues covered under this category..."
                disabled={submitting}
                className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="cat-sla"
                  className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  SLA (hours)
                </label>
                <input
                  id="cat-sla"
                  type="number"
                  min="6"
                  max="720"
                  value={slaHours}
                  onChange={(e) => setSlaHours(e.target.value)}
                  disabled={submitting}
                  className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="cat-agency"
                  className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Lead agency
                </label>
                <input
                  id="cat-agency"
                  type="text"
                  value={leadAgency}
                  onChange={(e) => setLeadAgency(e.target.value)}
                  placeholder="LSPWC"
                  disabled={submitting}
                  className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Creating…</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add category</span>
                </>
              )}
            </button>
          </form>
        </aside>
      </div>
    </DashboardLayout>
  );
}