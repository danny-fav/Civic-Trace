import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  buildCompressedFilename,
  computeCropRect,
  computeScaledDimensions,
  validateImageFile,
} from './imageTools.js';

test('validateImageFile accepts allowed image types and sizes', () => {
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 1024 }), null);
  assert.equal(validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES }), null);
  assert.equal(validateImageFile({ type: 'image/webp', size: 10 }), null);
  assert.equal(ALLOWED_IMAGE_TYPES.length, 3);
});

test('validateImageFile rejects missing, non-image, and oversized files', () => {
  assert.equal(validateImageFile(null), 'Select an image file.');
  assert.equal(
    validateImageFile({ type: 'application/pdf', size: 10 }),
    'Select a JPEG, PNG, or WebP image.'
  );
  assert.equal(
    validateImageFile({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 }),
    'Image must be 5 MB or smaller.'
  );
  assert.equal(
    validateImageFile({ type: 'image/gif', size: 1 }),
    'Select a JPEG, PNG, or WebP image.'
  );
});

test('computeScaledDimensions downscales only when needed', () => {
  assert.deepEqual(computeScaledDimensions(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(computeScaledDimensions(1200, 800, 1600), { width: 1200, height: 800 });
  assert.deepEqual(computeScaledDimensions(1000, 3000, 1500), { width: 500, height: 1500 });
  assert.equal(computeScaledDimensions(0, 100), null);
  assert.equal(computeScaledDimensions('x', 100), null);
  assert.deepEqual(computeScaledDimensions(1200, 800, 0), { width: 1200, height: 800 });
});

test('computeCropRect center-crops to the requested aspect ratio', () => {
  // Wide 4:3 image cropped to 1:1 => remove equal left/right bands.
  assert.deepEqual(computeCropRect(1200, 900, 1), { sx: 150, sy: 0, sw: 900, sh: 900 });
  // Tall 2:3 image cropped to 4:3 => keep full width, crop height.
  assert.deepEqual(computeCropRect(800, 1200, 4 / 3), { sx: 0, sy: 300, sw: 800, sh: 600 });
  // Same aspect ratio leaves dimensions untouched.
  assert.deepEqual(computeCropRect(1200, 900, 4 / 3), { sx: 0, sy: 0, sw: 1200, sh: 900 });
  // Invalid aspect returns the original bounds.
  assert.deepEqual(computeCropRect(1200, 900, null), { sx: 0, sy: 0, sw: 1200, sh: 900 });
  assert.deepEqual(computeCropRect(0, 900, 1), { sx: 0, sy: 0, sw: 0, sh: 0 });
});

test('buildCompressedFilename swaps the extension and avoids duplicate suffix', () => {
  assert.equal(buildCompressedFilename('IMG_1234.PNG', 'image/jpeg'), 'IMG_1234-optimised.jpg');
  assert.equal(buildCompressedFilename('evidence.webp', 'image/webp'), 'evidence-optimised.webp');
  assert.equal(buildCompressedFilename('photo-optimised.jpg', 'image/jpeg'), 'photo-optimised.jpg');
  assert.equal(buildCompressedFilename('', 'image/jpeg'), 'photo-optimised.jpg');
  assert.equal(buildCompressedFilename('a/b:c.jpg', 'image/jpeg'), 'a-b-c-optimised.jpg');
});
