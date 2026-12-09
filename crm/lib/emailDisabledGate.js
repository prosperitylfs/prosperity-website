// Single kill-switch for both email integrations (Gmail/Prosperity and
// Microsoft Graph/Insurance Lady) -- set CRM_EMAIL_DISABLED=true on Render
// to disconnect outgoing sends, inbound reply sync, and the OAuth
// (re)authorization flows for both, without touching any stored CRM data
// (contacts, policies, email/communication history) or Twilio/SMS, which
// this module has no awareness of at all.
//
// Checked at the lowest-level choke point each provider already funnels
// every call through -- lib/gmailSend.js's authedClient() (used by every
// Gmail send) and lib/msGraphAuth.js's buildConfidentialClient() (used by
// Microsoft's /auth, /callback, AND every send) -- plus routes/email.js's
// own /auth, /callback and local authedClient() (Gmail's OAuth setup and
// reply-sync live there, outside gmailSend.js). That is every code path in
// this codebase that can originate, renew, or use an email credential.

function isEmailDisabled() {
  return String(process.env.CRM_EMAIL_DISABLED || '').trim().toLowerCase() === 'true';
}

function emailDisabledError() {
  const err = new Error('Email integrations have been disconnected for this CRM. Set CRM_EMAIL_DISABLED=false and redeploy to re-enable.');
  err.status = 503;
  return err;
}

module.exports = { isEmailDisabled, emailDisabledError };
