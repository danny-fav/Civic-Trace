import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUR_MS,
  formatSlaDuration,
  getSlaIndicator,
  formatSlaDueDate,
} from './sla.js';

const CREATED = '2026-12-18T10:00:00.000Z'; // + 48h => 2026-12-20T10:00:00.000Z

test('getSlaIndicator returns null when slaHours missing or invalid', () => {
  const now = new Date(CREATED);
  assert.equal(getSlaIndicator(null, now), null);
  assert.equal(getSlaIndicator({ createdAt: CREATED }, now), null);
  assert.equal(
    getSlaIndicator({ slaHours: 0, createdAt: CREATED }, now),
    null,
  );
  assert.equal(
    getSlaIndicator({ slaHours: -1, createdAt: CREATED }, now),
    null,
  );
  assert.equal(
    getSlaIndicator({ slaHours: 48, createdAt: 'not-a-date' }, now),
    null,
  );
});

test('getSlaIndicator reports on-track well before the deadline', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'Under Review',
    updatedAt: CREATED,
  };
  const now = new Date(new Date(CREATED).getTime() + 10 * HOUR_MS);
  const indicator = getSlaIndicator(report, now);

  assert.equal(indicator.state, 'on-track');
  assert.equal(indicator.slaHours, 48);
  assert.equal(indicator.dueAt, '2026-12-20T10:00:00.000Z');
  assert.equal(indicator.hoursRemaining, 38);
  assert.equal(indicator.shortLabel, 'On track');
  assert.match(indicator.label, /^Due in /);
});

test('getSlaIndicator marks at-risk inside the final quarter of the SLA', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'In Progress',
    updatedAt: CREATED,
  };
  const now = new Date(new Date(CREATED).getTime() + 40 * HOUR_MS);
  const indicator = getSlaIndicator(report, now);

  assert.equal(indicator.state, 'at-risk');
  assert.equal(indicator.hoursRemaining, 8);
  assert.equal(indicator.shortLabel, 'At risk');
  assert.match(indicator.label, /^Due soon in /);
});

test('getSlaIndicator reports overdue once the deadline has passed', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'In Progress',
    updatedAt: CREATED,
  };
  const now = new Date(new Date(CREATED).getTime() + 60 * HOUR_MS);
  const indicator = getSlaIndicator(report, now);

  assert.equal(indicator.state, 'overdue');
  assert.equal(indicator.hoursRemaining, -12);
  assert.equal(indicator.shortLabel, 'Overdue');
  assert.match(indicator.label, /^Overdue by /);
});

test('getSlaIndicator reports met when resolved within SLA', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'Resolved',
    updatedAt: '2026-12-19T10:00:00.000Z',
  };
  const indicator = getSlaIndicator(report, new Date('2026-12-25T00:00:00Z'));

  assert.equal(indicator.state, 'met');
  assert.equal(indicator.shortLabel, 'SLA met');
  assert.equal(indicator.label, 'Resolved within 48h SLA');
});

test('getSlaIndicator reports breached when resolved after SLA', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'Resolved',
    updatedAt: '2026-12-23T10:00:00.000Z',
  };
  const indicator = getSlaIndicator(report, new Date('2026-12-25T00:00:00Z'));

  assert.equal(indicator.state, 'breached');
  assert.equal(indicator.shortLabel, 'SLA breached');
  assert.match(indicator.label, /^Resolved 3d past SLA$/);
});

test('getSlaIndicator prefers status history timestamp for closing status', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'Resolved',
    updatedAt: '2026-12-30T00:00:00.000Z', // later unrelated update
    statusHistory: [
      {
        previousStatus: 'In Progress',
        newStatus: 'Resolved',
        changedAt: '2026-12-19T10:00:00.000Z',
      },
    ],
  };
  const indicator = getSlaIndicator(report, new Date('2026-12-31T00:00:00Z'));

  assert.equal(indicator.state, 'met');
});

test('getSlaIndicator treats rejected reports as closed', () => {
  const report = {
    slaHours: 48,
    createdAt: CREATED,
    status: 'Rejected',
    updatedAt: '2026-12-19T10:00:00.000Z',
  };
  const indicator = getSlaIndicator(report, new Date('2026-12-25T00:00:00Z'));

  assert.equal(indicator.state, 'closed');
  assert.equal(indicator.shortLabel, 'Closed');
  assert.equal(indicator.label, 'Closed');
});

test('formatSlaDuration formats minutes, hours, and days', () => {
  assert.equal(formatSlaDuration(45 * 60 * 1000), '45m');
  assert.equal(formatSlaDuration(6 * HOUR_MS), '6h');
  assert.equal(formatSlaDuration(52 * HOUR_MS), '2d 4h');
  assert.equal(formatSlaDuration(72 * HOUR_MS), '3d');
});

test('formatSlaDueDate returns empty string for invalid input', () => {
  assert.equal(formatSlaDueDate('nope'), '');
  assert.equal(formatSlaDueDate(null), '');
  assert.notEqual(formatSlaDueDate('2026-12-20T10:00:00Z'), '');
});
