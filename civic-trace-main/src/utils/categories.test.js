import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCategoryCreatePayload,
  categoryErrorMessage,
  slugifyCategoryName,
  validateCategoryInput,
} from './categories.js';

test('slugifyCategoryName builds URL-safe slugs', () => {
  assert.equal(slugifyCategoryName('Pedestrian Bridges'), 'pedestrian-bridges');
  assert.equal(slugifyCategoryName('  Roads & Potholes!  '), 'roads-potholes');
  assert.equal(slugifyCategoryName('Café / Crème'), 'cafe-creme');
  assert.equal(slugifyCategoryName('---'), '');
  assert.equal(slugifyCategoryName(null), '');
});

test('validateCategoryInput enforces name, description, and SLA rules', () => {
  assert.equal(
    validateCategoryInput({
      name: 'Pedestrian bridges',
      description: 'Footbridges and walkways across major roads.',
      slaHours: 48,
    }),
    ''
  );
  assert.match(
    validateCategoryInput({ name: 'ab', description: 'long enough description', slaHours: 48 }),
    /at least 3 characters/
  );
  assert.match(
    validateCategoryInput({ name: '!!!', description: 'long enough description', slaHours: 48 }),
    /letters or numbers/
  );
  assert.match(
    validateCategoryInput({ name: 'Bridges', description: 'short', slaHours: 48 }),
    /at least 10 characters/
  );
  assert.match(
    validateCategoryInput({ name: 'Bridges', description: 'long enough description', slaHours: 2 }),
    /between 6 and 720/
  );
  assert.match(
    validateCategoryInput({ name: 'Bridges', description: 'long enough description', slaHours: 'x' }),
    /between 6 and 720/
  );
});

test('buildCategoryCreatePayload trims values and derives slug', () => {
  assert.deepEqual(
    buildCategoryCreatePayload({
      name: '  Pedestrian Bridges ',
      description: ' Footbridges and walkways. ',
      slaHours: '36',
      leadAgency: ' Works Dept ',
    }),
    {
      name: 'Pedestrian Bridges',
      slug: 'pedestrian-bridges',
      description: 'Footbridges and walkways.',
      sla_hours: 36,
      is_active: true,
      lead_agency: 'Works Dept',
    }
  );
});

test('categoryErrorMessage maps API errors to readable text', () => {
  assert.equal(
    categoryErrorMessage({ status: 400, data: { slug: ['category with this slug already exists.'] } }),
    'category with this slug already exists.'
  );
  assert.equal(categoryErrorMessage({ status: 403 }), 'Platform administrator role required.');
  assert.equal(categoryErrorMessage({ status: 500 }, 'Fallback'), 'Fallback');
});
