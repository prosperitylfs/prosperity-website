// Shared kill switch for every Pages Function that relays visitor-submitted
// data to the CRM (submit-lead.js, retirement-intake-submit.js,
// send-guide.js). Set MAINTENANCE_MODE=true as a Cloudflare Pages
// environment variable to refuse every one of these before any CRM or
// email work happens -- this is checked independently of _redirects, so a
// direct POST to one of these endpoints (bypassing the UI, which
// _redirects already shadows) is refused too, not just hidden.
//
// Filename is prefixed with "_" so Cloudflare Pages never treats this as a
// routable endpoint itself (same convention as _middleware.js) -- it's a
// plain shared module, imported by the three functions above.
export function maintenanceBlocked(env) {
  return String(env.MAINTENANCE_MODE || '').trim().toLowerCase() === 'true';
}

export function maintenanceResponse() {
  return new Response(
    JSON.stringify({ error: 'This site is temporarily under maintenance. Please call or email us directly.' }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  );
}
