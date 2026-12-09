// Tests for the CRM_EMAIL_DISABLED kill switch (crm/lib/emailDisabledGate.js)
// as seen through crm/routes/email.js's own HTTP surface -- /auth and
// /callback (Gmail OAuth setup) and /sync (inbound reply import) each check
// it directly (they don't go through lib/gmailSend.js's authedClient), so
// they need their own coverage here; /send is already covered via
// lib/gmailSend.js's own gate (see test/gmailSend.test.js).

const test = require('node:test');
const { before, after } = test;
const assert = require('node:assert/strict');
const express = require('express');

const savedEnv = { DB_PATH: process.env.DB_PATH, CRM_EMAIL_DISABLED: process.env.CRM_EMAIL_DISABLED };
process.env.DB_PATH = ':memory:';
delete process.env.CRM_EMAIL_DISABLED;

const db = require('../db/database');
const emailRouter = require('../routes/email');

let server, baseUrl;

before(() => {
  const app = express();
  app.use(express.json());
  app.use('/api/email', emailRouter);
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}/api/email`;
});

after(() => {
  server.close();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test.beforeEach(() => { delete process.env.CRM_EMAIL_DISABLED; });

test('GET /api/email/auth returns 503 "disconnected" when CRM_EMAIL_DISABLED=true, before checking any Gmail env var', async () => {
  process.env.CRM_EMAIL_DISABLED = 'true';
  const res = await fetch(`${baseUrl}/auth`, { redirect: 'manual' });
  assert.equal(res.status, 503);
  const text = await res.text();
  assert.match(text, /disconnected/i);
});

test('GET /api/email/callback returns 503 "disconnected" when CRM_EMAIL_DISABLED=true, even with a code present', async () => {
  process.env.CRM_EMAIL_DISABLED = 'true';
  const res = await fetch(`${baseUrl}/callback?code=some-fake-code`);
  assert.equal(res.status, 503);
  const text = await res.text();
  assert.match(text, /disconnected/i);
});

test('POST /api/email/sync returns an error mentioning "disconnected" when CRM_EMAIL_DISABLED=true, for a contact with an email on file', async () => {
  const contactId = db.prepare(
    `INSERT INTO contacts (first_name, last_name, email) VALUES ('Sync', 'Test', 'sync-test@example.com')`
  ).run().lastInsertRowid;

  process.env.CRM_EMAIL_DISABLED = 'true';
  const res = await fetch(`${baseUrl}/sync`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact_id: contactId }),
  });
  const body = await res.json();
  assert.match(body.error, /disconnected/i);
});

test('GET /api/email/status still works while disabled (read-only, not gated)', async () => {
  process.env.CRM_EMAIL_DISABLED = 'true';
  const res = await fetch(`${baseUrl}/status`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.configured, 'boolean');
});
