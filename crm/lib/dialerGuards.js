// Small, independently-testable guards used by the Phase 1 outbound dialer
// (crm/routes/calls.js POST /outbound). Pulled out of the route so both can
// be unit-tested directly against a real database without going anywhere
// near Twilio credentials or the network.

const DUPLICATE_CALL_WINDOW_MS = 5000;

// Rejects a second /outbound request for the SAME destination number while
// one just placed is still fresh (status still 'initiated') -- covers an
// accidental double-click on the dialer's Call button without creating a
// duplicate comm_calls row or placing a second Twilio call.
function recentDuplicateCall(db, toPhone, windowMs = DUPLICATE_CALL_WINDOW_MS) {
  const cutoff = new Date(Date.now() - windowMs).toISOString();
  return db.prepare(`
    SELECT id FROM comm_calls
    WHERE to_number = ? AND status = 'initiated' AND started_at >= ?
    ORDER BY started_at DESC LIMIT 1
  `).get(toPhone, cutoff);
}

// Only auto-associates a manually-dialed number with an EXISTING contact
// when it resolves to EXACTLY one contact. An ambiguous match (zero or 2+
// contacts sharing this number) returns null rather than guessing -- never
// auto-creates a new contact either way.
function findUnambiguousContactMatch(db, e164, formatted) {
  const matches = db.prepare(
    'SELECT * FROM contacts WHERE phone_e164 = ? OR phone = ? OR alt_phone = ?'
  ).all(e164, formatted, formatted);
  return matches.length === 1 ? matches[0] : null;
}

module.exports = { recentDuplicateCall, findUnambiguousContactMatch, DUPLICATE_CALL_WINDOW_MS };
