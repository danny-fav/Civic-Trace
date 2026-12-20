import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Tag,
  Loader2,
  AlertCircle,
  Pencil,
  Power,
  PowerOff,
  Check,
  X,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { categoriesApi } from '../../services/civicService.js';
import { mapCategoryFromApi } from '../../utils/reportApiMapping.js';
import {
  buildCategoryCreatePayload,
  categoryErrorMessage,
  validateCategoryInput,
} from '../../utils/categories.js';
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';

function extractErrorMessage(err, fallback) {
  if (err.status === 400 && err.data) {
    const messages = Object.values(err.data).flat();
    if (messages.length > 0) return messages.join(' ');
  }
  if (err.status === 403) return 'Platform administrator role required.';
  if (err.status === 404) return 'This category could not be found.';
  if (err.status === 401) return 'Your session has expired. Please sign in again.';
  return err.message || fallback;
}

export function AdminCategoriesPage() {
  const { accessToken } = useAppState();

  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [slaHours, setSlaHours] = useState('48');
  const [leadAgency, setLeadAgency] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline edit state.
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    slaHours: '48',
    leadAgency: '',
  });
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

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
      const data = await categoriesApi.list(accessToken, {
        includeInactive: true,
      });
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
    setFormSuccess('');

    const validationError = validateCategoryInput({
      name: label,
      description,
      slaHours,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildCategoryCreatePayload({
        name: label,
        description,
        slaHours,
        leadAgency,
      });
      const created = await categoriesApi.create(payload, accessToken);
      const mapped = mapCategoryFromApi(created);
      setCategories((prev) =>
        [...prev.filter((item) => item.id !== mapped.id), mapped].sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
      setLabel('');
      setDescription('');
      setSlaHours('48');
      setLeadAgency('');
      setFormSuccess(`Added "${mapped.name}". Residents can now select it when submitting reports.`);
    } catch (err) {
      setFormError(categoryErrorMessage(err, 'Unable to create category.'));
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (cat) => {
    setEditingId(cat.id);
    setEditForm({
      name: cat.name || '',
      description: cat.description || '',
      slaHours: String(cat.slaHours ?? ''),
      leadAgency: cat.leadAgency || '',
    });
    setEditError('');
    setActionError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError('');
  };

  const handleSaveEdit = async (e, cat) => {
    e.preventDefault();
    setEditError('');

    const cleanName = editForm.name.trim();
    const cleanDescription = editForm.description.trim();
    const cleanLeadAgency = editForm.leadAgency.trim();
    const sla = Number(editForm.slaHours);

    if (cleanName.length < 3) {
      setEditError('Enter a category name of at least 3 characters.');
      return;
    }
    if (cleanDescription.length < 10) {
      setEditError('Enter a brief scope description (at least 10 characters).');
      return;
    }
    if (!Number.isInteger(sla) || sla < 6 || sla > 720) {
      setEditError('SLA must be an integer between 6 and 720 hours.');
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await categoriesApi.update(
        cat.id,
        {
          name: cleanName,
          description: cleanDescription,
          sla_hours: sla,
          lead_agency: cleanLeadAgency,
        },
        accessToken
      );
      const mapped = { ...mapCategoryFromApi(updated) };
      setCategories((prev) =>
        prev
          .map((item) => (item.id === cat.id ? { ...item, ...mapped } : item))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setEditingId(null);
    } catch (err) {
      setEditError(extractErrorMessage(err, 'Unable to update category.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (cat) => {
    setActionError(null);
    setTogglingId(cat.id);
    try {
      const updated = await categoriesApi.update(
        cat.id,
        { is_active: !cat.isActive },
        accessToken
      );
      const mapped = mapCategoryFromApi(updated);
      setCategories((prev) =>
        prev.map((item) =>
          item.id === cat.id ? { ...item, ...mapped } : item
        )
      );
    } catch (err) {
      setActionError(
        extractErrorMessage(err, 'Unable to update category status.')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const activeCount = categories.filter((c) => c.isActive).length;

  return (
    <DashboardLayout
      roleScope="admin"
      title="Category management"
      subtitle="Configure supported infrastructure categories, SLA response windows, and active status."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-3">
          {!loading && !error && categories.length > 0 && (
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              {activeCount} active · {categories.length - activeCount} inactive
            </p>
          )}

          {actionError && (
            <div
              role="alert"
              className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg px-4 py-3"
            >
              {actionError}
            </div>
          )}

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
              title="No categories yet"
              description="No categories have been created yet. Use the form to add the first category."
            />
          ) : (
            <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {categories.map((cat) => {
                const isEditing = editingId === cat.id;
                const isToggling = togglingId === cat.id;
                return (
                  <div key={cat.id ?? cat.slug} className="p-5 space-y-3">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSaveEdit(e, cat)}
                        className="space-y-3"
                      >
                        <div className="space-y-1">
                          <label
                            htmlFor={`edit-cat-name-${cat.id}`}
                            className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                          >
                            Category label
                          </label>
                          <input
                            id={`edit-cat-name-${cat.id}`}
                            type="text"
                            value={editForm.name}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                name: e.target.value,
                              }))
                            }
                            disabled={savingEdit}
                            className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`edit-cat-desc-${cat.id}`}
                            className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                          >
                            Scope description
                          </label>
                          <textarea
                            id={`edit-cat-desc-${cat.id}`}
                            rows={2}
                            value={editForm.description}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                description: e.target.value,
                              }))
                            }
                            disabled={savingEdit}
                            className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label
                              htmlFor={`edit-cat-sla-${cat.id}`}
                              className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                            >
                              SLA (hours)
                            </label>
                            <input
                              id={`edit-cat-sla-${cat.id}`}
                              type="number"
                              min="6"
                              max="720"
                              value={editForm.slaHours}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  slaHours: e.target.value,
                                }))
                              }
                              disabled={savingEdit}
                              className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                            />
                          </div>
                          <div className="space-y-1">
                            <label
                              htmlFor={`edit-cat-agency-${cat.id}`}
                              className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                            >
                              Lead agency
                            </label>
                            <input
                              id={`edit-cat-agency-${cat.id}`}
                              type="text"
                              value={editForm.leadAgency}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  leadAgency: e.target.value,
                                }))
                              }
                              disabled={savingEdit}
                              className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                            />
                          </div>
                        </div>

                        {editError && (
                          <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                            <AlertCircle
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            {editError}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
                          >
                            {savingEdit ? (
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>{savingEdit ? 'Saving…' : 'Save changes'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={cancelEdit}
                            disabled={savingEdit}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#263746] dark:text-[#A6B4BF] disabled:opacity-60"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Tag
                              className={`w-4 h-4 ${
                                cat.isActive
                                  ? 'text-[#168C83] dark:text-[#35B8A9]'
                                  : 'text-[#94A3B8] dark:text-[#64748B]'
                              }`}
                              aria-hidden="true"
                            />
                            <h2
                              className={`text-sm font-semibold ${
                                cat.isActive
                                  ? 'text-[#102A43] dark:text-[#F2F6F8]'
                                  : 'text-[#64748B] dark:text-[#A6B4BF]'
                              }`}
                            >
                              {cat.name}
                            </h2>
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                cat.isActive
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                                  : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {cat.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                          <p className="text-xs text-[#263746] dark:text-[#A6B4BF] break-words">
                            {cat.description}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                            SLA target: {cat.slaHours}h · Lead:{' '}
                            {cat.leadAgency || '—'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(cat)}
                            disabled={savingEdit || togglingId !== null}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83] dark:hover:border-[#35B8A9] disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(cat)}
                            disabled={isToggling || savingEdit}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed ${
                              cat.isActive
                                ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300'
                                : 'border-[#168C83]/40 dark:border-[#35B8A9]/40 text-[#168C83] dark:text-[#35B8A9] hover:bg-[#168C83]/5 dark:hover:bg-[#35B8A9]/10'
                            }`}
                          >
                            {isToggling ? (
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : cat.isActive ? (
                              <PowerOff
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            ) : (
                              <Power
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {isToggling
                                ? 'Updating…'
                                : cat.isActive
                                  ? 'Deactivate'
                                  : 'Activate'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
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
                onChange={(e) => {
                  setLabel(e.target.value);
                  if (formError) setFormError('');
                  if (formSuccess) setFormSuccess('');
                }}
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
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (formError) setFormError('');
                }}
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
                  onChange={(e) => {
                    setSlaHours(e.target.value);
                    if (formError) setFormError('');
                  }}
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
              <p role="alert" className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {formError}
              </p>
            )}
            {formSuccess && (
              <p
                role="status"
                className="text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-1 leading-relaxed"
              >
                <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formSuccess}</span>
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
