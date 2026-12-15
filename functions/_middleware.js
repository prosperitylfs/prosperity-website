// Site-wide maintenance mode -- runs BEFORE any static asset, _redirects
// rule, or other Function on every request to this Pages project (Cloudflare
// Pages Functions middleware convention: filename "_middleware.js" at the
// functions/ root). This replaces an earlier _redirects-based attempt
// (a `/* /maintenance.html 200` catch-all) that caused a real production
// redirect loop: Cloudflare Pages 308-redirects a `.html`-named rewrite
// target to its extension-less canonical path, and since that canonical
// path ALSO matched the same universal `/*` rule, it looped. Middleware
// has no such interaction with _redirects or clean-URL canonicalization --
// it returns a Response directly and never touches either.
//
// When MAINTENANCE_MODE=true (a Cloudflare Pages environment variable):
//   - The three CRM-relay API routes (submit-lead, retirement-intake-submit,
//     send-guide) get a plain JSON 503 -- this is DEFENSE IN DEPTH only;
//     each of those Functions already independently refuses via its own
//     _maintenanceGate.js check before doing any CRM/Turnstile/email work,
//     so the CRM is protected even if this middleware were ever bypassed.
//   - The maintenance page's own logo is exempted so it still loads via
//     the normal static-asset path.
//   - Every other request (every page, including /review and /policyreview,
//     which would otherwise redirect straight to a live Cal.com booking
//     page) gets the maintenance page instead.
// When MAINTENANCE_MODE is unset, next() is called immediately and nothing
// about this site's behavior changes.

import { maintenanceBlocked, maintenanceResponse } from './_maintenanceGate.js';

const MAINTENANCE_LOGO_PATH = '/assets/images/Prosperitylfs logo.png';
const API_PATHS = new Set(['/submit-lead', '/retirement-intake-submit', '/send-guide']);

// Privacy Policy and Terms & Conditions must stay publicly reachable during
// maintenance -- they're referenced by GoHighLevel questionnaires, consent
// forms, and SMS compliance language, independent of whatever else on the
// site is temporarily down. Matches every variant actually linked from this
// site (confirmed via `grep -rhoE 'href="[^"]*(privacy|terms)[^"]*"'` across
// every .html file): the canonical /privacy-policy and /terms-and-conditions
// (with or without .html), the older bare /privacy and /terms files, and the
// /privacy/ + /terms/ meta-refresh stubs that forward to the canonical page
// (which must itself be exempted too, or the stub would load only to redirect
// into a blocked page). Trailing slash optional on every form.
const LEGAL_PAGE_PATTERN = /^\/(privacy(-policy)?|terms(-and-conditions)?)(\.html)?\/?$/i;

const MAINTENANCE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>We're Enhancing Your Online Experience — Prosperity Life &amp; Financial Solutions</title>
<style>
  :root {
    /* Extracted directly from assets/images/Prosperitylfs logo.png */
    --navy: #001c50;
    --navy-dark: #001439;
    --gold: #c79717;
    --gold-dark: #8f6c10;
    --text: #151414;
    --white: #ffffff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px 16px;
    background: var(--white);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
    color: var(--text);
  }
  .card {
    width: 100%;
    max-width: 560px;
    background: var(--white);
    border: 1px solid #ececec;
    border-radius: 16px;
    border-top: 5px solid var(--gold);
    box-shadow: 0 12px 40px rgba(0, 28, 80, 0.12);
    padding: 44px 36px 36px;
    text-align: center;
  }
  .logo { max-width: 220px; height: auto; margin: 0 auto 28px; display: block; }
  h1 {
    font-size: 1.5rem;
    line-height: 1.3;
    color: var(--navy);
    margin: 0 0 18px;
  }
  p { font-size: 1.02rem; line-height: 1.6; margin: 0 0 16px; }
  .cta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    justify-content: center;
    margin-top: 28px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 13px 24px;
    border-radius: 999px;
    font-weight: 600;
    text-decoration: none;
    font-size: 0.98rem;
  }
  .btn-call { background: var(--gold); color: var(--navy-dark); }
  .btn-call:hover { background: var(--gold-dark); }
  .btn-email { background: var(--navy); color: var(--white); }
  .btn-email:hover { background: var(--navy-dark); }
  .tagline { margin-top: 26px; font-size: 0.85rem; color: #5b5858; }
</style>
</head>
<body>
  <div class="card">
    <img class="logo" src="/assets/images/Prosperitylfs%20logo.png" alt="Prosperity Life &amp; Financial Solutions" onerror="this.style.display='none'">
    <h1>We're Enhancing Your Online Experience</h1>
    <p>Our website is currently being updated to better serve you. We remain open for business and available to assist you with your life insurance and retirement planning needs.</p>
    <p>Please contact us directly for assistance or to schedule a consultation.</p>
    <div class="cta-row">
      <a class="btn btn-call" href="tel:+14144411177">Call (414) 441-1177</a>
      <a class="btn btn-email" href="mailto:loretta@prosperitylfs.com">Email Us</a>
    </div>
    <p class="tagline">Prosperity Life &amp; Financial Solutions &mdash; Safe Money &amp; Protection Strategies for Retirement</p>
  </div>
</body>
</html>`;

export async function onRequest(context) {
  const { request, env, next } = context;

  if (!maintenanceBlocked(env)) return next();

  const pathname = decodeURIComponent(new URL(request.url).pathname);

  if (pathname === MAINTENANCE_LOGO_PATH) return next();
  if (LEGAL_PAGE_PATTERN.test(pathname)) return next();
  if (API_PATHS.has(pathname)) return maintenanceResponse();

  return new Response(MAINTENANCE_HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
