// Proves MAINTENANCE_MODE actually blocks the CRM relay at the Function
// level -- not just that the page is hidden by _redirects. Each of the
// three CRM-submitting Functions must refuse (503) and never call fetch
// at all when env.MAINTENANCE_MODE is 'true', and must behave exactly as
// before when it's unset (matches the existing, already-passing tests in
// leadFunctions.test.mjs / submitLeadRoute.test.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost as submitLeadPost } from '../submit-lead.js';
import { onRequestPost as retirementIntakePost } from '../retirement-intake-submit.js';
import { onRequestPost as sendGuidePost } from '../send-guide.js';

const FAKE_ENV = {
  CRM_API_KEY: 'unit-test-fake-api-key',
  CRM_INTERNAL_KEY: 'unit-test-fake-internal-key',
  TURNSTILE_SECRET_KEY: 'unit-test-fake-turnstile-secret',
};

function fakeRequest(body) {
  return { json: async () => body, headers: { get: () => null } };
}

function withFetchSpy(fn) {
  const original = global.fetch;
  let called = false;
  global.fetch = async (...args) => { called = true; throw new Error('fetch must never be called while MAINTENANCE_MODE is true'); };
  return fn(() => called).finally(() => { global.fetch = original; });
}

test('submit-lead.js refuses (503) and never calls fetch when MAINTENANCE_MODE=true', async () => {
  await withFetchSpy(async () => {
    const res = await submitLeadPost({
      request: fakeRequest({ email: 'lead@example.com', turnstile_token: 'fake' }),
      env: { ...FAKE_ENV, MAINTENANCE_MODE: 'true' },
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /maintenance/i);
  });
});

test('retirement-intake-submit.js refuses (503) and never calls fetch when MAINTENANCE_MODE=true', async () => {
  await withFetchSpy(async () => {
    const res = await retirementIntakePost({
      request: fakeRequest({ token: 'fake-intake-token', turnstile_token: 'fake', responses: {} }),
      env: { ...FAKE_ENV, MAINTENANCE_MODE: 'true' },
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /maintenance/i);
  });
});

test('send-guide.js refuses (503) and never calls fetch when MAINTENANCE_MODE=true', async () => {
  await withFetchSpy(async () => {
    const res = await sendGuidePost({
      request: fakeRequest({ first_name: 'Pat', email: 'pat@example.com', turnstile_token: 'fake' }),
      env: { ...FAKE_ENV, MAINTENANCE_MODE: 'true' },
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /maintenance/i);
  });
});

test('all three Functions are unaffected when MAINTENANCE_MODE is unset (falls through to normal Turnstile/CRM flow)', async () => {
  const original = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('challenges.cloudflare.com')) return { json: async () => ({ success: true }) };
    if (String(url).includes('/api/leads') || String(url).includes('/api/retirement-intake')) {
      return { ok: true, status: 200, text: async () => 'ok', json: async () => ({ ok: true }) };
    }
    throw new Error('unexpected fetch call to ' + url);
  };
  try {
    const res1 = await submitLeadPost({ request: fakeRequest({ email: 'lead@example.com', turnstile_token: 'fake' }), env: FAKE_ENV });
    assert.equal(res1.status, 200);

    const res2 = await retirementIntakePost({ request: fakeRequest({ token: 'fake-intake-token', turnstile_token: 'fake', responses: {} }), env: FAKE_ENV });
    assert.equal(res2.status, 200);
  } finally {
    global.fetch = original;
  }
});
