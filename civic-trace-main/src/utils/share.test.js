import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportShareUrl,
  buildShareText,
  buildWhatsAppShareUrl,
  buildXShareUrl,
  copyToClipboard,
  normalizeShareOrigin,
} from './share.js';

test('normalizeShareOrigin strips trailing slashes', () => {
  assert.equal(normalizeShareOrigin('https://civictrace.ng/'), 'https://civictrace.ng');
  assert.equal(normalizeShareOrigin('https://civictrace.ng///'), 'https://civictrace.ng');
  assert.equal(normalizeShareOrigin(null), '');
  assert.equal(normalizeShareOrigin('  '), '');
});

test('buildReportShareUrl builds absolute and relative report URLs', () => {
  assert.equal(buildReportShareUrl(42, 'https://civictrace.ng/'), 'https://civictrace.ng/reports/42');
  assert.equal(buildReportShareUrl(42), '/reports/42');
  assert.equal(buildReportShareUrl('a/b', 'https://x.test'), 'https://x.test/reports/a%2Fb');
});

test('buildShareText combines title and URL and tolerates blanks', () => {
  assert.equal(buildShareText('Broken road', 'https://c.test/reports/1'), 'Broken road — https://c.test/reports/1');
  assert.equal(buildShareText('', 'https://c.test/reports/1'), 'https://c.test/reports/1');
  assert.equal(buildShareText('Broken road', ''), 'Broken road');
  assert.equal(buildShareText(null, null), '');
});

test('buildWhatsAppShareUrl encodes title and URL', () => {
  const url = buildWhatsAppShareUrl('https://c.test/reports/1', 'Pothole & drain');
  assert.ok(url.startsWith('https://wa.me/?text='));
  const text = decodeURIComponent(url.split('text=')[1]);
  assert.equal(text, 'Pothole & drain — https://c.test/reports/1');
});

test('buildXShareUrl encodes text and url parameters', () => {
  const url = buildXShareUrl('https://c.test/reports/1', 'Pothole & drain');
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://x.com/intent/post');
  assert.equal(parsed.searchParams.get('text'), 'Pothole & drain');
  assert.equal(parsed.searchParams.get('url'), 'https://c.test/reports/1');

  const withoutTitle = new URL(buildXShareUrl('https://c.test/reports/1', '   '));
  assert.equal(withoutTitle.searchParams.has('text'), false);
  assert.equal(withoutTitle.searchParams.get('url'), 'https://c.test/reports/1');
});

test('copyToClipboard prefers the async clipboard API', async () => {
  let copied = null;
  const result = await copyToClipboard('https://c.test/reports/1', {
    navigator: {
      clipboard: {
        writeText: async (value) => {
          copied = value;
        },
      },
    },
  });
  assert.equal(result, true);
  assert.equal(copied, 'https://c.test/reports/1');
});

test('copyToClipboard falls back to execCommand when clipboard rejects', async () => {
  let removed = false;
  const created = {
    value: '',
    style: {},
    setAttribute() {},
    select() {},
  };
  const doc = {
    body: {
      appendChild() {},
      removeChild() {
        removed = true;
      },
    },
    createElement() {
      return created;
    },
    execCommand(command) {
      return command === 'copy';
    },
  };
  const result = await copyToClipboard('hello', {
    navigator: {
      clipboard: {
        writeText: async () => {
          throw new Error('denied');
        },
      },
    },
    document: doc,
  });
  assert.equal(result, true);
  assert.equal(created.value, 'hello');
  assert.equal(removed, true);
});

test('copyToClipboard returns false for empty or unavailable environments', async () => {
  assert.equal(await copyToClipboard(''), false);
  assert.equal(await copyToClipboard('hello', { navigator: {}, document: null }), false);
});
