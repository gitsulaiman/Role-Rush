const { OAuth2Client } = require('google-auth-library');
const { ENV } = require('../config/env');
const { validateStrictEmail } = require('../utils/emailValidator');

let cachedClient = null;
let cachedClientId = '';
let overrideVerifier = null;

function getGoogleClient() {
  const clientId = ENV.GOOGLE_CLIENT_ID;
  if (!clientId) {
    const err = new Error('Google OAuth is not configured on this server.');
    err.statusCode = 503;
    throw err;
  }
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return { client: cachedClient, clientId };
}

/**
 * Cryptographically verifies a Google Identity Services ID token (credential)
 * and confirms Google marks the email as verified and valid.
 */
async function verifyGoogleIdToken(credential) {
  let payload;
  if (overrideVerifier) {
    payload = await overrideVerifier(credential);
  } else {
    const { client, clientId } = getGoogleClient();
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    payload = ticket.getPayload();
  }

  if (!payload || !payload.sub || !payload.email) {
    const err = new Error('Invalid Google authentication payload.');
    err.statusCode = 401;
    throw err;
  }
  if (payload.email_verified !== true) {
    const err = new Error('Your Google account email is not verified by Google.');
    err.statusCode = 403;
    throw err;
  }

  const emailCheck = validateStrictEmail(payload.email);
  if (!emailCheck.valid) {
    const err = new Error(emailCheck.reason || 'Google email address is not allowed.');
    err.statusCode = 400;
    throw err;
  }

  return {
    googleId: String(payload.sub),
    email: emailCheck.email,
    name: String(payload.name || emailCheck.email.split('@')[0] || 'RoleRush User').trim().slice(0, 120),
    emailVerified: true,
  };
}

function setGoogleTokenVerifierForTest(fn) {
  overrideVerifier = typeof fn === 'function' ? fn : null;
}

module.exports = { verifyGoogleIdToken, setGoogleTokenVerifierForTest };
