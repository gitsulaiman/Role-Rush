const fs = require('fs');
const { chromium } = require('playwright');
const Application = require('../models/Application');
const AutomationProfile = require('../models/AutomationProfile');
const { MAX_DAILY_AUTO_APPLIES } = require('../models/AutomationProfile');
const ApplicantVault = require('../models/ApplicantVault');
const User = require('../models/User');
const { ENV } = require('../config/env');
const { assertSafeNavigationUrl } = require('../utils/urlValidator');
const { detectPlatformAndRouting } = require('./jobFetcher');
const { dispatchNotification } = require('./notificationDispatcher');
const { runWithBrowserSlot } = require('./taskQueue');

const MIN_SEQUENTIAL_COOLDOWN_MS = 30000;
const MIN_FORM_JITTER_MS = 4000;
const MAX_FORM_JITTER_MS = 9000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function randomHumanDelay(minMs = MIN_FORM_JITTER_MS, maxMs = MAX_FORM_JITTER_MS) {
  if (process.env.NODE_ENV === 'test') return;
  const span = Math.max(0, maxMs - minMs);
  const delay = minMs + Math.floor(Math.random() * (span + 1));
  await sleep(delay);
}

function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function resolveEffectiveDailyCap(profile) {
  const configured = Number(profile?.dailyApplicationCap) || MAX_DAILY_AUTO_APPLIES;
  return Math.max(1, Math.min(MAX_DAILY_AUTO_APPLIES, configured));
}

async function syncDailyCounter(userId, profile) {
  const todayKey = getUtcDateKey();
  const startOfDay = new Date(`${todayKey}T00:00:00.000Z`);
  const effectiveCap = resolveEffectiveDailyCap(profile);

  const appliedTodayCount = await Application.countDocuments({
    user: userId,
    applicationSource: 'auto',
    automationStatus: 'applied',
    appliedViaAutomationAt: { $gte: startOfDay },
  });

  const currentRecorded =
    profile.applicationsToday?.dateKey === todayKey ? profile.applicationsToday.count || 0 : 0;
  const syncedCount = Math.max(appliedTodayCount, currentRecorded);

  await AutomationProfile.updateOne(
    { userId },
    {
      $set: {
        dailyApplicationCap: effectiveCap,
        applicationsToday: { count: syncedCount, dateKey: todayKey },
      },
    }
  );
  profile.dailyApplicationCap = effectiveCap;
  profile.applicationsToday = { count: syncedCount, dateKey: todayKey };

  return Math.max(0, effectiveCap - syncedCount);
}

async function getRemainingDailyCap(userId, profile) {
  const todayKey = getUtcDateKey();
  if (profile?.applicationsToday?.dateKey === todayKey) {
    const effectiveCap = resolveEffectiveDailyCap(profile);
    return Math.max(0, effectiveCap - (profile.applicationsToday.count || 0));
  }
  return syncDailyCounter(userId, profile);
}

/**
 * Atomically reserves 1 daily auto-apply slot (capped strictly at MAX_DAILY_AUTO_APPLIES = 10).
 */
async function reserveDailyAutoApplySlot(userId, profile) {
  const todayKey = getUtcDateKey();
  const effectiveCap = resolveEffectiveDailyCap(profile);

  // Reset stale dateKey atomically before reserving
  await AutomationProfile.updateOne(
    { userId, 'applicationsToday.dateKey': { $ne: todayKey } },
    { $set: { applicationsToday: { count: 0, dateKey: todayKey } } }
  );

  const reserved = await AutomationProfile.findOneAndUpdate(
    {
      userId,
      'applicationsToday.dateKey': todayKey,
      'applicationsToday.count': { $lt: effectiveCap },
    },
    {
      $inc: { 'applicationsToday.count': 1 },
      $set: { lastAutoApplyAt: new Date() },
    },
    { new: true }
  );

  return Boolean(reserved);
}

async function releaseDailyAutoApplySlot(userId) {
  const todayKey = getUtcDateKey();
  await AutomationProfile.updateOne(
    { userId, 'applicationsToday.dateKey': todayKey, 'applicationsToday.count': { $gt: 0 } },
    { $inc: { 'applicationsToday.count': -1 } }
  );
}

let cachedBrowserAvailable = null;

function isBrowserAvailable() {
  if (cachedBrowserAvailable !== null) return cachedBrowserAvailable;
  try {
    const execPath = chromium.executablePath();
    if (execPath && fs.existsSync(execPath)) {
      cachedBrowserAvailable = true;
      return true;
    }
  } catch {
    // ignore and check fallback browser locations
  }
  const systemPaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  cachedBrowserAvailable = systemPaths.some((p) => fs.existsSync(p));
  return cachedBrowserAvailable;
}

async function launchSandboxedBrowser() {
  const launchOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  };
  try {
    return await chromium.launch(launchOpts);
  } catch {
    for (const channel of ['msedge', 'chrome']) {
      try {
        return await chromium.launch({ ...launchOpts, channel });
      } catch {
        // try next
      }
    }
    throw new Error('Headless browser binary unavailable. Run "npx playwright install chromium" or complete manually.');
  }
}

const CHALLENGE_PATTERNS = [
  'recaptcha',
  'hcaptcha',
  'turnstile',
  'challenges.cloudflare.com',
  'verify you are human',
  'are you a robot',
  'captcha',
  'two-factor',
  '2fa',
  'one-time password',
  'verification code',
  'sign in to apply',
];

async function detectManualBlocker(page) {
  const html = (await page.content()).toLowerCase();
  const frameUrls = page.frames().map((f) => f.url().toLowerCase()).join(' ');
  const combined = `${html} ${frameUrls}`;

  for (const pattern of CHALLENGE_PATTERNS) {
    if (combined.includes(pattern)) {
      return `Portal requires manual verification (${pattern}).`;
    }
  }
  return null;
}

function resolveFieldValue(descriptor, vault) {
  const d = descriptor.toLowerCase();
  if (d.includes('email')) return vault.email || '';
  if (d.includes('phone') || d.includes('tel') || d.includes('mobile')) return vault.getPhone() || '';
  if (d.includes('first_name') || d.includes('first name')) {
    return (vault.fullName || '').split(/\s+/)[0] || '';
  }
  if (d.includes('last_name') || d.includes('last name')) {
    const parts = (vault.fullName || '').trim().split(/\s+/);
    return parts.length > 1 ? parts.slice(1).join(' ') : '';
  }
  if (d.includes('name')) return vault.fullName || '';
  if (d.includes('linkedin')) return vault.linkedinUrl || '';
  if (d.includes('github')) return vault.githubUrl || '';
  if (d.includes('portfolio') || d.includes('website')) return vault.portfolioUrl || '';
  if (d.includes('location') || d.includes('city')) return vault.location || '';
  if (d.includes('authorization') || d.includes('sponsor') || d.includes('visa')) {
    return vault.workAuthorization || '';
  }
  if (d.includes('experience') || d.includes('years')) {
    return vault.yearsOfExperience ? String(vault.yearsOfExperience) : '';
  }
  if (d.includes('resume') || d.includes('cover')) return vault.resumeText || '';

  for (const ans of vault.screeningAnswers || []) {
    const key = (ans.questionKey || '').toLowerCase();
    const label = (ans.questionLabel || '').toLowerCase();
    if ((key && d.includes(key)) || (label && d.includes(label))) {
      return ans.answer || '';
    }
  }
  return '';
}

/**
 * Attempts automated submission via Playwright inside the global semaphore (max 2 concurrent browsers),
 * enforcing SSRF checks, randomized human pacing (4-9s), and guaranteed try/finally browser cleanup.
 */
async function attemptBrowserApplication(application, vault) {
  const routing = detectPlatformAndRouting(
    application.jobUrl,
    application.sourcePlatform,
    application.provider
  );
  if (application.applyType === 'portal_handoff' || routing.applyType === 'portal_handoff') {
    return {
      outcome: 'portal_handoff',
      sourcePlatform: routing.sourcePlatform,
      reason: `${routing.sourcePlatform} requires account login — use 1-Click Apply & Copy Pitch to apply safely from your browser.`,
    };
  }

  const safeUrl = await assertSafeNavigationUrl(application.jobUrl);

  return runWithBrowserSlot(async () => {
    let browser = null;
    let context = null;
    let page = null;
    try {
      browser = await launchSandboxedBrowser();
      context = await browser.newContext({
        userAgent: 'RoleRushAutoApply/1.0',
      });

      const rawTokens = vault?.getSessionTokens ? vault.getSessionTokens() : '';
      if (rawTokens) {
        try {
          const parsed = JSON.parse(rawTokens);
          if (Array.isArray(parsed)) {
            const targetHost = new URL(safeUrl).hostname;
            const matchingCookies = parsed.filter(
              (c) => c && c.name && c.value && (!c.domain || targetHost.endsWith(c.domain.replace(/^\./, '')))
            );
            if (matchingCookies.length > 0) {
              await context.addCookies(matchingCookies);
            }
          }
        } catch {
          // Ignore malformed cookie payload without failing navigation
        }
      }

      page = await context.newPage();
      page.setDefaultTimeout(ENV.AUTO_APPLY_TIMEOUT_MS);

      await page.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
          return route.continue();
        }
        try {
          await assertSafeNavigationUrl(reqUrl);
          return route.continue();
        } catch {
          return route.abort();
        }
      });

      await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: ENV.AUTO_APPLY_TIMEOUT_MS });
      await assertSafeNavigationUrl(page.url());

      const blockerReason = await detectManualBlocker(page);
      if (blockerReason) {
        return { outcome: 'needs_manual_action', reason: blockerReason };
      }

      // Human-like reading/inspection delay (4-9s jitter)
      await randomHumanDelay();

      const requiredFields = await page.$$eval(
        'form input[required], form select[required], form textarea[required]',
        (els) =>
          els.map((el, idx) => ({
            idx,
            tag: el.tagName.toLowerCase(),
            type: (el.getAttribute('type') || '').toLowerCase(),
            name: el.getAttribute('name') || '',
            id: el.getAttribute('id') || '',
            placeholder: el.getAttribute('placeholder') || '',
            ariaLabel: el.getAttribute('aria-label') || '',
          }))
      );

      const submitButton = await page.$('form button[type="submit"], form input[type="submit"]');
      if (!submitButton || requiredFields.length === 0) {
        return {
          outcome: 'needs_manual_action',
          reason: 'No standard single-step application form detected on portal. Complete manually via direct URL.',
        };
      }

      const missingFields = [];
      for (const field of requiredFields) {
        if (field.type === 'file') {
          missingFields.push(field.name || field.id || 'resume_file_upload');
          continue;
        }
        const descriptor = `${field.name} ${field.id} ${field.placeholder} ${field.ariaLabel}`;
        const value = vault ? resolveFieldValue(descriptor, vault) : '';
        if (!value) {
          missingFields.push(field.name || field.placeholder || field.ariaLabel || `field_${field.idx}`);
          continue;
        }
        const selector = field.id
          ? `#${CSS.escape(field.id)}`
          : field.name
          ? `[name="${field.name.replace(/"/g, '\\"')}"]`
          : null;
        if (selector) {
          if (field.tag === 'select') {
            await page.selectOption(selector, { label: value }).catch(() => {});
          } else {
            await page.fill(selector, value).catch(() => {});
          }
        }
      }

      if (missingFields.length > 0) {
        return {
          outcome: 'needs_manual_action',
          reason: `Unknown or missing required form fields: ${missingFields.slice(0, 5).join(', ')}`,
        };
      }

      // Human-like review delay (4-9s jitter) before clicking submit
      await randomHumanDelay();

      await Promise.all([
        page.waitForLoadState('networkidle', { timeout: ENV.AUTO_APPLY_TIMEOUT_MS }).catch(() => {}),
        submitButton.click(),
      ]);

      const postSubmitBlocker = await detectManualBlocker(page);
      if (postSubmitBlocker) {
        return { outcome: 'needs_manual_action', reason: postSubmitBlocker };
      }

      return { outcome: 'applied', reason: '' };
    } catch (err) {
      return {
        outcome: 'needs_manual_action',
        reason: err.message || 'Automated submission could not complete.',
      };
    } finally {
      if (page) await page.close().catch(() => {});
      if (context) await context.close().catch(() => {});
      if (browser) await browser.close().catch(() => {});
    }
  });
}

async function applyApplicationRecord(application, profile, vault, user) {
  const result = await attemptBrowserApplication(application, vault);

  if (result.outcome === 'applied') {
    application.automationStatus = 'applied';
    application.status = 'Applied';
    application.applicationSource = 'auto';
    application.appliedOn = new Date();
    application.appliedViaAutomationAt = new Date();
    application.failureReason = '';
    await application.save();

    await dispatchNotification({
      userId: application.user,
      type: 'auto_apply_success',
      jobId: application._id,
      title: `Auto-Applied: ${application.role} at ${application.company}`,
      message: `RoleRush submitted your application to ${application.company} (${application.role}).`,
      actionUrl: application.jobUrl,
      userEmail: user?.email,
      preferences: profile?.notificationPreferences,
    });
    return { status: 'applied', application };
  }

  if (result.outcome === 'portal_handoff') {
    application.applyType = 'portal_handoff';
    application.automationStatus = 'ready_for_handoff';
    application.failureReason = '';
    if (result.sourcePlatform && (!application.sourcePlatform || application.sourcePlatform === 'Manual')) {
      application.sourcePlatform = result.sourcePlatform;
    }
    await application.save();
    return { status: 'portal_handoff', reason: result.reason, application };
  }

  application.automationStatus = 'needs_manual_action';
  application.failureReason = result.reason;
  await application.save();

  await dispatchNotification({
    userId: application.user,
    type: 'manual_action_required',
    jobId: application._id,
    title: `Action Required: ${application.role} at ${application.company}`,
    message: `${application.company} (${application.role}) needs review: ${result.reason}`,
    actionUrl: application.jobUrl,
    userEmail: user?.email,
    preferences: profile?.notificationPreferences,
  });

  return { status: 'needs_manual_action', reason: result.reason, application };
}

/**
 * Processes queued open-ATS applications for a user up to the hard daily cap (10/24h),
 * enforcing a minimum 30-second sequential cooldown between applications.
 */
async function processAutoApplyForUser(userId, { force = false } = {}) {
  const [profile, vault, user] = await Promise.all([
    AutomationProfile.findOne({ userId }),
    ApplicantVault.findOne({ userId }),
    User.findById(userId).select('email name'),
  ]);

  if (!profile) {
    const err = new Error('Automation profile not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!vault?.consentAccepted) {
    const err = new Error(
      'Auto-apply consent is required or has been revoked. Please grant consent in My Job Profile & Resume.'
    );
    err.statusCode = 403;
    throw err;
  }

  if (!force && profile.autoApplyMode !== 'full_auto') {
    return { processed: 0, applied: 0, manualActionRequired: 0, skippedReason: 'review_queue_mode' };
  }

  const remaining = await syncDailyCounter(userId, profile);
  if (remaining <= 0) {
    return { processed: 0, applied: 0, manualActionRequired: 0, skippedReason: 'daily_cap_reached' };
  }

  const queuedApps = await Application.find({
    user: userId,
    automationStatus: 'queued',
    applyType: { $ne: 'portal_handoff' },
  })
    .sort({ matchScore: -1, createdAt: 1 })
    .limit(remaining);

  let applied = 0;
  let manualActionRequired = 0;

  for (let i = 0; i < queuedApps.length; i += 1) {
    const appDoc = queuedApps[i];

    // Enforce 30-second cooldown between sequential applications per user
    if (i > 0 && process.env.NODE_ENV !== 'test') {
      await sleep(MIN_SEQUENTIAL_COOLDOWN_MS);
    }

    const reserved = await reserveDailyAutoApplySlot(userId, profile);
    if (!reserved) {
      break;
    }

    const outcome = await applyApplicationRecord(appDoc, profile, vault, user);
    if (outcome.status === 'applied') {
      applied += 1;
    } else {
      manualActionRequired += 1;
      await releaseDailyAutoApplySlot(userId);
    }
  }

  await syncDailyCounter(userId, profile);

  return {
    processed: applied + manualActionRequired,
    applied,
    manualActionRequired,
  };
}

/**
 * 1-click approve & apply for a specific queued application owned by userId,
 * enforcing the hard daily cap (10/24h) and 30s cooldown between sequential applications.
 */
async function applySingleApplicationForUser(userId, applicationId) {
  const [application, profile, vault, user] = await Promise.all([
    Application.findOne({ _id: applicationId, user: userId }),
    AutomationProfile.findOne({ userId }),
    ApplicantVault.findOne({ userId }),
    User.findById(userId).select('email name'),
  ]);

  if (!application) {
    const err = new Error('Application not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!vault?.consentAccepted) {
    const err = new Error(
      'Auto-apply consent is required or has been revoked. Please grant consent in My Job Profile & Resume.'
    );
    err.statusCode = 403;
    throw err;
  }

  if (profile) {
    const remaining = await syncDailyCounter(userId, profile);
    if (remaining <= 0) {
      const err = new Error(
        `Daily safe auto-apply limit (${resolveEffectiveDailyCap(profile)} / ${MAX_DAILY_AUTO_APPLIES}) reached for today.`
      );
      err.statusCode = 429;
      throw err;
    }

    if (process.env.NODE_ENV !== 'test' && profile.lastAutoApplyAt) {
      const elapsed = Date.now() - new Date(profile.lastAutoApplyAt).getTime();
      if (elapsed >= 0 && elapsed < MIN_SEQUENTIAL_COOLDOWN_MS) {
        const waitSec = Math.ceil((MIN_SEQUENTIAL_COOLDOWN_MS - elapsed) / 1000);
        const err = new Error(`Anti-block cooldown active. Please wait ${waitSec}s before the next auto-apply.`);
        err.statusCode = 429;
        throw err;
      }
    }

    const reserved = await reserveDailyAutoApplySlot(userId, profile);
    if (!reserved) {
      const err = new Error(`Daily safe auto-apply limit (${MAX_DAILY_AUTO_APPLIES}) reached for today.`);
      err.statusCode = 429;
      throw err;
    }
  }

  const result = await applyApplicationRecord(application, profile, vault, user);
  if (profile) {
    if (result.status !== 'applied') {
      await releaseDailyAutoApplySlot(userId);
    }
    await syncDailyCounter(userId, profile);
  }
  return result;
}

module.exports = {
  processAutoApplyForUser,
  applySingleApplicationForUser,
  getRemainingDailyCap,
  reserveDailyAutoApplySlot,
  releaseDailyAutoApplySlot,
  resolveEffectiveDailyCap,
  isBrowserAvailable,
  MIN_SEQUENTIAL_COOLDOWN_MS,
};
