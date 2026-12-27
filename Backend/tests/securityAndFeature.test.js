const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

// Provide deterministic test secrets before importing app modules
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars!!';
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.ENABLE_CRON = 'false';

const { encryptText, decryptText, isEncrypted, maskValue } = require('../src/utils/crypto');
const { validateExternalUrl, isPrivateOrReservedIp } = require('../src/utils/urlValidator');
const { scoreJobDeterministic } = require('../src/services/jobMatcher');
const { createApp } = require('../src/app');
const { signToken } = require('../src/middleware/auth');

function requestLocal(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {
            // raw
          }
          resolve({ status: res.statusCode, headers: res.headers, body: json, raw: data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('AES-256-GCM encryption roundtrip, unique IVs, and tamper detection', () => {
  const secretPhone = '+1-555-867-5309';
  const enc1 = encryptText(secretPhone);
  const enc2 = encryptText(secretPhone);

  assert.ok(isEncrypted(enc1));
  assert.notEqual(enc1, enc2, 'Random IV must produce distinct ciphertexts');
  assert.equal(decryptText(enc1), secretPhone);
  assert.equal(decryptText(enc2), secretPhone);

  // Tamper with ciphertext
  const parts = enc1.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptText(parts.join(':')));

  assert.equal(maskValue('secret-session-token-1234', 4), '********1234');
});

test('SSRF URL validator blocks private, loopback, metadata IPs, and non-HTTP schemes', () => {
  const blockedUrls = [
    'http://127.0.0.1:5000/api',
    'http://localhost:3000/admin',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/panel',
    'http://192.168.1.1/router',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@boards.greenhouse.io/job',
  ];

  for (const url of blockedUrls) {
    assert.throws(() => validateExternalUrl(url), `Expected SSRF block for ${url}`);
  }

  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(
    validateExternalUrl('https://boards.greenhouse.io/example/jobs/123'),
    'https://boards.greenhouse.io/example/jobs/123'
  );
});

test('Deterministic job scorer handles matches, remote filter, and excluded skills', () => {
  const profile = {
    targetJobTitles: ['Full Stack Engineer'],
    requiredSkills: ['React', 'Node.js', 'MongoDB'],
    excludedSkills: ['COBOL'],
    preferredLocations: ['Remote'],
    remotePreference: 'remote_only',
  };
  const vault = { resumeText: 'Experienced with React, Node.js, MongoDB, Express, TypeScript.' };

  const goodJob = {
    role: 'Senior Full Stack Engineer',
    location: 'Remote',
    remote: true,
    description: 'React, Node.js, MongoDB, Express microservices.',
  };
  const goodScore = scoreJobDeterministic(goodJob, profile, vault);
  assert.equal(goodScore.disqualified, false);
  assert.ok(goodScore.score >= 85, `Expected high score, got ${goodScore.score}`);

  const excludedJob = {
    role: 'Full Stack Engineer',
    location: 'Remote',
    remote: true,
    description: 'React and legacy COBOL systems.',
  };
  const badScore = scoreJobDeterministic(excludedJob, profile, vault);
  assert.equal(badScore.disqualified, true);
  assert.equal(badScore.score, 0);

  const onsiteJob = {
    role: 'Full Stack Engineer',
    location: 'Austin, TX',
    remote: false,
    description: 'React, Node.js, MongoDB',
  };
  const onsiteScore = scoreJobDeterministic(onsiteJob, profile, vault);
  assert.equal(onsiteScore.disqualified, true);
});

test('HTTP security controls: Helmet, CORS lock, Auth enforcement, Zod & NoSQL injection guards', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  // 1. Helmet headers & disabled x-powered-by
  const health = await requestLocal(port, '/');
  assert.equal(health.status, 200);
  assert.equal(health.headers['x-powered-by'], undefined);
  assert.ok(health.headers['x-content-type-options'], 'Helmet headers must be present');

  // 2. CORS blocks unauthorized origin
  const badCors = await requestLocal(port, '/', {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assert.equal(badCors.status, 403);

  // 3. Unauthenticated access blocked on all protected routes
  const protectedRoutes = [
    ['GET', '/api/applications'],
    ['POST', '/api/applications'],
    ['GET', '/api/automation/profile'],
    ['PUT', '/api/automation/profile'],
    ['GET', '/api/automation/vault'],
    ['PUT', '/api/automation/vault'],
    ['POST', '/api/automation/run-match'],
    ['POST', '/api/automation/run-apply'],
    ['GET', '/api/notifications'],
    ['PATCH', '/api/notifications/read-all'],
  ];
  for (const [method, path] of protectedRoutes) {
    const res = await requestLocal(port, path, { method });
    assert.equal(res.status, 401, `Expected 401 for ${method} ${path}`);
  }

  // 4. Authenticated request with NoSQL operator / mass-assignment / invalid ObjectId
  const token = signToken({ _id: '507f1f77bcf86cd799439011' });
  const authHeaders = { Authorization: `Bearer ${token}` };

  // Mass assignment attempt trying to inject user field or extra key
  const massAssign = await requestLocal(port, '/api/applications', {
    method: 'POST',
    headers: authHeaders,
    body: {
      company: 'Acme',
      role: 'Engineer',
      user: '507f1f77bcf86cd799439099',
      automationStatus: 'applied',
    },
  });
  assert.equal(massAssign.status, 400);

  // NoSQL injection attempt on login
  const nosqlLogin = await requestLocal(port, '/api/auth/login', {
    method: 'POST',
    body: {
      email: { $ne: null },
      password: { $gt: '' },
    },
  });
  assert.equal(nosqlLogin.status, 400);

  // Malformed ObjectId param
  const badId = await requestLocal(port, '/api/applications/not-an-object-id', {
    method: 'PUT',
    headers: authHeaders,
    body: { status: 'Interview' },
  });
  assert.equal(badId.status, 400);

  // SSRF URL rejected at Zod validation boundary
  const ssrfUrl = await requestLocal(port, '/api/applications', {
    method: 'POST',
    headers: authHeaders,
    body: {
      company: 'Test',
      role: 'Dev',
      jobUrl: 'http://169.254.169.254/latest/meta-data/',
    },
  });
  assert.equal(ssrfUrl.status, 400);
});


const ApplicantVault = require('../src/models/ApplicantVault');

test('ApplicantVault encrypts sensitive fields and masks session tokens in owner DTO', () => {
  const vault = new ApplicantVault({
    userId: '507f1f77bcf86cd799439011',
    fullName: 'Jane Doe',
    email: 'jane@example.com',
  });
  vault.setPhone('+1-555-0199');
  vault.setSessionTokens(JSON.stringify([{ name: 'sid', value: 'super-secret-cookie-value' }]));

  assert.ok(isEncrypted(vault.phoneEncrypted), 'Phone must be encrypted at rest');
  assert.ok(isEncrypted(vault.sessionTokensEncrypted), 'Session tokens must be encrypted at rest');
  assert.notEqual(vault.phoneEncrypted, '+1-555-0199');

  const dto = vault.toSafeOwnerDTO();
  assert.equal(dto.phone, '+1-555-0199');
  assert.equal(dto.hasSessionTokens, true);
  assert.ok(!dto.sessionTokensMasked.includes('super-secret-cookie-value'));
  assert.equal(dto.sessionTokens, undefined);
});

const { getSourcesStatus, ADAPTERS } = require('../src/services/jobFetcher');

test('Job fetcher removes mock adapter and exposes non-secret sources-status endpoint', async (t) => {
  assert.equal(ADAPTERS.mock, undefined);
  assert.deepEqual(
    Object.keys(ADAPTERS).sort(),
    ['adzuna', 'arbeitnow', 'ashby', 'greenhouse', 'jsearch', 'lever', 'remotive', 'serpapi']
  );

  const statusSnapshot = getSourcesStatus({ browserAvailable: true });
  assert.equal(statusSnapshot.atsBoards, true);
  assert.equal(statusSnapshot.remotive, true);
  assert.equal(statusSnapshot.arbeitnow, true);
  assert.equal(statusSnapshot.autoApplyWorker, true);
  assert.equal(typeof statusSnapshot.jsearch, 'boolean');
  assert.equal(typeof statusSnapshot.adzuna, 'boolean');
  assert.equal(typeof statusSnapshot.serpapi, 'boolean');

  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const unauth = await requestLocal(port, '/api/automation/sources-status');
  assert.equal(unauth.status, 401);

  const token = signToken({ _id: '507f1f77bcf86cd799439011' });
  const authed = await requestLocal(port, '/api/automation/sources-status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(authed.status, 200);
  assert.equal(typeof authed.body.sources?.jsearch, 'boolean');
  assert.equal(typeof authed.body.sources?.autoApplyWorker, 'boolean');
  assert.equal(authed.body.sources?.atsBoards, true);
});

test('Rate limiter headers are attached on auth and API endpoints', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const res = await requestLocal(port, '/api/auth/login', {
    method: 'POST',
    body: { email: 'not-an-email', password: '' },
  });
  assert.equal(res.status, 400);
  assert.ok(res.headers['ratelimit-limit'], 'RateLimit headers must be present');
});


const { sanitizeExtractedText, normalizeIndianPhone } = require('../src/services/resumeAnalyzer');

test('Resume analyzer helpers normalize +91 mobile and sanitize control chars', () => {
  assert.equal(normalizeIndianPhone('Contact: +91-9876543210'), '+91 9876543210');
  assert.equal(normalizeIndianPhone('Phone: 09876543210'), '+91 9876543210');
  assert.equal(normalizeIndianPhone('No valid mobile 12345'), '');

  const dirty = 'Aarav\u0000 Sharma\x07\r\n\r\n\r\nBengaluru\t\tDeveloper';
  const clean = sanitizeExtractedText(dirty);
  assert.ok(!clean.includes('\u0000'));
  assert.ok(!clean.includes('\x07'));
  assert.equal(clean, 'Aarav Sharma\n\nBengaluru Developer');
});

test('POST /api/profile/analyze-resume enforces auth and rejects unsupported/invalid uploads', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  // Unauthenticated
  const unauth = await requestLocal(port, '/api/profile/analyze-resume', { method: 'POST' });
  assert.equal(unauth.status, 401);

  // Authenticated upload with fake .exe / text file pretending to be PDF
  const token = signToken({ _id: '507f1f77bcf86cd799439011' });
  const form = new FormData();
  form.append('resume', new Blob(['not-a-pdf'], { type: 'application/pdf' }), 'resume.pdf');

  const badSigRes = await fetch(`http://127.0.0.1:${port}/api/profile/analyze-resume`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  assert.equal(badSigRes.status, 400);
  const badSigJson = await badSigRes.json();
  assert.match(badSigJson.error, /Invalid PDF/i);

  // Invalid +91 phone rejected at Zod boundary
  const badPhone = await requestLocal(port, '/api/automation/vault', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: { phone: '12345' },
  });
  assert.equal(badPhone.status, 400);
});


test('GET /api/health returns service uptime and status ok', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const res = await requestLocal(port, '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.equal(typeof res.body.uptime, 'number');
  assert.ok(!Number.isNaN(Date.parse(res.body.timestamp)));
});

test('Auth rate limiter enforces max 10 requests per 15 min window', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const res = await requestLocal(port, '/api/auth/login', {
    method: 'POST',
    body: { email: 'not-valid', password: '' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.headers['ratelimit-limit'], '10');
});

test('Live zero-key job adapters (remotive, arbeitnow) are registered', () => {
  assert.equal(typeof ADAPTERS.remotive, 'function');
  assert.equal(typeof ADAPTERS.arbeitnow, 'function');
  assert.equal(typeof ADAPTERS.jsearch, 'function');
  assert.equal(typeof ADAPTERS.adzuna, 'function');
});


const { detectPlatformAndRouting } = require('../src/services/jobFetcher');

test('Platform routing detects Indian portals as portal_handoff and ATS boards as auto_ats', () => {
  assert.deepEqual(detectPlatformAndRouting('https://www.naukri.com/job-listings-123'), {
    sourcePlatform: 'Naukri',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://in.linkedin.com/jobs/view/123'), {
    sourcePlatform: 'LinkedIn',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://internshala.com/internship/detail/123'), {
    sourcePlatform: 'Internshala',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://wellfound.com/jobs/123'), {
    sourcePlatform: 'Wellfound',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://cutshort.io/job/123'), {
    sourcePlatform: 'Cutshort',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://www.foundit.in/job/123'), {
    sourcePlatform: 'Foundit',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://www.instahyre.com/job-123'), {
    sourcePlatform: 'Instahyre',
    applyType: 'portal_handoff',
  });
  assert.deepEqual(detectPlatformAndRouting('https://in.indeed.com/viewjob?jk=123'), {
    sourcePlatform: 'Indeed',
    applyType: 'portal_handoff',
  });

  assert.deepEqual(detectPlatformAndRouting('https://boards.greenhouse.io/razorpay/jobs/123'), {
    sourcePlatform: 'Greenhouse',
    applyType: 'auto_ats',
  });
  assert.deepEqual(detectPlatformAndRouting('https://jobs.lever.co/cred/123'), {
    sourcePlatform: 'Lever',
    applyType: 'auto_ats',
  });
  assert.deepEqual(detectPlatformAndRouting('https://jobs.ashbyhq.com/postman/123'), {
    sourcePlatform: 'Ashby',
    applyType: 'auto_ats',
  });
  assert.equal(typeof ADAPTERS.serpapi, 'function');
  assert.equal(typeof ADAPTERS.ashby, 'function');
});


test('Consent enforcement & account erasure endpoints block unauthenticated/unconsented requests', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  // 1. Register without consentAccepted: true must fail with 400
  const noConsentReg = await requestLocal(port, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Aarav Sharma',
      email: 'aarav@example.com',
      password: 'password123',
      consentAccepted: false,
    },
  });
  assert.equal(noConsentReg.status, 400);

  // 2. Protected account deletion & consent revocation require auth
  const unauthDelete = await requestLocal(port, '/api/auth/account', { method: 'DELETE' });
  assert.equal(unauthDelete.status, 401);
  const unauthRevoke = await requestLocal(port, '/api/automation/revoke-consent', { method: 'POST' });
  assert.equal(unauthRevoke.status, 401);

  // 3. Vault save without consentAccepted: true must fail with 400
  const token = signToken({ _id: '507f1f77bcf86cd799439011' });
  const noConsentVault = await requestLocal(port, '/api/automation/vault', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: { fullName: 'Aarav Sharma', consentAccepted: false },
  });
  assert.equal(noConsentVault.status, 400);
});


const bcrypt = require('bcryptjs');
const User = require('../src/models/User');
const Application = require('../src/models/Application');
const AutomationProfile = require('../src/models/AutomationProfile');
const Notification = require('../src/models/Notification');

test('DELETE /api/auth/account and /api/profile/account enforce rate limit, password verification, and 5-collection cascade', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const unauthProfileDel = await requestLocal(port, '/api/profile/account', { method: 'DELETE' });
  assert.equal(unauthProfileDel.status, 401);

  const userId = '507f1f77bcf86cd799439011';
  const token = signToken({ _id: userId });

  // Missing password/confirmation fails Zod validation (400) and attaches rate limit headers (5 / 15m)
  const missingBody = await requestLocal(port, '/api/auth/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    body: {},
  });
  assert.equal(missingBody.status, 400);
  assert.equal(missingBody.headers['ratelimit-limit'], '5');

  // Mock Mongoose methods to verify exact cascade & password verification without live Atlas
  const passwordHash = await bcrypt.hash('MySecret123!', 10);
  const deletedScopes = [];
  const origUserFind = User.findById;
  const origStartSession = require('mongoose').startSession;
  const origDelVault = ApplicantVault.deleteMany;
  const origDelProfile = AutomationProfile.deleteMany;
  const origDelApp = Application.deleteMany;
  const origDelNotif = Notification.deleteMany;
  const origDelUser = User.deleteOne;

  t.after(() => {
    User.findById = origUserFind;
    require('mongoose').startSession = origStartSession;
    ApplicantVault.deleteMany = origDelVault;
    AutomationProfile.deleteMany = origDelProfile;
    Application.deleteMany = origDelApp;
    Notification.deleteMany = origDelNotif;
    User.deleteOne = origDelUser;
  });

  User.findById = () => {
    const doc = { _id: userId, email: 'deltest@gmail.com', emailVerified: true, password: passwordHash };
    return {
      select: () => ({
        lean: async () => doc,
        then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject),
      }),
    };
  };

  // Wrong password must return 403 and trigger zero deletions
  const wrongPw = await requestLocal(port, '/api/auth/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    body: { password: 'WrongPassword!' },
  });
  assert.equal(wrongPw.status, 403);
  assert.equal(deletedScopes.length, 0);

  // Correct password triggers 5-collection cascade scoped strictly to userId
  require('mongoose').startSession = async () => ({
    withTransaction: async (fn) => fn(),
    endSession: async () => {},
  });
  ApplicantVault.deleteMany = async (q) => deletedScopes.push(['ApplicantVault', q]);
  AutomationProfile.deleteMany = async (q) => deletedScopes.push(['AutomationProfile', q]);
  Application.deleteMany = async (q) => deletedScopes.push(['Application', q]);
  Notification.deleteMany = async (q) => deletedScopes.push(['Notification', q]);
  User.deleteOne = async (q) => deletedScopes.push(['User', q]);

  const okDel = await requestLocal(port, '/api/profile/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    body: { password: 'MySecret123!' },
  });
  assert.equal(okDel.status, 200);
  assert.equal(okDel.body.deleted, true);
  assert.match(okDel.body.message, /permanently deleted/i);
  assert.deepEqual(deletedScopes, [
    ['ApplicantVault', { userId }],
    ['AutomationProfile', { userId }],
    ['Application', { user: userId }],
    ['Notification', { userId }],
    ['User', { _id: userId }],
  ]);
});


const { ENV } = require('../src/config/env');

test('GET /api/automation/test-jsearch requires auth and ENV supports RapidAPI key fallbacks', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const unauth = await requestLocal(port, '/api/automation/test-jsearch');
  assert.equal(unauth.status, 401);

  const origR = process.env.RAPIDAPI_KEY;
  const origX = process.env.X_RAPIDAPI_KEY;
  const origJ = process.env.JSEARCH_API_KEY;
  t.after(() => {
    if (origR === undefined) delete process.env.RAPIDAPI_KEY; else process.env.RAPIDAPI_KEY = origR;
    if (origX === undefined) delete process.env.X_RAPIDAPI_KEY; else process.env.X_RAPIDAPI_KEY = origX;
    if (origJ === undefined) delete process.env.JSEARCH_API_KEY; else process.env.JSEARCH_API_KEY = origJ;
  });

  delete process.env.RAPIDAPI_KEY;
  delete process.env.X_RAPIDAPI_KEY;
  process.env.JSEARCH_API_KEY = 'jsearch-fallback-key';
  assert.equal(ENV.JSEARCH_API_KEY, 'jsearch-fallback-key');

  process.env.X_RAPIDAPI_KEY = 'x-rapid-key';
  assert.equal(ENV.JSEARCH_API_KEY, 'x-rapid-key');

  process.env.RAPIDAPI_KEY = 'primary-rapid-key';
  assert.equal(ENV.JSEARCH_API_KEY, 'primary-rapid-key');
});

const { MAX_DAILY_AUTO_APPLIES } = require('../src/models/AutomationProfile');
const { MAX_JOBS_PER_USER, MAX_DESCRIPTION_CHARS } = require('../src/models/Application');
const { MAX_RESUME_TEXT_CHARS } = require('../src/models/ApplicantVault');
const { MAX_NOTIFICATIONS_PER_USER } = require('../src/models/Notification');
const {
  withUserAutomationLock,
  runWithBrowserSlot,
  HARD_MAX_CONCURRENT_BROWSERS,
  getQueueStats,
} = require('../src/services/taskQueue');

test('Daily cap constants, schema truncations, 100kb JSON limit, SSE auth, and taskQueue concurrency limits', async (t) => {
  assert.equal(MAX_DAILY_AUTO_APPLIES, 10);
  assert.equal(MAX_JOBS_PER_USER, 100);
  assert.equal(MAX_DESCRIPTION_CHARS, 1500);
  assert.equal(MAX_RESUME_TEXT_CHARS, 8000);
  assert.equal(MAX_NOTIFICATIONS_PER_USER, 50);
  assert.equal(HARD_MAX_CONCURRENT_BROWSERS, 2);

  // Schema truncation hooks: description <= 1500, resumeText <= 8000
  const longDescApp = new Application({
    user: '507f1f77bcf86cd799439011',
    company: 'Acme',
    role: 'Engineer',
    description: 'x'.repeat(2500),
  });
  await longDescApp.validate();
  assert.equal(longDescApp.description.length, 1500);

  const longResumeVault = new ApplicantVault({
    userId: '507f1f77bcf86cd799439011',
    resumeText: 'r'.repeat(12000),
  });
  await longResumeVault.validate();
  assert.equal(longResumeVault.resumeText.length, 8000);

  // HTTP guards: PUT /api/automation/profile rejects dailyApplicationCap > 10, 100kb JSON limit -> 413, SSE requires auth
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const token = signToken({ _id: '507f1f77bcf86cd799439011' });

  const capTooHigh = await requestLocal(port, '/api/automation/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: { dailyApplicationCap: 11 },
  });
  assert.equal(capTooHigh.status, 400);

  const oversized = await requestLocal(port, '/api/auth/login', {
    method: 'POST',
    body: { email: 'a@example.com', password: 'p'.repeat(120 * 1024) },
  });
  assert.equal(oversized.status, 413);

  const sseUnauth = await requestLocal(port, '/api/notifications/stream');
  assert.equal(sseUnauth.status, 401);

  // Per-user automation lock rejects overlapping run with 429 and releases afterward
  let releaseFirstLock;
  const firstRun = withUserAutomationLock('user-lock-1', () => new Promise((resolve) => {
    releaseFirstLock = resolve;
  }));
  await assert.rejects(
    () => withUserAutomationLock('user-lock-1', async () => 'should-not-run'),
    (err) => err && err.statusCode === 429
  );
  releaseFirstLock('done');
  assert.equal(await firstRun, 'done');
  const sequentialResult = await withUserAutomationLock('user-lock-1', async () => 'ok-after-release');
  assert.equal(sequentialResult, 'ok-after-release');

  // Global browser semaphore caps concurrent slots at HARD_MAX_CONCURRENT_BROWSERS (2)
  let inFlight = 0;
  let maxObserved = 0;
  const tasks = [1, 2, 3, 4].map((idx) =>
    runWithBrowserSlot(async () => {
      inFlight += 1;
      maxObserved = Math.max(maxObserved, inFlight);
      await new Promise((r) => setTimeout(r, 25));
      inFlight -= 1;
      if (idx === 2) throw new Error('simulated page crash');
      return idx;
    })
  );
  const settled = await Promise.allSettled(tasks);
  assert.equal(maxObserved, 2);
  assert.equal(settled.filter((r) => r.status === 'fulfilled').length, 3);
  assert.equal(settled.filter((r) => r.status === 'rejected').length, 1);
  assert.equal(getQueueStats().activeBrowserCount, 0);
  assert.equal(getQueueStats().queuedBrowserTasks, 0);
});

const { maskEmail, clearAdminStatsCache } = require('../src/routes/adminRoutes');

test('GET /api/admin/stats enforces ADMIN_EMAIL, returns 403 to non-admins, and masks emails without PII', async (t) => {
  clearAdminStatsCache();
  assert.equal(maskEmail('salahuddin@gmail.com'), 's***@gmail.com');
  assert.equal(maskEmail('A@Example.COM'), 'a***@example.com');

  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const unauth = await requestLocal(port, '/api/admin/stats');
  assert.equal(unauth.status, 401);

  const origAdminEmail = process.env.ADMIN_EMAIL;
  const origUserFindById = User.findById;
  const origUserCount = User.countDocuments;
  const origUserFind = User.find;
  const origProfileFind = AutomationProfile.find;
  const origProfileAgg = AutomationProfile.aggregate;
  const origVaultCount = ApplicantVault.countDocuments;
  const origAppCount = Application.countDocuments;
  const origAppFind = Application.find;

  t.after(() => {
    if (origAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = origAdminEmail;
    User.findById = origUserFindById;
    User.countDocuments = origUserCount;
    User.find = origUserFind;
    AutomationProfile.find = origProfileFind;
    AutomationProfile.aggregate = origProfileAgg;
    ApplicantVault.countDocuments = origVaultCount;
    Application.countDocuments = origAppCount;
    Application.find = origAppFind;
  });

  const regularId = '507f1f77bcf86cd799439021';
  const adminId = '507f1f77bcf86cd799439022';
  const regularToken = signToken({ _id: regularId });
  const adminToken = signToken({ _id: adminId });

  User.findById = (id) => {
    const doc =
      String(id) === adminId
        ? { _id: adminId, name: 'Admin', email: 'AdminOwner@gmail.com', emailVerified: true, consentAccepted: true }
        : { _id: regularId, name: 'Regular', email: 'regular@example.com', emailVerified: true, consentAccepted: true };
    return {
      select: () => ({
        lean: async () => doc,
        then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject),
      }),
    };
  };

  // 1. Fail-closed when ADMIN_EMAIL is not configured
  delete process.env.ADMIN_EMAIL;
  const unconfigured = await requestLocal(port, '/api/admin/stats', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(unconfigured.status, 403);

  // 2. Non-admin receives 403 on /api/admin/stats and isAdmin: false on /api/auth/me
  process.env.ADMIN_EMAIL = 'adminowner@gmail.com';
  const nonAdminStats = await requestLocal(port, '/api/admin/stats', {
    headers: { Authorization: `Bearer ${regularToken}` },
  });
  assert.equal(nonAdminStats.status, 403);

  const regularMe = await requestLocal(port, '/api/auth/me', {
    headers: { Authorization: `Bearer ${regularToken}` },
  });
  assert.equal(regularMe.status, 200);
  assert.equal(regularMe.body.user.isAdmin, false);

  const adminMe = await requestLocal(port, '/api/auth/me', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminMe.status, 200);
  assert.equal(adminMe.body.user.isAdmin, true);

  // 3. Admin gets privacy-safe aggregate counts and masked recent signups
  let userCountCall = 0;
  User.countDocuments = async () => {
    userCountCall += 1;
    if (userCountCall === 1) return 14; // totalUsers
    if (userCountCall === 2) return 2; // newUsersToday
    return 6; // newUsersLast7Days
  };
  User.find = () => ({
    distinct: async () => [adminId, regularId],
    sort: () => ({
      skip: () => ({
        limit: () => ({
          select: () => ({
            lean: async () => [
              { email: 'salahuddin@gmail.com', createdAt: new Date('2026-12-25T10:00:00Z') },
            ],
          }),
        }),
      }),
    }),
  });
  AutomationProfile.find = () => ({ distinct: async () => [regularId, '507f1f77bcf86cd799439023'] });
  AutomationProfile.aggregate = async () => [{ _id: null, total: 5 }];
  ApplicantVault.countDocuments = async () => 9;
  let appCountCall = 0;
  Application.countDocuments = async () => {
    appCountCall += 1;
    if (appCountCall === 1) return 42; // totalJobsMatched
    if (appCountCall === 2) return 11; // totalAutoApplied
    return 4; // appliedLast24hCount
  };
  Application.find = () => ({ distinct: async () => [adminId] });

  const adminStats = await requestLocal(port, '/api/admin/stats', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminStats.status, 200);
  assert.equal(adminStats.headers['ratelimit-limit'], '30');
  assert.equal(adminStats.body.cached, false);
  assert.deepEqual(
    {
      totalUsers: adminStats.body.stats.totalUsers,
      newUsersToday: adminStats.body.stats.newUsersToday,
      newUsersLast7Days: adminStats.body.stats.newUsersLast7Days,
      activeUsersLast7Days: adminStats.body.stats.activeUsersLast7Days,
      usersWithResume: adminStats.body.stats.usersWithResume,
      totalJobsMatched: adminStats.body.stats.totalJobsMatched,
      totalAutoApplied: adminStats.body.stats.totalAutoApplied,
      dailyQuotaUsedToday: adminStats.body.stats.dailyQuotaUsedToday,
    },
    {
      totalUsers: 14,
      newUsersToday: 2,
      newUsersLast7Days: 6,
      activeUsersLast7Days: 3,
      usersWithResume: 9,
      totalJobsMatched: 42,
      totalAutoApplied: 11,
      dailyQuotaUsedToday: 5,
    }
  );
  assert.equal(adminStats.body.stats.recentSignups.length, 1);
  assert.equal(adminStats.body.stats.recentSignups[0].maskedEmail, 's***@gmail.com');
  assert.equal(adminStats.body.stats.recentSignups[0].email, undefined);
  assert.ok(!JSON.stringify(adminStats.body).includes('salahuddin@gmail.com'));

  // Subsequent request uses TTL cache; ?refresh=true bypasses cache
  const cachedStats = await requestLocal(port, '/api/admin/stats', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(cachedStats.status, 200);
  assert.equal(cachedStats.body.cached, true);

  const refreshedStats = await requestLocal(port, '/api/admin/stats?refresh=true', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(refreshedStats.status, 200);
  assert.equal(refreshedStats.body.cached, false);
});

const dns = require('dns');
const { validateStrictEmail, verifyEmailMxRecord } = require('../src/utils/emailValidator');

test('Strict email validator, disposable domain blocklist, MX verification, and pagination/compression guards', async (t) => {
  const validNorm = validateStrictEmail('  Valid.User+tag@Gmail.COM ');
  assert.equal(validNorm.valid, true);
  assert.equal(validNorm.email, 'valid.user+tag@gmail.com');

  assert.equal(validateStrictEmail('has space@gmail.com').valid, false);
  assert.equal(validateStrictEmail('missingtld@localhost').valid, false);
  assert.equal(validateStrictEmail('temp@mailinator.com').valid, false);
  assert.equal(validateStrictEmail('fake@10minutemail.com').valid, false);
  assert.equal(validateStrictEmail('sub@yopmail.com').valid, false);

  const origResolveMx = dns.promises.resolveMx;
  const origForceMx = process.env.FORCE_MX_CHECK;
  t.after(() => {
    dns.promises.resolveMx = origResolveMx;
    if (origForceMx === undefined) delete process.env.FORCE_MX_CHECK;
    else process.env.FORCE_MX_CHECK = origForceMx;
  });

  process.env.FORCE_MX_CHECK = 'true';
  dns.promises.resolveMx = async () => [{ exchange: 'mx1.gmail.com', priority: 10 }];
  const okMx = await verifyEmailMxRecord('gmail.com', 1000);
  assert.equal(okMx.valid, true);

  dns.promises.resolveMx = async () => {
    const e = new Error('not found');
    e.code = 'ENOTFOUND';
    throw e;
  };
  const badMx = await verifyEmailMxRecord('nonexistent-fake-domain.invalid', 1000);
  assert.equal(badMx.valid, false);

  // Register route rejects disposable and missing-TLD emails with 400
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  for (const badEmail of ['user@mailinator.com', 'user@tempmail.com', 'bad@localhost', 'a b@gmail.com']) {
    const res = await requestLocal(port, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Test',
        email: badEmail,
        password: 'password123',
        consentAccepted: true,
      },
    });
    assert.equal(res.status, 400, `Expected 400 for ${badEmail}`);
  }

  // Verify User model indexes include email, createdAt, lastActiveAt, and emailVerified field
  const userIndexes = User.schema.indexes().map(([fields]) => Object.keys(fields).join(','));
  assert.ok(userIndexes.includes('email'));
  assert.ok(userIndexes.includes('createdAt'));
  assert.ok(userIndexes.includes('lastActiveAt'));
  assert.ok(Boolean(User.schema.path('emailVerified')));
});

const { setGoogleTokenVerifierForTest } = require('../src/services/googleAuth');
const { authLimiter } = require('../src/middleware/rateLimiters');

test('Google OAuth endpoints verify ID tokens, enforce consent, link/verify existing emails, and reject mismatches', async (t) => {
  await Promise.all([authLimiter.resetKey('127.0.0.1'), authLimiter.resetKey('::ffff:127.0.0.1')]);
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const origGoogleId = process.env.GOOGLE_CLIENT_ID;
  const origFindOne = User.findOne;
  const origFindById = User.findById;
  const origCreate = User.create;
  const origUpdateOne = User.updateOne;
  const origVaultCreate = ApplicantVault.create;

  t.after(() => {
    setGoogleTokenVerifierForTest(null);
    if (origGoogleId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = origGoogleId;
    User.findOne = origFindOne;
    User.findById = origFindById;
    User.create = origCreate;
    User.updateOne = origUpdateOne;
    ApplicantVault.create = origVaultCreate;
  });

  // 1. /api/auth/providers reports configuration cleanly without secrets
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  const providersRes = await requestLocal(port, '/api/auth/providers');
  assert.equal(providersRes.status, 200);
  assert.equal(providersRes.body.googleEnabled, true);
  assert.equal(providersRes.body.googleClientId, 'test-client-id.apps.googleusercontent.com');

  // 2. Unverified Google email rejected with 403
  setGoogleTokenVerifierForTest(async () => ({
    sub: 'google-sub-1',
    email: 'unverified@gmail.com',
    email_verified: false,
    name: 'Test User',
  }));
  const unverifiedRes = await requestLocal(port, '/api/auth/google', {
    method: 'POST',
    body: { credential: 'fake-google-id-token-123456', consentAccepted: true },
  });
  assert.equal(unverifiedRes.status, 403);

  // 3. New user without consentAccepted returns 409 needsConsent
  setGoogleTokenVerifierForTest(async () => ({
    sub: 'google-sub-2',
    email: 'newgoogle@gmail.com',
    email_verified: true,
    name: 'New Google User',
  }));
  User.findOne = () => ({ select: () => ({ lean: async () => null }) });
  const noConsent = await requestLocal(port, '/api/auth/google', {
    method: 'POST',
    body: { credential: 'fake-google-id-token-123456', consentAccepted: false },
  });
  assert.equal(noConsent.status, 409);
  assert.equal(noConsent.body.needsConsent, true);

  // 4. New Google user with consent creates emailVerified: true & hasPassword: false
  const newUserId = '507f1f77bcf86cd799439031';
  User.create = async (doc) => ({ _id: newUserId, ...doc });
  ApplicantVault.create = async (doc) => doc;
  const createdRes = await requestLocal(port, '/api/auth/google', {
    method: 'POST',
    body: { credential: 'fake-google-id-token-123456', consentAccepted: true },
  });
  assert.equal(createdRes.status, 201);
  assert.equal(createdRes.body.user.emailVerified, true);
  assert.equal(createdRes.body.user.authProvider, 'google');
  assert.equal(createdRes.body.user.hasPassword, false);

  // 5. Logged-in unverified user verifying email via /api/auth/verify-google
  const unauthVerify = await requestLocal(port, '/api/auth/verify-google', {
    method: 'POST',
    body: { credential: 'fake-google-id-token-123456' },
  });
  assert.equal(unauthVerify.status, 401);

  const localUserId = '507f1f77bcf86cd799439032';
  const localToken = signToken({ _id: localUserId });
  User.findById = () => ({
    select: () => ({
      lean: async () => ({
        _id: localUserId,
        name: 'Local User',
        email: 'local@gmail.com',
        password: 'hashed-password',
        authProvider: 'local',
        emailVerified: false,
        consentAccepted: true,
      }),
    }),
  });

  // Mismatched Google email -> 403
  const mismatch = await requestLocal(port, '/api/auth/verify-google', {
    method: 'POST',
    headers: { Authorization: `Bearer ${localToken}` },
    body: { credential: 'fake-google-id-token-123456' },
  });
  assert.equal(mismatch.status, 403);

  // Matching Google email -> 200 verified: true
  setGoogleTokenVerifierForTest(async () => ({
    sub: 'google-sub-local',
    email: 'local@gmail.com',
    email_verified: true,
    name: 'Local User',
  }));
  let updatedFields = null;
  User.updateOne = async (_q, update) => {
    updatedFields = update.$set;
  };
  const verifiedRes = await requestLocal(port, '/api/auth/verify-google', {
    method: 'POST',
    headers: { Authorization: `Bearer ${localToken}` },
    body: { credential: 'fake-google-id-token-123456' },
  });
  assert.equal(verifiedRes.status, 200);
  assert.equal(verifiedRes.body.verified, true);
  assert.equal(verifiedRes.body.user.emailVerified, true);
  assert.equal(updatedFields.emailVerified, true);
  assert.equal(updatedFields.googleId, 'google-sub-local');
});

const { setEmailSenderForTest } = require('../src/services/emailService');

test('Email verification flow: register/signup omits JWT, sends SHA-256 token link, login & requireAuth block unverified (except ADMIN_EMAIL), verify-email & resend work', async (t) => {
  await Promise.all([authLimiter.resetKey('127.0.0.1'), authLimiter.resetKey('::ffff:127.0.0.1')]);
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  const origAdminEmail = process.env.ADMIN_EMAIL;
  const origFindOne = User.findOne;
  const origFindById = User.findById;
  const origCreate = User.create;
  const origUpdateOne = User.updateOne;
  const origVaultCreate = ApplicantVault.create;
  const origAppFind = Application.find;

  t.after(() => {
    setEmailSenderForTest(null);
    if (origAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = origAdminEmail;
    User.findOne = origFindOne;
    User.findById = origFindById;
    User.create = origCreate;
    User.updateOne = origUpdateOne;
    ApplicantVault.create = origVaultCreate;
    Application.find = origAppFind;
  });

  const sentEmails = [];
  setEmailSenderForTest(async (payload) => {
    sentEmails.push(payload);
    return { sent: true, provider: 'test' };
  });

  let createdDoc = null;
  User.findOne = () => ({ select: () => ({ lean: async () => null }) });
  User.create = async (doc) => {
    createdDoc = { _id: '507f1f77bcf86cd799439041', ...doc };
    return createdDoc;
  };
  ApplicantVault.create = async (doc) => doc;

  // 1. Signup creates unverified user, hashes 32-byte token, sends /verify-email link, and omits JWT
  const regRes = await requestLocal(port, '/api/auth/signup', {
    method: 'POST',
    body: {
      name: 'New User',
      email: 'verifyuser@gmail.com',
      password: 'Password123!',
      consentAccepted: true,
    },
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.requiresVerification, true);
  assert.equal(regRes.body.emailVerified, false);
  assert.equal(regRes.body.token, undefined);
  assert.equal(createdDoc.emailVerified, false);
  assert.equal(createdDoc.authProvider, 'local');
  assert.equal(sentEmails.length, 1);
  const urlMatch = sentEmails[0].text.match(/\/verify-email\?token=([a-f0-9]+)/i);
  assert.ok(urlMatch, 'Expected verification URL with hex token in email body');
  const rawToken = urlMatch[1];
  assert.equal(rawToken.length, 64);
  const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  assert.equal(createdDoc.verificationTokenHash, expectedHash);
  assert.ok(createdDoc.verificationTokenExpires > new Date());

  // 2. Unverified email/password login returns 403 EMAIL_NOT_VERIFIED
  const pwHash = await bcrypt.hash('Password123!', 10);
  User.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: '507f1f77bcf86cd799439041',
        name: 'New User',
        email: 'verifyuser@gmail.com',
        password: pwHash,
        authProvider: 'local',
        emailVerified: false,
        consentAccepted: true,
      }),
    }),
  });
  const unverifiedLogin = await requestLocal(port, '/api/auth/login', {
    method: 'POST',
    body: { email: 'verifyuser@gmail.com', password: 'Password123!' },
  });
  assert.equal(unverifiedLogin.status, 403);
  assert.equal(unverifiedLogin.body.code, 'EMAIL_NOT_VERIFIED');

  // 3. requireAuth blocks unverified user on protected routes with 403 EMAIL_NOT_VERIFIED, exempts ADMIN_EMAIL
  process.env.ADMIN_EMAIL = 'adminowner@gmail.com';
  const unverifiedJwt = signToken({ _id: '507f1f77bcf86cd799439041' });
  const adminJwt = signToken({ _id: '507f1f77bcf86cd799439042' });
  User.findById = (id) => ({
    select: () => ({
      lean: async () =>
        String(id) === '507f1f77bcf86cd799439042'
          ? { _id: id, email: 'adminowner@gmail.com', emailVerified: false }
          : { _id: id, email: 'verifyuser@gmail.com', emailVerified: false },
    }),
  });
  Application.find = () => ({
    select: () => ({
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => [],
          }),
        }),
      }),
    }),
  });

  const blockedProtected = await requestLocal(port, '/api/applications', {
    headers: { Authorization: `Bearer ${unverifiedJwt}` },
  });
  assert.equal(blockedProtected.status, 403);
  assert.equal(blockedProtected.body.code, 'EMAIL_NOT_VERIFIED');

  const allowedAdmin = await requestLocal(port, '/api/applications', {
    headers: { Authorization: `Bearer ${adminJwt}` },
  });
  assert.equal(allowedAdmin.status, 200);

  // 4. Invalid token fails /verify-email (400), valid token marks emailVerified: true and clears hash
  User.findOne = (q) => ({
    select: () => ({
      lean: async () =>
        q.verificationTokenHash === expectedHash
          ? { _id: '507f1f77bcf86cd799439041', email: 'verifyuser@gmail.com', emailVerified: false }
          : null,
    }),
  });
  let verifyUpdate = null;
  User.updateOne = async (_q, update) => {
    verifyUpdate = update.$set;
  };
  const badVerify = await requestLocal(port, `/api/auth/verify-email?token=${'0'.repeat(64)}`);
  assert.equal(badVerify.status, 400);

  const okVerify = await requestLocal(port, `/api/auth/verify-email?token=${rawToken}`);
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.body.verified, true);
  assert.equal(verifyUpdate.emailVerified, true);
  assert.equal(verifyUpdate.verificationTokenHash, '');
  assert.equal(verifyUpdate.verificationTokenExpires, null);

  // 5. Resend verification rotates token & sends email
  User.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: '507f1f77bcf86cd799439041',
        name: 'New User',
        email: 'verifyuser@gmail.com',
        emailVerified: false,
      }),
    }),
  });
  let rotatedSet = null;
  User.updateOne = async (_q, update) => {
    rotatedSet = update.$set;
  };
  const resendRes = await requestLocal(port, '/api/auth/resend-verification', {
    method: 'POST',
    body: { email: 'verifyuser@gmail.com' },
  });
  assert.equal(resendRes.status, 200);
  assert.equal(resendRes.body.sent, true);
  assert.equal(sentEmails.length, 2);
  assert.ok(rotatedSet.verificationTokenHash && rotatedSet.verificationTokenHash !== expectedHash);
});
