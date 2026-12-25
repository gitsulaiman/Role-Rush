const cron = require('node-cron');
const AutomationProfile = require('../models/AutomationProfile');
const { ENV } = require('../config/env');
const { runMatchingForUser } = require('./jobMatcher');
const { processAutoApplyForUser } = require('./autoApplyWorker');
const { withUserAutomationLock } = require('./taskQueue');

let cronTask = null;
let isCycleRunning = false;

async function runAutomationCycle() {
  if (isCycleRunning) return;
  isCycleRunning = true;
  try {
    const activeProfiles = await AutomationProfile.find({ enabled: true }).select('userId autoApplyMode');
    for (const profile of activeProfiles) {
      try {
        await withUserAutomationLock(profile.userId, async () => {
          await runMatchingForUser(profile.userId);
          if (profile.autoApplyMode === 'full_auto') {
            await processAutoApplyForUser(profile.userId);
          }
        });
      } catch (err) {
        console.warn('[scheduler] User automation cycle error:', err.message);
      }
    }
  } finally {
    isCycleRunning = false;
  }
}

function startAutomationScheduler() {
  if (!ENV.ENABLE_CRON || cronTask) return null;
  if (!cron.validate(ENV.CRON_SCHEDULE)) {
    console.warn(`[scheduler] Invalid CRON_SCHEDULE "${ENV.CRON_SCHEDULE}"; scheduler disabled.`);
    return null;
  }
  cronTask = cron.schedule(ENV.CRON_SCHEDULE, runAutomationCycle);
  return cronTask;
}

function stopAutomationScheduler() {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
}

module.exports = { startAutomationScheduler, stopAutomationScheduler, runAutomationCycle };
