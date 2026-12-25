const dns = require('dns').promises;
const net = require('net');
const { ENV } = require('../config/env');

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
]);

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, octet) => ((acc << 8) | Number(octet)) >>> 0, 0);
}

function inCidr4(ipInt, base, maskBits) {
  const baseInt = ipv4ToInt(base);
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * CGNAT, multicast, or cloud metadata ranges.
 */
function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  let normalized = ip.trim().toLowerCase();

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    normalized = normalized.slice(7);
  }

  const version = net.isIP(normalized);
  if (version === 4) {
    const ipInt = ipv4ToInt(normalized);
    return (
      inCidr4(ipInt, '0.0.0.0', 8) ||       // "this" network
      inCidr4(ipInt, '10.0.0.0', 8) ||      // RFC1918
      inCidr4(ipInt, '100.64.0.0', 10) ||   // CGNAT
      inCidr4(ipInt, '127.0.0.0', 8) ||     // Loopback
      inCidr4(ipInt, '169.254.0.0', 16) ||  // Link-local & cloud metadata
      inCidr4(ipInt, '172.16.0.0', 12) ||   // RFC1918
      inCidr4(ipInt, '192.0.0.0', 24) ||    // IETF protocol assignments
      inCidr4(ipInt, '192.0.2.0', 24) ||    // TEST-NET-1
      inCidr4(ipInt, '192.168.0.0', 16) ||  // RFC1918
      inCidr4(ipInt, '198.18.0.0', 15) ||   // Benchmarking
      inCidr4(ipInt, '198.51.100.0', 24) || // TEST-NET-2
      inCidr4(ipInt, '203.0.113.0', 24) ||  // TEST-NET-3
      inCidr4(ipInt, '224.0.0.0', 4) ||     // Multicast
      inCidr4(ipInt, '240.0.0.0', 4)        // Reserved / broadcast
    );
  }

  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    const firstHextet = parseInt(normalized.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

function isDomainAllowed(hostname, allowedDomains = []) {
  const list = allowedDomains.length > 0 ? allowedDomains : ENV.ALLOWED_JOB_DOMAINS;
  if (!list || list.length === 0) return true;
  const host = hostname.toLowerCase();
  return list.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * Synchronous validation of external URLs (protocol, credentials, hostname, literal IPs, domain allowlist).
 */
function validateExternalUrl(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('URL must be a non-empty string.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error('URL hostname is missing.');
  }
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error('Navigation to local or internal hostnames is blocked.');
  }

  // Strip IPv6 brackets if present
  const bareHost = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  if (net.isIP(bareHost) && isPrivateOrReservedIp(bareHost)) {
    throw new Error('Navigation to private or reserved IP ranges is blocked.');
  }

  if (!isDomainAllowed(hostname, options.allowedDomains)) {
    throw new Error(`Domain "${hostname}" is not in the allowed job portal domain list.`);
  }

  return parsed.toString();
}

/**
 * Asynchronous SSRF guard before Playwright/fetch navigation: validates syntax + resolves DNS
 * and rejects any hostname that resolves to private/loopback/link-local IPs.
 */
async function assertSafeNavigationUrl(rawUrl, options = {}) {
  const safeUrl = validateExternalUrl(rawUrl, options);
  const parsed = new URL(safeUrl);
  const bareHost = parsed.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error('Target IP is private or reserved.');
    }
    return safeUrl;
  }

  const records = await dns.lookup(bareHost, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Target hostname resolves to a blocked private or internal IP.');
    }
  }
  return safeUrl;
}

module.exports = {
  isPrivateOrReservedIp,
  validateExternalUrl,
  assertSafeNavigationUrl,
  isDomainAllowed,
};
