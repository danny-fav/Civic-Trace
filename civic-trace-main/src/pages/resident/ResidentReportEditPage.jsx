import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { EmptyState } from '../../components/StateFeedback.jsx';
import { LocationPickerMap } from '../../components/LocationPickerMap.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { categoriesApi, reportsApi } from '../../services/civicService.js';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';
import { validateCoordinateInput } from '../../utils/mapLogic.js';

export function ResidentReportEditPage() {
  const { accessToken } = useAppState();
  const navigate = useNavigate();
  const { id } = useParams();
  const reportId = Number(id);

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(null);

  // Form state, prepopulated from backend data.
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [stateName, setStateName] = useState('');
  const [lga, setLga] = useState('');
  const [location, setLocation] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  const selectedStateObj =
    NIGERIAN_STATES.find((s) => s.name === stateName) || NIGERIAN_STATES[0];
  const category = categories.find((c) => c.id === categorySlug);

  const fetchReport = useCallback(async () => {
    if (!Number.isInteger(reportId) || reportId < 1 || !accessToken) {
      setLoading(false);
      setError('Invalid report identifier.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await reportsApi.get(reportId, accessToken);
      setReport(data);
      setPhotos(Array.isArray(data.photos) ? data.photos : []);
      setTitle(data.title || '');
      setDescription(data.description || '');
      setCategorySlug(data.categorySlug || '');
      setStateName(data.state || '');
      setLga(data.lga || '');
      setLocation(data.location || '');
      setLatitude(
        data.coordinates?.lat != null ? String(data.coordinates.lat) : ''
      );
      setLongitude(
        data.coordinates?.lng != null ? String(data.coordinates.lng) : ''
      );
    } catch (err) {
      setError(
        err?.status === 404
          ? 'This report could not be found.'
          : err?.status === 401 || err?.status === 403
          ? 'You do not have permission to edit this report.'
          : err.message || 'Unable to load the report.'
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, reportId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    let cancelled = false;
    const fetchCategories = async () => {
      setCategoriesLoading(true);
      setCategoriesError(null);
      try {
        const data = await categoriesApi.list(accessToken);
        if (!cancelled) {
          setCategories(
            (Array.isArray(data) ? data : []).map((item) => ({
              id: item.slug,
              label: item.name,
            }))
          );
        }
      } catch (err) {
        if (!cancelled) {
          setCategoriesError(
            err.message || 'Unable to load live report categories.'
          );
        }
      } finally {
        if (!cancelled) setCategoriesLoading(false);
      }
    };
    if (accessToken) fetchCategories();
    else setCategoriesLoading(false);
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const editable = report?.status === 'Submitted';

  const hasChanges = useMemo(() => {
    if (!report) return false;
    return (
      title !== report.title ||
      description !== report.description ||
      categorySlug !== report.categorySlug ||
      stateName !== report.state ||
      lga !== report.lga ||
      location !== report.location ||
      latitude !== String(report.coordinates?.lat ?? '') ||
      longitude !== String(report.coordinates?.lng ?? '')
    );
  }, [title, description, categorySlug, stateName, lga, location, latitude, longitude, report]);

  const handleStateChange = useCallback((nextState) => {
    setStateName(nextState);
    const found = NIGERIAN_STATES.find((s) => s.name === nextState);
    if (found) {
      setLga(found.lgas[0]);
    }
    // A pin from the old state no longer matches the selected jurisdiction.
    setLatitude('');
    setLongitude('');
  }, []);

  const handleMapPick = useCallback((next) => {
    setLatitude(next ? String(next.lat) : '');
    setLongitude(next ? String(next.lng) : '');
  }, []);

  const handlePhotoUpload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    setPhotoError(null);

    const availableSlots = Math.max(0, 4 - photos.length);
    if (availableSlots === 0) {
      setPhotoError('A report can include up to 4 photos.');
      return;
    }
    if (files.length > availableSlots) {
      setPhotoError(`You can add ${availableSlots} more photo${availableSlots === 1 ? '' : 's'}.`);
      return;
    }

    setPhotoBusy(true);
    try {
      let latestPhotos = photos;
      for (const file of files) {
        const formData = new FormData();
        formData.append('image', file);
        const created = await reportsApi.uploadPhotos(reportId, formData, accessToken);
        latestPhotos = [...latestPhotos, created];
        setPhotos(latestPhotos);
      }
    } catch (err) {
      setPhotoError(err?.data?.image?.[0] || err?.data?.detail || err.message || 'Unable to upload photos.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handlePhotoDelete = async (photoId) => {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      await reportsApi.deletePhoto(reportId, photoId, accessToken);
      setPhotos((current) => current.filter((photo) => photo.id !== photoId));
    } catch (err) {
      setPhotoError(err?.data?.detail || err.message || 'Unable to remove the photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaveError(null);
    if (!hasChanges) return;
    if (!editable) {
      setSaveError('This report can no longer be edited.');
      return;
    }
    if (!title.trim()) {
      setSaveError('Please enter a report title.');
      return;
    }
    if (!description.trim()) {
      setSaveError('Please enter a description.');
      return;
    }
    if (!categorySlug) {
      setSaveError('Please select a category.');
      return;
    }
    if (!stateName || !lga || !location.trim()) {
      setSaveError('Please complete state, LGA, and location.');
      return;
    }
    const coordinateValidation = validateCoordinateInput(latitude, longitude);
    if (!coordinateValidation.isValid) {
      setSaveError(
        Object.values(coordinateValidation.errors).find(Boolean) ||
          'Please check the latitude and longitude.'
      );
      return;
    }
    const resolvedCoordinates = coordinateValidation.coordinates;

    setSaving(true);
    try {
      const updates = {
        title: title.trim(),
        description: description.trim(),
        state: stateName,
        lga,
        location: location.trim(),
        latitude: resolvedCoordinates ? resolvedCoordinates.lat : null,
        longitude: resolvedCoordinates ? resolvedCoordinates.lng : null,
      };
      if (categorySlug !== report.categorySlug) {
        updates.category = categorySlug;
      }
      await reportsApi.update(reportId, updates, accessToken);
      setSaved(true);
    } catch (err) {
      if (err?.status === 403) {
        setSaveError(
          'You are not authorized to edit this report, or it can no longer be edited.'
        );
      } else if (err?.status === 404) {
        setSaveError('This report could not be found.');
      } else if (err?.status === 400 && err?.data) {
        const firstError = Object.values(err.data).flat().find(Boolean);
        setSaveError(
          typeof firstError === 'string'
            ? firstError
            : 'Validation failed. Please check your entries.'
        );
      } else {
        setSaveError(err.message || 'Unable to save changes. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    navigate(`/reports/${reportId}`);
  };

  if (loading) {
    return (
      <DashboardLayout
        roleScope="resident"
        title="Edit report"
        subtitle="Loading report details…"
      >
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-[#168C83] dark:text-[#35B8A9]" />
        </div>
      </DashboardLayout>
    );
  }

  if (error) {
    return (
      <DashboardLayout
        roleScope="resident"
        title="Edit report"
        subtitle="Unable to load this report."
      >
        <EmptyState
          title="Unable to load report"
          description={error}
          actionLabel="Try again"
          onAction={fetchReport}
        />
      </DashboardLayout>
    );
  }

  if (!report) {
    return (
      <DashboardLayout
        roleScope="resident"
        title="Edit report"
        subtitle="Report not found."
      >
        <EmptyState
          title="Report not found"
          description="The report you are looking for does not exist."
          actionLabel="Back to my reports"
          onAction={() => navigate('/dashboard/reports')}
        />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      roleScope="resident"
      title={`Edit ${report.reference}`}
      subtitle={
        saved
          ? 'Changes saved successfully.'
          : 'Update report details. Only Submitted reports can be edited.'
      }
    >
      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {saved && (
          <div
            role="status"
            className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3.5 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Changes saved.</span>
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-4 flex items-start gap-2 text-sm text-red-800 dark:text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        )}
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                {report.reference}
              </span>
              <StatusBadge status={report.status} />
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              Editable while status is Submitted.
            </p>
          </div>

          {!editable && (
            <EmptyState
              title="Report can no longer be edited"
              description={
                report.status === 'Submitted'
                  ? 'This report is no longer in Submitted status.'
                  : 'Only reports with Submitted status can be edited.'
              }
              actionLabel="View report"
              onAction={() => navigate(`/reports/${reportId}`)}
            />
          )}

          {editable && (
            <form onSubmit={handleSave} noValidate className="space-y-5">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-title"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Report title <span className="text-red-600">*</span>
                </label>
                <input
                  id="edit-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={!editable || saving}
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-description"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Description <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="edit-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  disabled={!editable || saving}
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">
                      Report photos
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      Up to 4 JPEG, PNG, or WebP images. Maximum 5 MB each.
                    </p>
                  </div>
                  {photos.length < 4 && (
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-[#168C83] px-3 py-2 text-xs font-semibold text-[#168C83] hover:bg-[#168C83]/10 dark:border-[#35B8A9] dark:text-[#35B8A9]">
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                      Add photos
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={!editable || saving || photoBusy}
                        onChange={handlePhotoUpload}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>

                {photoError && (
                  <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                    {photoError}
                  </div>
                )}

                {photos.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {photos.map((photo) => (
                      <div key={photo.id} className="group relative overflow-hidden rounded-lg border border-[#DCE5EA] bg-[#F5F7F8] dark:border-[#30414D] dark:bg-[#101820]">
                        <img
                          src={photo.image_url}
                          alt={photo.caption || 'Report evidence'}
                          className="h-28 w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handlePhotoDelete(photo.id)}
                          disabled={photoBusy || saving}
                          aria-label="Remove photo"
                          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-red-700 shadow disabled:opacity-50 dark:bg-[#192630]/95 dark:text-red-300"
                        >
                          {photoBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-[#CBD5E1] px-4 py-6 text-center text-xs text-[#64748B] dark:border-[#30414D] dark:text-[#A6B4BF]">
                    No photos are attached yet.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-category"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    Issue category <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="edit-category"
                    value={categorySlug}
                    onChange={(e) => setCategorySlug(e.target.value)}
                    disabled={!editable || saving}
                    className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    <option value="">Select a category</option>
                    {!categoriesLoading &&
                      categorySlug &&
                      !categories.some((cat) => cat.id === categorySlug) && (
                        <option value={categorySlug}>
                          {report.category || categorySlug}
                        </option>
                      )}
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                  {categoriesLoading ? (
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      Loading categories…
                    </p>
                  ) : categoriesError ? (
                    <p className="text-xs text-red-700 dark:text-red-300">
                      {categoriesError}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-state"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    State <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="edit-state"
                    value={stateName}
                    onChange={(e) => handleStateChange(e.target.value)}
                    disabled={!editable || saving}
                    className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-lga"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Local Government Area <span className="text-red-600">*</span>
                </label>
                <select
                  id="edit-lga"
                  value={lga}
                  onChange={(e) => setLga(e.target.value)}
                  disabled={!editable || saving}
                  className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                >
                  <option value="">Select an LGA</option>
                  {selectedStateObj.lgas.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-location"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Location description <span className="text-red-600">*</span>
                </label>
                <input
                  id="edit-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  disabled={!editable || saving}
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                />
              </div>

              <div className="space-y-3">
                <LocationPickerMap
                  latitude={latitude}
                  longitude={longitude}
                  onChange={handleMapPick}
                  center={selectedStateObj.center}
                  disabled={!editable || saving}
                  label="Pin report location on the map"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-latitude"
                      className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Latitude{' '}
                      <span className="font-normal text-[#64748B] dark:text-[#A6B4BF]">
                        (optional)
                      </span>
                    </label>
                    <input
                      id="edit-latitude"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      disabled={!editable || saving}
                      placeholder="e.g. 6.5954"
                      className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-longitude"
                      className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Longitude{' '}
                      <span className="font-normal text-[#64748B] dark:text-[#A6B4BF]">
                        (optional)
                      </span>
                    </label>
                    <input
                      id="edit-longitude"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      disabled={!editable || saving}
                      placeholder="e.g. 3.3532"
                      className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                    />
                  </div>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  Coordinates are optional. Add or update the pin so the report appears on the
                  public map, or clear both fields to remove it from the map.
                </p>
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <Link
                  to={`/reports/${reportId}`}
                  className="px-4 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-sm font-medium text-[#263746] dark:text-[#A6B4BF] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={!hasChanges || !editable || saving}
                  className={`px-6 py-2.5 rounded text-sm font-semibold text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                    saving
                      ? 'bg-[#94A3B8]'
                      : !hasChanges
                      ? 'bg-[#CBD5E1] dark:bg-[#30414D]'
                      : 'bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820]'
                  }`}
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    'Save changes'
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}

