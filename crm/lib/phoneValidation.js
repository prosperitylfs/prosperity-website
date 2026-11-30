// Phase 1 outbound dialer (manual number entry) — restricted to standard
// 10-digit US/NANP numbers to limit toll-fraud exposure on an endpoint that
// no longer requires an existing CRM contact. International dialing is
// explicitly out of scope for this checkpoint, not just unimplemented.
//
// Accepts common real-world input shapes: plain 10 digits, a leading
// country code 1, or any punctuation a user might type/paste
// ("(414) 555-0100", "414-555-0100", "+1 414 555 0100", etc.) — anything
// that isn't a plausible US number is rejected outright rather than passed
// through to Twilio.

function normalizeUsPhoneToE164(input) {
  const digits = String(input || '').replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;

  if (ten.length !== 10) {
    return { valid: false, reason: 'Enter a 10-digit U.S. phone number.' };
  }

  // Classic NANP sanity check: area code and exchange code each must start
  // with a digit 2-9 (an actual carrier would reject anything else too —
  // this just fails fast and locally).
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) {
    return { valid: false, reason: 'That doesn\'t look like a valid U.S. phone number.' };
  }

  return {
    valid: true,
    e164: '+1' + ten,
    formatted: `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`,
  };
}

module.exports = { normalizeUsPhoneToE164 };
