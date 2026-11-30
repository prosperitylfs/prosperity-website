// Tests for the Phase 1 outbound dialer additions to POST /api/calls/outbound
// (crm/routes/calls.js): dialing a raw phone_number + explicit brand with no
// CRM contact_id, plus its two new guard helpers (crm/lib/dialerGuards.js)
// and phone normalization (crm/lib/phoneValidation.js).
//
// Twilio credentials/numbers are explicitly cleared for this file, same
// approach as crm/test/smsSendRoute.test.js: every HTTP-level test here
// deliberately stops at the last fail-closed gate BEFORE the route would
// ever call client.calls.create() -- so no test in this file makes any
// network request to Twilio or could place a real call. The two new guard
// functions (duplicate-call debounce, ambiguous-contact-match avoidance) are
// instead unit-tested directly against the database, independent of HTTP
// and Twilio entirely, since that's where the actual new logic risk is.

const test = require('node:test');
const { before, after } = test;
const assert = require('node:assert/strict');
const express = require('express');

const savedEnv = {
  DB_PATH: process.env.DB_PATH,
  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
  TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
  TWILIO_FROM_NUMBER_PROSPERITY: process.env.TWILIO_FROM_NUMBER_PROSPERITY,
  TWILIO_FROM_NUMBER_INSURANCE_LADY: process.env.TWILIO_FROM_NUMBER_INSURANCE_LADY,
  AGENT_PHONE_NUMBER: process.env.AGENT_PHONE_NUMBER,
  CRM_PUBLIC_URL: process.env.CRM_PUBLIC_URL,
};
process.env.DB_PATH = ':memory:';
for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER',
  'TWILIO_FROM_NUMBER_PROSPERITY', 'TWILIO_FROM_NUMBER_INSURANCE_LADY',
  'AGENT_PHONE_NUMBER', 'CRM_PUBLIC_URL']) {
  delete process.env[k];
}

const db = require('../db/database');
const { runMigrations: runBrandsMigrations } = require('../db/migrateBrands');
const callsRouter = require('../routes/calls');
const { normalizeUsPhoneToE164 } = require('../lib/phoneValidation');
const { recentDuplicateCall, findUnambiguousContactMatch } = require('../lib/dialerGuards');

let server, baseUrl;

before(() => {
  // contact_brands (queried by the existing contact-based call path for its
  // active-brand lookup) is created by this migration, not by
  // db/database.js's own self-healing schema -- matches production, which
  // already has it applied (crm/scripts/migrateProduction.js).
  runBrandsMigrations(db);

  const app = express();
  app.use(express.json());
  app.use('/api/calls', callsRouter);
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}/api/calls`;
});

after(() => {
  server.close();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

function insertContact({ first_name = 'Test', last_name = 'Contact', phone = null, phone_e164 = null, alt_phone = null } = {}) {
  return db.prepare(`
    INSERT INTO contacts (first_name, last_name, phone, phone_e164, alt_phone)
    VALUES (?, ?, ?, ?, ?)
  `).run(first_name, last_name, phone, phone_e164, alt_phone).lastInsertRowid;
}

async function outbound(body) {
  const res = await fetch(`${baseUrl}/outbound`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// ── Input validation (never reaches the DB or Twilio) ───────────────────

test('neither contact_id nor phone_number -> 400', async () => {
  const { status, body } = await outbound({});
  assert.equal(status, 400);
  assert.match(body.error, /contact_id or phone_number is required/);
});

test('manual phone_number with no brand -> 400', async () => {
  const { status, body } = await outbound({ phone_number: '4145550123' });
  assert.equal(status, 400);
  assert.match(body.error, /brand is required/);
});

test('manual phone_number too short -> 400, never reaches brand resolution', async () => {
  const { status, body } = await outbound({ phone_number: '123', brand: 'prosperity' });
  assert.equal(status, 400);
  assert.match(body.error, /10-digit/);
});

test('manual phone_number with invalid NANP area code -> 400', async () => {
  const { status, body } = await outbound({ phone_number: '1234567890', brand: 'prosperity' });
  assert.equal(status, 400);
  assert.match(body.error, /valid U\.S\. phone number/);
});

test('manual dial with unknown brand -> 503, fail-closed (never guesses a brand)', async () => {
  const { status, body } = await outbound({ phone_number: '4145550123', brand: 'not-a-real-brand' });
  assert.equal(status, 503);
  assert.match(body.error, /not a known brand/);
});

// ── Brand-aware caller ID gate reached correctly for a well-formed manual dial ──

test('manual dial, valid Prosperity number+brand, no TWILIO_FROM_NUMBER_PROSPERITY configured -> 503, reaches the caller-ID gate', async () => {
  const { status, body } = await outbound({ phone_number: '(414) 555-0123', brand: 'prosperity' });
  assert.equal(status, 503);
  assert.match(body.error, /Prosperity calling is not configured/);
  assert.match(body.error, /TWILIO_FROM_NUMBER_PROSPERITY/);
});

test('manual dial, valid Insurance Lady number+brand, no TWILIO_FROM_NUMBER_INSURANCE_LADY configured -> 503', async () => {
  const { status, body } = await outbound({ phone_number: '414-555-0123', brand: 'insurance-lady' });
  assert.equal(status, 503);
  assert.match(body.error, /Insurance Lady calling is not configured/);
});

// ── Existing contact-based call path stays exactly as it was ────────────

test('contact-based call: unknown contact_id -> 404 (unchanged)', async () => {
  const { status, body } = await outbound({ contact_id: 999999 });
  assert.equal(status, 404);
  assert.equal(body.error, 'Contact not found');
});

test('contact-based call: contact with no phone number -> 400 (unchanged)', async () => {
  const id = insertContact({});
  const { status, body } = await outbound({ contact_id: id });
  assert.equal(status, 400);
  assert.equal(body.error, 'Contact has no phone number');
});

test('contact-based call: legacy contact (no brand relationship), Twilio unconfigured -> same 503 as before this change', async () => {
  const id = insertContact({ phone_e164: '+14145550199' });
  const { status, body } = await outbound({ contact_id: id });
  assert.equal(status, 503);
  assert.match(body.error, /AGENT_PHONE_NUMBER and TWILIO_FROM_NUMBER/);
});

// ── New guard functions, unit-tested directly (no HTTP, no Twilio) ──────

test('findUnambiguousContactMatch: exactly one match -> returns it', () => {
  const id = insertContact({ first_name: 'Ann', phone_e164: '+14145550177' });
  const found = findUnambiguousContactMatch(db, '+14145550177', '(414) 555-0177');
  assert.equal(found.id, id);
});

test('findUnambiguousContactMatch: ambiguous (2+ contacts share the number) -> returns null, never guesses', () => {
  insertContact({ first_name: 'Bea', phone_e164: '+14145550188' });
  insertContact({ first_name: 'Cal', phone_e164: '+14145550188' });
  const found = findUnambiguousContactMatch(db, '+14145550188', '(414) 555-0188');
  assert.equal(found, null);
});

test('findUnambiguousContactMatch: no match -> returns null', () => {
  const found = findUnambiguousContactMatch(db, '+14145559999', '(414) 555-9999');
  assert.equal(found, null);
});

test('recentDuplicateCall: a just-initiated call to the same number blocks a second one', () => {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO comm_calls (to_number, direction, status, started_at) VALUES (?, 'outbound', 'initiated', ?)`)
    .run('+14145550155', now);
  assert.ok(recentDuplicateCall(db, '+14145550155'));
});

test('recentDuplicateCall: a completed call to the same number does NOT block a new one', () => {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO comm_calls (to_number, direction, status, started_at) VALUES (?, 'outbound', 'completed', ?)`)
    .run('+14145550166', now);
  assert.equal(recentDuplicateCall(db, '+14145550166'), undefined);
});

test('recentDuplicateCall: an old initiated call (outside the window) does NOT block a new one', () => {
  const old = new Date(Date.now() - 60_000).toISOString();
  db.prepare(`INSERT INTO comm_calls (to_number, direction, status, started_at) VALUES (?, 'outbound', 'initiated', ?)`)
    .run('+14145550144', old);
  assert.equal(recentDuplicateCall(db, '+14145550144'), undefined);
});

// ── Phone normalization edge cases ───────────────────────────────────────

test('normalizeUsPhoneToE164: accepts a leading country code 1', () => {
  const r = normalizeUsPhoneToE164('14145550123');
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+14145550123');
});

test('normalizeUsPhoneToE164: accepts punctuation from typing/pasting', () => {
  const r = normalizeUsPhoneToE164('(414) 555-0123');
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+14145550123');
});

test('normalizeUsPhoneToE164: rejects 11 digits not starting with 1', () => {
  const r = normalizeUsPhoneToE164('24145550123');
  assert.equal(r.valid, false);
});
