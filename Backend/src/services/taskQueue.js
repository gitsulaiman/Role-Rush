const { ENV } = require('../config/env');

const HARD_MAX_CONCURRENT_BROWSERS = 2;

let activeBrowserCount = 0;
const browserWaitQueue = [];
const inFlightUsers = new Set();

function getMaxConcurrentBrowsers() {
  return Math.min(HARD_MAX_CONCURRENT_BROWSERS, ENV.MAX_BROWSER_CONCURRENCY || HARD_MAX_CONCURRENT_BROWSERS);
}

async function acquireBrowserSlot() {
  const limit = getMaxConcurrentBrowsers();
  if (activeBrowserCount < limit) {
    activeBrowserCount += 1;
    return;
  }
  await new Promise((resolve) => browserWaitQueue.push(resolve));
  activeBrowserCount += 1;
}

function releaseBrowserSlot() {
  activeBrowserCount = Math.max(0, activeBrowserCount - 1);
  const next = browserWaitQueue.shift();
  if (next) next();
}

/**
 * Executes an async Playwright task behind the global FIFO concurrency semaphore (max 2).
 */
async function runWithBrowserSlot(fn) {
  await acquireBrowserSlot();
  try {
    return await fn();
  } finally {
    releaseBrowserSlot();
  }
}

/**
 * Prevents the same user from triggering overlapping matcher or auto-apply runs concurrently.
 */
async function withUserAutomationLock(userId, fn) {
  const key = String(userId || '');
  if (!key) {
    return fn();
  }
  if (inFlightUsers.has(key)) {
    const err = new Error('Automation already running for your account. Please wait a moment.');
    err.statusCode = 429;
    throw err;
  }
  inFlightUsers.add(key);
  try {
    return await fn();
  } finally {
    inFlightUsers.delete(key);
  }
}

function getQueueStats() {
  return {
    activeBrowserCount,
    queuedBrowserTasks: browserWaitQueue.length,
    activeUsersCount: inFlightUsers.size,
    maxConcurrentBrowsers: getMaxConcurrentBrowsers(),
  };
}

module.exports = {
  runWithBrowserSlot,
  withUserAutomationLock,
  getQueueStats,
  HARD_MAX_CONCURRENT_BROWSERS,
};
