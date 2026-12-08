import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MapPin,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.jsx';
import { reportsApi, categoriesApi } from '../../services/civicService.js';
import { BRAND_ASSETS } from '../../data/mockData.js';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';
import { validateReportForm } from '../../utils/reportLogic.js';
import {
  buildReportCreatePayload,
  buildPhotoFormData,
  mapCategoryFromApi,
  mapReportDetailFromApi,
} from '../../utils/reportApiMapping.js';

export function SubmitReportPage() {
  const { accessToken } = useAppState();
  const fileInputRef = useRef(null);

  const [title, setTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [description, setDescription] = useState('');
  const [stateName, setStateName] = useState('Lagos State');
  const [lga, setLga] = useState('Ikeja');
  const [locationDesc, setLocationDesc] = useState('');
  const [coordinates, setCoordinates] = useState({ lat: 6.5954, lng: 3.3532 });
  const [photos, setPhotos] = useState([]);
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
      setCoordinates(found.center);
    }
  };

  const handleFileUpload = (e) => {
    const files = Array.from(e.target.files || []);
    files.slice(0, 4 - photos.length).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        setPhotos((prev) => [
          ...prev,
          {
            id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            url: String(reader.result || ''),
            caption: '',
            file,
            uploadStatus: 'pending',
            uploadError: null,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleMapClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const base = selectedStateObj.center;
    const lat = Number((base.lat + (0.5 - relY) * 0.08).toFixed(4));
    const lng = Number((base.lng + (relX - 0.5) * 0.08).toFixed(4));
    setCoordinates({ lat, lng });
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

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);

    const payload = buildReportCreatePayload({
      title,
      category: categorySlug,
      description,
      state: stateName,
      lga,
      location: locationDesc,
      latitude: coordinates.lat,
      longitude: coordinates.lng,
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
                setPhotos([]);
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

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#102A43] dark:text-[#F2F6F8]">
                      Click on the map to adjust coordinates
                    </span>
                    <span className="font-mono text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                      Lat {coordinates.lat.toFixed(4)}° N, Lng {coordinates.lng.toFixed(4)}° E
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleMapClick}
                    aria-label="Interactive location coordinate selector map"
                    className="relative w-full h-56 rounded-lg overflow-hidden border border-[#CBD5E1] dark:border-[#30414D] block text-left"
                  >
                    <img
                      src={BRAND_ASSETS.maps.ikeja}
                      alt="Interactive Nigerian map"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-[#102A43]/15" />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#168C83] text-white px-2.5 py-1 rounded text-xs font-semibold shadow inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      Pin ({coordinates.lat.toFixed(3)}, {coordinates.lng.toFixed(3)})
                    </span>
                  </button>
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

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFileUpload}
                  className="sr-only"
                  aria-label="Upload supporting photographs"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full block border border-dashed border-[#CBD5E1] dark:border-[#30414D] rounded-lg p-6 text-center cursor-pointer hover:bg-[#F5F7F8] dark:hover:bg-[#101820] transition-colors"
                >
                  <ImagePlus
                    className="w-7 h-7 mx-auto text-[#168C83] dark:text-[#35B8A9] mb-2"
                    aria-hidden="true"
                  />
                  <span className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">
                    Select photos from your device
                  </span>
                  <span className="block text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
                    JPEG, PNG, or WebP images (max 5 MB each)
                  </span>
                </button>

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
                  disabled={submitting}
                  className="px-6 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>{submitting ? 'Submitting report…' : 'Submit report'}</span>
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