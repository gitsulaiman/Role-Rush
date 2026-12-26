const dns = require('dns');
const validator = require('validator');

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'yopmail.com',
  'yopmail.fr',
  '10minutemail.com',
  '10minutemail.net',
  'throwawaymail.com',
  'trashmail.com',
  'trashmail.net',
  'fakeinbox.com',
  'dispostable.com',
  'getnada.com',
  'nada.email',
  'maildrop.cc',
  'sharklasers.com',
  'grr.la',
  'mintemail.com',
  'mohmal.com',
  'emailondeck.com',
  'burnermail.io',
  'mailnesia.com',
  'spambog.com',
  'discard.email',
]);

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isDisposableDomain(domain) {
  const clean = String(domain || '').toLowerCase().trim();
  if (!clean) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(clean)) return true;
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (clean.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/**
 * Validates strict RFC email formatting, requires a valid TLD (>= 2 chars),
 * rejects internal spaces, and blocks disposable/temporary domains.
 */
function validateStrictEmail(rawEmail) {
  const rawStr = String(rawEmail || '').trim();
  if (!rawStr) {
    return { valid: false, email: '', reason: 'Email address is required.' };
  }
  if (/\s/.test(rawStr)) {
    return { valid: false, email: '', reason: 'Email address cannot contain spaces.' };
  }
  const normalized = normalizeEmail(rawStr);
  if (
    normalized.length > 254 ||
    !validator.isEmail(normalized, {
      allow_utf8_local_part: false,
      require_tld: true,
      allow_ip_domain: false,
    })
  ) {
    return { valid: false, email: normalized, reason: 'Please enter a valid email address with a domain (e.g. name@domain.com).' };
  }

  const domain = normalized.split('@')[1] || '';
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) || domain.includes('..')) {
    return { valid: false, email: normalized, reason: 'Email domain is invalid or missing a top-level domain.' };
  }

  if (isDisposableDomain(domain)) {
    return {
      valid: false,
      email: normalized,
      reason: 'Disposable or temporary email addresses are not allowed. Please use a permanent email.',
    };
  }

  return { valid: true, email: normalized, domain };
}

/**
 * Verifies DNS MX records for the given domain within a strict timeout (default 2s).
 * Rejects definite NXDOMAIN / ENODATA / empty MX lists; allows transient network/DNS timeouts to avoid false blocks.
 */
async function verifyEmailMxRecord(domain, timeoutMs = 2000) {
  if (!domain) {
    return { valid: false, reason: 'Email domain is missing.' };
  }
  if (process.env.NODE_ENV === 'test' && process.env.FORCE_MX_CHECK !== 'true') {
    return { valid: true, skippedInTest: true };
  }

  let timer = null;
  try {
    const records = await Promise.race([
      dns.promises.resolveMx(domain),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error('DNS MX lookup timed out.');
          err.code = 'ETIMEOUT';
          reject(err);
        }, timeoutMs);
      }),
    ]);
    if (!Array.isArray(records) || records.length === 0) {
      return {
        valid: false,
        reason: 'This email domain does not appear to accept emails (no MX records found).',
      };
    }
    return { valid: true, recordsCount: records.length };
  } catch (err) {
    if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA' || err?.code === 'ENONAME') {
      return {
        valid: false,
        reason: 'This email domain does not exist or cannot receive emails (no MX records found).',
      };
    }
    // Fail open on transient EAI_AGAIN / ETIMEOUT / offline sandbox DNS issues
    return { valid: true, skippedOnDnsError: err?.code || 'DNS_UNAVAILABLE' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

module.exports = {
  DISPOSABLE_EMAIL_DOMAINS,
  normalizeEmail,
  isDisposableDomain,
  validateStrictEmail,
  verifyEmailMxRecord,
};
