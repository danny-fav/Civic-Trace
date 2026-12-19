import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.jsx';
import { reportsApi, categoriesApi } from '../../services/civicService.js';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';
import { validateReportForm } from '../../utils/reportLogic.js';
import {
  validateCoordinateInput,
} from '../../utils/mapLogic.js';
import {
  buildReportCreatePayload,
  buildPhotoFormData,
  mapCategoryFromApi,
} from '../../utils/reportApiMapping.js';
import { LocationPickerMap } from '../../components/LocationPickerMap.jsx';
import {
  MAX_IMAGE_BYTES,
  compressImageFile,
  validateImageFile,
} from '../../utils/imageTools.js';
import { buildPageSeo } from '../../utils/seo.js';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';

const SUBMIT_SEO = buildPageSeo({
  title: 'Report a community issue',
  description:
    'Submit a civic infrastructure report with a pin location and supporting photos to CivicTrace.',
  path: '/reports/new',
});

const MAX_PHOTOS = 4;
const PHOTO_CROP_ASPECTS = {
  original: null,
  '4:3': 4 / 3,
  '1:1': 1,
};

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file'));
    reader.readAsDataURL(file);
  });
}

export function SubmitReportPage() {
  useDocumentSeo(SUBMIT_SEO);
  const { accessToken } = useAppState();
  const fileInputRef = useRef(null);

  const [title, setTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [description, setDescription] = useState('');
  const [stateName, setStateName] = useState('Lagos State');
  const [lga, setLga] = useState('Ikeja');
  const [locationDesc, setLocationDesc] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoCropMode, setPhotoCropMode] = useState('original');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedReport, setSubmittedReport] = useState(null);

  const [backendCategories, setBackendCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(null);

  const selectedStateObj = NIGERIAN_STATES.find((s) => s.name === stateName) || NIGERIAN_STATES[0];

  useEffect(() => {
    let cancelled = false;
    async function fetchCategories() {
      setCategoriesLoading(true);
      setCategoriesError(null);
      try {
        const data = await categoriesApi.list(accessToken);
        if (!cancelled) {
          setBackendCategories(Array.isArray(data) ? data.map(mapCategoryFromApi) : []);
        }
      } catch (err) {
        if (!cancelled) {
          setCategoriesError(err.message || 'Unable to load categories.');
        }
      } finally {
        if (!cancelled) {
          setCategoriesLoading(false);
        }
      }
    }
    fetchCategories();
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const handleStateChange = (nextState) => {
    setStateName(nextState);
    const found = NIGERIAN_STATES.find((s) => s.name === nextState);
    if (found) {
      setLga(found.lgas[0]);
    }
    // State changes move the map to that state's centre and clear any stale
    // pin from the previous state so coordinates stay consistent with location.
    setLatitude('');
    setLongitude('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next.latitude;
      delete next.longitude;
      delete next.coordinates;
      delete next.non_field_errors;
      return next;
    });
  };

  const handleMapPick = (next) => {
    if (!next) {
      setLatitude('');
      setLongitude('');
    } else {
      setLatitude(String(next.lat));
      setLongitude(String(next.lng));
    }
    setErrors((prev) => {
      const next = { ...prev };
      delete next.latitude;
      delete next.longitude;
      delete next.coordinates;
      delete next.non_field_errors;
      return next;
    });
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (e.target) e.target.value = '';
    if (!files.length) return;

    setPhotoError('');
    const remaining = Math.max(0, MAX_PHOTOS - photos.length);
    if (remaining === 0) {
      setPhotoError(`You can attach up to ${MAX_PHOTOS} photos. Remove one before adding another.`);
      return;
    }

    setPhotoBusy(true);
    const issues = [];
    const selected = files.slice(0, remaining);
    if (files.length > selected.length) {
      issues.push(`Only ${remaining} more photo${remaining === 1 ? '' : 's'} could be added (max ${MAX_PHOTOS}).`);
    }

    const added = [];
    const cropAspect = PHOTO_CROP_ASPECTS[photoCropMode] ?? null;

    for (const file of selected) {
      const label = file.name || 'File';
      const validationError = validateImageFile(file);
      if (validationError) {
        issues.push(`${label}: ${validationError}`);
        continue;
      }
      try {
        // Resize/compress (and optionally crop) on-device before upload so
        // low-bandwidth connections send far fewer bytes.
        const optimized = await compressImageFile(file, {
          maxDimension: 1600,
          quality: 0.82,
          maxBytes: MAX_IMAGE_BYTES,
          cropAspect,
        });
        if (optimized.size > MAX_IMAGE_BYTES) {
          issues.push(`${label}: image is still larger than 5 MB after optimisation.`);
          continue;
        }
        const url = await readFileAsDataUrl(optimized);
        added.push({
          id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url,
          caption: '',
          file: optimized,
          uploadStatus: 'pending',
          uploadError: null,
        });
      } catch {
        issues.push(`${label}: could not be processed. Try a different image.`);
      }
    }

    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added].slice(0, MAX_PHOTOS));
    }
    if (issues.length > 0) setPhotoError(issues.join(' '));
    setPhotoBusy(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateReportForm({
      title,
      category: categorySlug,
      description,
      state: stateName,
      lga,
      location: locationDesc,
    });
    const coordinateValidation = validateCoordinateInput(latitude, longitude);

    if (!validation.isValid || !coordinateValidation.isValid) {
      setErrors({
        ...validation.errors,
        ...coordinateValidation.errors,
      });
      return;
    }

    setErrors({});
    setSubmitting(true);

    const resolvedCoordinates = coordinateValidation.coordinates;
    const payload = buildReportCreatePayload({
      title,
      category: categorySlug,
      description,
      state: stateName,
      lga,
      location: locationDesc,
      latitude: resolvedCoordinates ? resolvedCoordinates.lat : null,
      longitude: resolvedCoordinates ? resolvedCoordinates.lng : null,
    });

    let createResponse;
    try {
      createResponse = await reportsApi.create(payload, accessToken);
    } catch (err) {
      setSubmitting(false);
      if (err.status === 400 && err.data) {
        setErrors(err.data);
      } else if (err.status === 403) {
        setSubmitError('You must be signed in as a resident to submit a report.');
      } else if (err.status === 409) {
        setSubmitError('Unable to allocate a reference number. Please try again.');
      } else {
        setSubmitError(err.message || 'Unable to submit the report. Please try again.');
      }
      return;
    }

    const reportId = createResponse.id;
    const reference = createResponse.reference;

    if (!Number.isInteger(reportId) || reportId < 1) {
      setSubmitting(false);
      setSubmitError('Report was created but the server returned an invalid identifier.');
      return;
    }

    const photosToUpload = photos.filter((p) => p.file);
    const uploadResults = [];

    for (let i = 0; i < photosToUpload.length; i++) {
      const photo = photosToUpload[i];
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === photo.id ? { ...p, uploadStatus: 'uploading', uploadError: null } : p
        )
      );

      try {
        const formData = buildPhotoFormData(photo);
        await reportsApi.uploadPhotos(reportId, formData, accessToken);
        uploadResults.push({ photoId: photo.id, success: true });
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === photo.id ? { ...p, uploadStatus: 'success', uploadError: null } : p
          )
        );
      } catch (err) {
        const msg =
          err.status === 400 && err.data
            ? JSON.stringify(err.data)
            : err.message || 'Upload failed';
        uploadResults.push({ photoId: photo.id, success: false, error: msg });
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === photo.id ? { ...p, uploadStatus: 'error', uploadError: msg } : p
          )
        );
      }
    }

    setSubmitting(false);
    setSubmittedReport({
      id: reportId,
      reference,
      category: createResponse.category_name,
      lga: createResponse.lga,
      state: createResponse.state,
      status: createResponse.status,
      uploadResults,
    });
  };

  if (submittedReport) {
    const failedUploads = submittedReport.uploadResults.filter((r) => !r.success);
    const successUploads = submittedReport.uploadResults.filter((r) => r.success);

    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
                Report submitted successfully
              </h1>
              <p className="mt-1 text-sm text-[#263746] dark:text-[#A6B4BF]">
                Your report has been recorded and is now visible in the public registry.
              </p>
            </div>
          </div>

          <div className="bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] dark:text-[#A6B4BF]">Reference number</span>
              <span className="font-mono font-bold text-[#168C83] dark:text-[#35B8A9]">
                {submittedReport.reference}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] dark:text-[#A6B4BF]">Category</span>
              <span className="font-medium text-[#102A43] dark:text-[#F2F6F8]">
                {submittedReport.category}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] dark:text-[#A6B4BF]">Location</span>
              <span className="font-medium text-[#102A43] dark:text-[#F2F6F8]">
                {submittedReport.lga}, {submittedReport.state}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] dark:text-[#A6B4BF]">Initial status</span>
              <span className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                {submittedReport.status}
              </span>
            </div>
          </div>

          {failedUploads.length > 0 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                    Report created, but {failedUploads.length} photo
                    {failedUploads.length === 1 ? '' : 's'} could not be uploaded
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
                    {successUploads.length > 0
                      ? `${successUploads.length} photo${successUploads.length === 1 ? '' : 's'} uploaded successfully. `
                      : ''}
                    The failed photos were not saved. You can view the report and upload photos later.
                  </p>
                </div>
              </div>
            </div>
          )}

          {successUploads.length > 0 && failedUploads.length === 0 && (
            <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {successUploads.length} photo{successUploads.length === 1 ? '' : 's'} uploaded successfully.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Link
              to={`/reports/${submittedReport.id}`}
              className="flex-1 py-2.5 px-4 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold text-center"
            >
              View public report
            </Link>
            <button
              type="button"
              onClick={() => {
                setSubmittedReport(null);
                setTitle('');
                setDescription('');
                setLocationDesc('');
                setLatitude('');
                setLongitude('');
                setPhotos([]);
                setPhotoError('');
                setPhotoCropMode('original');
                setErrors({});
                setSubmitError(null);
              }}
              className="flex-1 py-2.5 px-4 rounded border border-[#CBD5E1] dark:border-[#30414D] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]"
            >
              Submit another report
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#30414D]">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tracking-tight">
          Report a community issue
        </h1>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#A6B4BF]">
          Provide clear details, pin the location, and attach supporting photos so residents and
          authorities can verify the issue.
        </p>
      </div>

      {categoriesLoading ? (
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6">
          <div className="flex items-center gap-2 text-sm text-[#64748B] dark:text-[#A6B4BF]">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading available categories…</span>
          </div>
        </div>
      ) : categoriesError ? (
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Unable to load categories
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-1">
                {categoriesError}
              </p>
            </div>
          </div>
        </div>
      ) : backendCategories.length === 0 ? (
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Report submission is currently unavailable
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-1">
                No active categories have been configured yet. An administrator must create at least
                one active category before reports can be submitted.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          {submitError && (
            <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-4 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-700 dark:text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-red-800 dark:text-red-300">{submitError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form onSubmit={handleSubmit} noValidate className="lg:col-span-8 space-y-6">
              {/* Step 1: Details */}
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
                <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  1. Issue details
                </h2>

                <div className="space-y-1.5">
                  <label
                    htmlFor="report-title"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    Report title <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="report-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Collapsed drainage culvert along Awolowo Way"
                    className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  />
                  {errors.title && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      {errors.title}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <span className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">
                    Issue category <span className="text-red-600">*</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {backendCategories.map((cat) => {
                      const selected = categorySlug === cat.slug;
                      return (
                        <button
                          key={cat.slug}
                          type="button"
                          onClick={() => setCategorySlug(cat.slug)}
                          className={`text-left p-3 rounded border transition-colors ${
                            selected
                              ? 'border-[#168C83] bg-[#168C83]/10 dark:border-[#35B8A9] dark:bg-[#35B8A9]/15'
                              : 'border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] hover:border-[#CBD5E1]'
                          }`}
                        >
                          <span className="block text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                            {cat.name}
                          </span>
                          <span className="block text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5 line-clamp-1">
                            {cat.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {errors.category && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      {errors.category}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="report-description"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    Description <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    id="report-description"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what happened, how long it has persisted, and who is affected..."
                    className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  />
                  {errors.description && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      {errors.description}
                    </p>
                  )}
                </div>
              </section>

              {/* Step 2: Location & Interactive Map Pin */}
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
                <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  2. Location &amp; map pin
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="report-state"
                      className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      State
                    </label>
                    <select
                      id="report-state"
                      value={stateName}
                      onChange={(e) => handleStateChange(e.target.value)}
                      className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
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
                      htmlFor="report-lga"
                      className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Local Government Area (LGA)
                    </label>
                    <select
                      id="report-lga"
                      value={lga}
                      onChange={(e) => setLga(e.target.value)}
                      className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      {selectedStateObj.lgas.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="report-location"
                      className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Location description / nearest landmark <span className="text-red-600">*</span>
                    </label>
                  </div>
                  <input
                    id="report-location"
                    type="text"
                    value={locationDesc}
                    onChange={(e) => setLocationDesc(e.target.value)}
                    placeholder="e.g. Opposite Ikeja General Hospital gate, Obafemi Awolowo Way"
                    className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  />
                  {errors.location && (
                    <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      {errors.location}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  <LocationPickerMap
                    latitude={latitude}
                    longitude={longitude}
                    onChange={handleMapPick}
                    center={selectedStateObj.center}
                    disabled={submitting}
                    label="Pin report location on the map"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="report-latitude"
                        className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                      >
                        Latitude{' '}
                        <span className="font-normal text-[#64748B] dark:text-[#A6B4BF]">
                          (optional)
                        </span>
                      </label>
                      <input
                        id="report-latitude"
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={latitude}
                        onChange={(e) => setLatitude(e.target.value)}
                        disabled={submitting}
                        placeholder="e.g. 6.5954"
                        aria-invalid={Boolean(errors.latitude || errors.coordinates)}
                        className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                      />
                      {errors.latitude && (
                        <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          {errors.latitude}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="report-longitude"
                        className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                      >
                        Longitude{' '}
                        <span className="font-normal text-[#64748B] dark:text-[#A6B4BF]">
                          (optional)
                        </span>
                      </label>
                      <input
                        id="report-longitude"
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={longitude}
                        onChange={(e) => setLongitude(e.target.value)}
                        disabled={submitting}
                        placeholder="e.g. 3.3532"
                        aria-invalid={Boolean(errors.longitude || errors.coordinates)}
                        className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                      />
                      {errors.longitude && (
                        <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          {errors.longitude}
                        </p>
                      )}
                    </div>
                  </div>
                  {(errors.coordinates || errors.non_field_errors) && (
                    <p
                      role="alert"
                      className="text-xs text-red-700 dark:text-red-300 flex items-start gap-1"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {errors.coordinates ||
                          (Array.isArray(errors.non_field_errors)
                            ? errors.non_field_errors.join(' ')
                            : errors.non_field_errors)}
                      </span>
                    </p>
                  )}
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    Coordinates are optional. Adding a pin helps residents locate the issue
                    accurately and displays the report on the public map.
                  </p>
                </div>
              </section>

              {/* Step 3: Photographs */}
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    3. Supporting photographs
                  </h2>
                  <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">Optional (up to 4)</span>
                </div>

                <div className="space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={handleFileUpload}
                    disabled={photoBusy}
                    className="sr-only"
                    aria-label="Upload supporting photographs"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    aria-busy={photoBusy}
                    className="w-full block border border-dashed border-[#CBD5E1] dark:border-[#30414D] rounded-lg p-6 text-center cursor-pointer hover:bg-[#F5F7F8] dark:hover:bg-[#101820] transition-colors disabled:opacity-60 disabled:cursor-wait"
                  >
                    {photoBusy ? (
                      <Loader2
                        className="w-7 h-7 mx-auto text-[#168C83] dark:text-[#35B8A9] mb-2 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ImagePlus
                        className="w-7 h-7 mx-auto text-[#168C83] dark:text-[#35B8A9] mb-2"
                        aria-hidden="true"
                      />
                    )}
                    <span className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">
                      {photoBusy ? 'Optimising photos on your device…' : 'Select photos from your device'}
                    </span>
                    <span className="block text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
                      JPEG, PNG, or WebP images (max 5 MB each)
                    </span>
                  </button>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] px-3 py-2.5">
                    <label
                      htmlFor="photo-crop-mode"
                      className="text-xs font-medium text-[#263746] dark:text-[#A6B4BF]"
                    >
                      Photo framing for new uploads
                    </label>
                    <select
                      id="photo-crop-mode"
                      value={photoCropMode}
                      onChange={(e) => setPhotoCropMode(e.target.value)}
                      disabled={photoBusy}
                      className="px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                    >
                      <option value="original">Keep original framing</option>
                      <option value="4:3">Crop to 4:3</option>
                      <option value="1:1">Crop to square (1:1)</option>
                    </select>
                  </div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    Photos are resized, compressed, and centred to your chosen framing on your
                    device before upload to save mobile data.
                  </p>
                  {photoError && (
                    <p
                      role="alert"
                      className="text-xs text-red-700 dark:text-red-300 leading-relaxed"
                    >
                      {photoError}
                    </p>
                  )}
                </div>

                {photos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {photos.map((photo) => (
                      <div
                        key={photo.id}
                        className="relative rounded border border-[#E2E8F0] dark:border-[#30414D] overflow-hidden bg-[#F5F7F8] dark:bg-[#101820]"
                      >
                        <img
                          src={photo.url}
                          alt={photo.caption || 'Report photo preview'}
                          className="w-full h-24 object-cover"
                        />
                        {photo.uploadStatus === 'uploading' && (
                          <div className="absolute inset-0 bg-[#102A43]/60 flex items-center justify-center">
                            <Loader2 className="w-5 h-5 text-white animate-spin" aria-hidden="true" />
                          </div>
                        )}
                        {photo.uploadStatus === 'success' && (
                          <div className="absolute bottom-1 left-1 right-1 bg-emerald-600/90 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded text-center">
                            Uploaded
                          </div>
                        )}
                        {photo.uploadStatus === 'error' && (
                          <div className="absolute bottom-1 left-1 right-1 bg-red-600/90 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded text-center">
                            Failed
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPhotos((prev) => prev.filter((item) => item.id !== photo.id))
                          }
                          aria-label={photo.caption ? `Remove ${photo.caption}` : 'Remove photo'}
                          className="absolute top-1 right-1 p-1 rounded bg-white/90 dark:bg-[#192630]/90 text-red-700 dark:text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="flex items-center justify-end gap-3">
                <Link
                  to="/reports"
                  className="px-4 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-sm font-medium text-[#263746] dark:text-[#A6B4BF]"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={submitting || photoBusy}
                  className="px-6 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {submitting || photoBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>
                    {submitting
                      ? 'Submitting report…'
                      : photoBusy
                      ? 'Optimising photos…'
                      : 'Submit report'}
                  </span>
                </button>
              </div>
            </form>

            {/* Right Column: Privacy & Guidance */}
            <aside className="lg:col-span-4 space-y-5">
              <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#168C83] dark:text-[#35B8A9]">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Privacy protection
                  </h3>
                </div>
                <p className="text-xs text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
                  Your private contact details are never displayed on public report cards. Public
                  visitors only see the issue title, category, street/LGA location, status updates, and
                  uploaded evidence photos.
                </p>
              </div>

              <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  Tips for faster review
                </h3>
                <ul className="space-y-2 text-xs text-[#263746] dark:text-[#A6B4BF] list-disc pl-4">
                  <li>Include a nearby junction, market, school, or bus stop landmark.</li>
                  <li>Upload a clear wide photo showing the hazard in context.</li>
                  <li>Avoid sharing personal phone numbers or private residential addresses.</li>
                </ul>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}