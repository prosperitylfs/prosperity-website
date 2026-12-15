// Tests for functions/_middleware.js -- the site-wide maintenance-mode
// gate. Confirms the specific failure mode that broke production (a
// _redirects-based catch-all that looped) can't recur here: this gate
// never touches _redirects or static-asset resolution at all, it just
// returns a Response or calls next().

import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../_middleware.js';

function fakeContext(url, env) {
  let nextCalled = false;
  const context = {
    request: new Request(url),
    env,
    next: async () => { nextCalled = true; return new Response('normal site content'); },
  };
  return { context, wasNextCalled: () => nextCalled };
}

test('MAINTENANCE_MODE unset: calls next() immediately for any path, never touches the response', async () => {
  const { context, wasNextCalled } = fakeContext('https://prosperitylfs.com/', {});
  const res = await onRequest(context);
  assert.ok(wasNextCalled());
  assert.equal(await res.text(), 'normal site content');
});

test('MAINTENANCE_MODE=true: homepage gets the 200 HTML maintenance page', async () => {
  const { context, wasNextCalled } = fakeContext('https://prosperitylfs.com/', { MAINTENANCE_MODE: 'true' });
  const res = await onRequest(context);
  assert.equal(wasNextCalled(), false);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
  const body = await res.text();
  assert.match(body, /We're Enhancing Your Online Experience/);
});

test('MAINTENANCE_MODE=true: the Cal.com short-links (/review, /policyreview) also get the maintenance page, never reach _redirects', async () => {
  for (const path of ['/review', '/policyreview', '/book', '/life-insurance-qualifier.html']) {
    const { context, wasNextCalled } = fakeContext(`https://prosperitylfs.com${path}`, { MAINTENANCE_MODE: 'true' });
    const res = await onRequest(context);
    assert.equal(wasNextCalled(), false, `${path} must not fall through to next()`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Enhancing Your Online Experience/);
  }
});

test('MAINTENANCE_MODE=true: the three CRM-relay API routes get a JSON 503, not the HTML page', async () => {
  for (const path of ['/submit-lead', '/retirement-intake-submit', '/send-guide']) {
    const { context, wasNextCalled } = fakeContext(`https://prosperitylfs.com${path}`, { MAINTENANCE_MODE: 'true' });
    const res = await onRequest(context);
    assert.equal(wasNextCalled(), false);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /maintenance/i);
  }
});

test('MAINTENANCE_MODE=true: the maintenance page\'s own logo path still falls through to next() (static asset serving)', async () => {
  const { context, wasNextCalled } = fakeContext(
    'https://prosperitylfs.com/assets/images/Prosperitylfs%20logo.png',
    { MAINTENANCE_MODE: 'true' }
  );
  await onRequest(context);
  assert.ok(wasNextCalled(), 'the logo asset must still be served normally, not replaced by the maintenance page');
});

test('MAINTENANCE_MODE=true: every Privacy Policy / Terms & Conditions URL variant stays reachable (GoHighLevel/SMS compliance)', async () => {
  const legalPaths = [
    '/privacy-policy', '/privacy-policy.html', '/privacy-policy/',
    '/privacy', '/privacy.html', '/privacy/',
    '/terms-and-conditions', '/terms-and-conditions.html', '/terms-and-conditions/',
    '/terms', '/terms.html', '/terms/',
  ];
  for (const path of legalPaths) {
    const { context, wasNextCalled } = fakeContext(`https://prosperitylfs.com${path}`, { MAINTENANCE_MODE: 'true' });
    await onRequest(context);
    assert.ok(wasNextCalled(), `${path} must fall through to next() (not be blocked) during maintenance`);
  }
});

test('MAINTENANCE_MODE=true: a path that merely starts with "privacy"/"terms" is NOT exempted (no accidental over-matching)', async () => {
  for (const path of ['/privacy-policy-old-version', '/terms-of-service-draft', '/privacyxyz']) {
    const { context, wasNextCalled } = fakeContext(`https://prosperitylfs.com${path}`, { MAINTENANCE_MODE: 'true' });
    await onRequest(context);
    assert.equal(wasNextCalled(), false, `${path} must still be blocked -- it is not an actual legal page`);
  }
});
