import test from 'node:test';
import assert from 'node:assert/strict';
import {
  userDisplayName,
  userJurisdictionLabel,
  userSecondaryInfo,
} from './adminUsers.js';

test('userDisplayName prefers name, then email, then id fallback', () => {
  assert.equal(
    userDisplayName({ id: 1, name: 'Amina Bello', email: 'amina@example.com' }),
    'Amina Bello'
  );
  assert.equal(
    userDisplayName({ id: 2, name: '   ', email: 'admin@example.com' }),
    'admin@example.com'
  );
  assert.equal(userDisplayName({ id: 7, name: '', email: '' }), 'User #7');
  assert.equal(userDisplayName(null), 'Unnamed user');
});

test('userSecondaryInfo explains missing profile fields', () => {
  assert.equal(
    userSecondaryInfo({ name: 'Amina Bello', email: 'amina@example.com' }),
    'amina@example.com'
  );
  assert.equal(
    userSecondaryInfo({ name: '', email: 'admin@example.com' }),
    'No name provided'
  );
  assert.equal(userSecondaryInfo({ name: 'Amina Bello', email: '' }), 'No email on file');
  assert.equal(userSecondaryInfo({ name: '', email: '' }), 'No profile details provided');
});

test('userJurisdictionLabel joins state and lga or shows Not provided', () => {
  assert.equal(
    userJurisdictionLabel({ lga: 'Ikeja', state: 'Lagos' }),
    'Ikeja, Lagos'
  );
  assert.equal(userJurisdictionLabel({ lga: '', state: 'Lagos' }), 'Lagos');
  assert.equal(userJurisdictionLabel({ lga: 'Ikeja', state: '' }), 'Ikeja');
  assert.equal(userJurisdictionLabel({ lga: '', state: '' }), 'Not provided');
  assert.equal(userJurisdictionLabel(undefined), 'Not provided');
});
