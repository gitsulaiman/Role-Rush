const crypto = require('crypto');
const { getRawEncryptionSecret } = require('../config/env');

const PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

/**
 * Derives a 32-byte AES-256 key from ENCRYPTION_KEY (accepts 64-char hex,
 * 44-char base64, or a passphrase hashed deterministically with SHA-256).
 */
function resolveKey() {
  const secret = getRawEncryptionSecret();
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, 'hex');
  }
  if (/^[A-Za-z0-9+/]{43}=$/.test(secret)) {
    const buf = Buffer.from(secret, 'base64');
    if (buf.length === 32) return buf;
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

/**
 * Encrypts a UTF-8 string using AES-256-GCM.
 */
function encryptText(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return '';
  const text = String(plaintext);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = resolveKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts a string encrypted by encryptText().
 */
function decryptText(payload) {
  if (!payload) return '';
  if (typeof payload !== 'string' || !payload.startsWith(PREFIX)) {
    throw new Error('Invalid encrypted payload format.');
  }
  const rest = payload.slice(PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');
  if (iv.length !== IV_LENGTH || authTag.length !== 16) {
    throw new Error('Invalid encryption metadata.');
  }
  const key = resolveKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function maskValue(value, visibleTail = 4) {
  if (!value) return '';
  const str = String(value);
  if (str.length <= visibleTail) return '****';
  return `${'*'.repeat(Math.min(8, str.length - visibleTail))}${str.slice(-visibleTail)}`;
}

module.exports = { encryptText, decryptText, isEncrypted, maskValue };
