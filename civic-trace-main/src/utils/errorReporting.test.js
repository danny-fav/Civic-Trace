import test from 'node:test';
import assert from 'node:assert/strict';
import { initErrorTracking, sentryLoaderUrl } from './errorReporting.js';

const VALID_DSN = 'https://abc123publickey@o4507.ingest.sentry.io/4507999';

test('sentryLoaderUrl builds a loader URL from a valid Sentry SaaS DSN', () => {
  assert.equal(
    sentryLoaderUrl(VALID_DSN),
    'https://js.sentry-cdn.com/abc123publickey.min.js',
  );
  assert.equal(
    sentryLoaderUrl('https://key@o1.ingest.us.sentry.io/1'),
    'https://js.sentry-cdn.com/key.min.js',
  );
});

test('sentryLoaderUrl rejects missing, malformed, insecure, and non-Sentry DSNs', () => {
  assert.equal(sentryLoaderUrl(''), null);
  assert.equal(sentryLoaderUrl(null), null);
  assert.equal(sentryLoaderUrl(undefined), null);
  assert.equal(sentryLoaderUrl('not a url'), null);
  assert.equal(sentryLoaderUrl('http://key@sentry.io/1'), null);
  assert.equal(sentryLoaderUrl('https://sentry.io/1'), null);
  assert.equal(sentryLoaderUrl('https://key@example.com/1'), null);
  assert.equal(sentryLoaderUrl('https://key@sentry.io/'), null);
});

function createFakes() {
  const appended = [];
  const doc = {
    head: { appendChild: (node) => appended.push(node) },
    createElement: (tag) => ({ tag, appendChild: () => {} }),
  };
  const win = {};
  return { appended, doc, win };
}

test('initErrorTracking is a no-op without a valid DSN', () => {
  const { appended, doc, win } = createFakes();
  assert.equal(initErrorTracking({ dsn: '', doc, win }), false);
  assert.equal(initErrorTracking({ dsn: 'http://key@sentry.io/1', doc, win }), false);
  assert.equal(appended.length, 0);
  assert.equal(win.__civictraceErrorTrackingLoaded, undefined);
});

test('initErrorTracking loads the script and initializes Sentry with privacy defaults', () => {
  const { appended, doc, win } = createFakes();
  assert.equal(
    initErrorTracking({
      dsn: VALID_DSN,
      environment: 'production',
      release: 'civictrace@1.2.3',
      tracesSampleRate: 2,
      doc,
      win,
    }),
    true,
  );
  assert.equal(appended.length, 1);
  const script = appended[0];
  assert.equal(script.src, 'https://js.sentry-cdn.com/abc123publickey.min.js');
  assert.equal(script.crossOrigin, 'anonymous');
  assert.equal(script.async, true);

  let initOptions = null;
  win.Sentry = {
    init: (options) => {
      initOptions = options;
    },
    onLoad: (callback) => callback(),
  };
  script.onload();
  assert.deepEqual(initOptions, {
    dsn: VALID_DSN,
    environment: 'production',
    release: 'civictrace@1.2.3',
    tracesSampleRate: 1,
    sendDefaultPii: false,
  });
});

test('initErrorTracking only schedules the loader once', () => {
  const { appended, doc, win } = createFakes();
  assert.equal(initErrorTracking({ dsn: VALID_DSN, doc, win }), true);
  assert.equal(initErrorTracking({ dsn: VALID_DSN, doc, win }), true);
  assert.equal(appended.length, 1);
});

test('initErrorTracking tolerates missing Sentry global and clamps negative sample rate', () => {
  const { appended, doc, win } = createFakes();
  assert.equal(
    initErrorTracking({ dsn: VALID_DSN, tracesSampleRate: -1, doc, win }),
    true,
  );
  assert.doesNotThrow(() => appended[0].onload());

  const second = createFakes();
  let options = null;
  second.win.Sentry = {
    init: (value) => {
      options = value;
    },
  };
  initErrorTracking({ dsn: VALID_DSN, tracesSampleRate: -1, doc: second.doc, win: second.win });
  second.appended[0].onload();
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.sendDefaultPii, false);
});

test('initErrorTracking returns false when DOM APIs are unavailable', () => {
  assert.equal(initErrorTracking({ dsn: VALID_DSN, doc: null, win: {} }), false);
  assert.equal(initErrorTracking({ dsn: VALID_DSN, doc: {}, win: null }), false);
});
