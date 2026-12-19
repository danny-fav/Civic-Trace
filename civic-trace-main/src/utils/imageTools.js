/**
 * Client-side image helpers: validation, optional aspect-ratio cropping,
 * downscaling, and compression before upload. Falls back to the original
 * file when canvas APIs are unavailable or processing fails.
 */

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Return a user-facing validation message, or null when the file is valid. */
export function validateImageFile(
  file,
  { maxBytes = MAX_IMAGE_BYTES, allowedTypes = ALLOWED_IMAGE_TYPES } = {}
) {
  if (!file) return 'Select an image file.';
  if (file.type && !allowedTypes.includes(file.type)) {
    return 'Select a JPEG, PNG, or WebP image.';
  }
  if (Number.isFinite(file.size) && file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return `Image must be ${mb} MB or smaller.`;
  }
  return null;
}

/** Scale width/height down so the longest edge is at most maxDimension. */
export function computeScaledDimensions(width, height, maxDimension = 1600) {
  const w = Number(width);
  const h = Number(height);
  const limit = Number(maxDimension);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  if (!Number.isFinite(limit) || limit <= 0) return { width: Math.round(w), height: Math.round(h) };
  const scale = Math.min(1, limit / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * Compute a centered crop rectangle for the requested aspect ratio (w / h).
 * Returns `{ sx, sy, sw, sh }` in source pixels; leaves the image untouched
 * for invalid or missing aspect ratios.
 */
export function computeCropRect(width, height, aspectRatio) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }
  const ratio = Number(aspectRatio);
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return { sx: 0, sy: 0, sw: Math.round(w), sh: Math.round(h) };
  }
  const current = w / h;
  let sw = w;
  let sh = h;
  if (current > ratio) {
    sw = h * ratio;
  } else if (current < ratio) {
    sh = w / ratio;
  }
  const roundedW = Math.max(1, Math.round(sw));
  const roundedH = Math.max(1, Math.round(sh));
  return {
    sx: Math.max(0, Math.round((w - roundedW) / 2)),
    sy: Math.max(0, Math.round((h - roundedH) / 2)),
    sw: roundedW,
    sh: roundedH,
  };
}

const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Generate a clean filename for a re-encoded photo. */
export function buildCompressedFilename(originalName, mimeType = 'image/jpeg') {
  const fallbackExt = MIME_EXTENSIONS[mimeType] || 'jpg';
  const name = typeof originalName === 'string' ? originalName.trim() : '';
  const withoutExt = name.replace(/\.[^.]+$/, '');
  const base = (withoutExt || 'photo').replace(/[\\/:*?"<>|]+/g, '-');
  const suffix = base.endsWith('-optimised') ? '' : '-optimised';
  return `${base}${suffix}.${fallbackExt}`;
}

/**
 * Crop (optional) + downscale + re-encode an image file before upload.
 * Returns a new File, or the original file when processing is unsupported
 * or the result would not be smaller/safer.
 */
export async function compressImageFile(file, options = {}) {
  const {
    maxDimension = 1600,
    quality = 0.82,
    maxBytes = MAX_IMAGE_BYTES,
    cropAspect = null,
    mimeType = 'image/jpeg',
    maxAttempts = 3,
  } = options;

  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    return file;
  }
  if (file.type === 'image/svg+xml') return file;

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return file;
  }

  let source = null;
  let objectUrl = null;
  try {
    let width = 0;
    let height = 0;
    if (typeof createImageBitmap === 'function') {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } else if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      objectUrl = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image could not be decoded'));
        img.src = objectUrl;
      });
      width = source.naturalWidth || source.width;
      height = source.naturalHeight || source.height;
    } else {
      return file;
    }

    if (!width || !height) return file;

    const crop = cropAspect
      ? computeCropRect(width, height, cropAspect)
      : { sx: 0, sy: 0, sw: width, sh: height };
    if (!crop.sw || !crop.sh) return file;

    const scaled = computeScaledDimensions(crop.sw, crop.sh, maxDimension);
    if (!scaled) return file;

    const canvas = document.createElement('canvas');
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    // JPEG has no alpha channel; fill white so transparent PNGs do not turn black.
    if (mimeType === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);

    const toBlob = (q) =>
      new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), mimeType, q);
      });

    let blob = null;
    let q = quality;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      blob = await toBlob(q);
      if (!blob) return file;
      if (blob.size <= maxBytes) break;
      q = Math.max(0.4, q - 0.15);
    }
    if (!blob || blob.size > maxBytes) return file;
    if (!cropAspect && blob.size >= file.size) return file;

    return new File([blob], buildCompressedFilename(file.name, mimeType), {
      type: mimeType,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    if (source && typeof source.close === 'function') {
      try {
        source.close();
      } catch {
        // ignore
      }
    }
    if (objectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
