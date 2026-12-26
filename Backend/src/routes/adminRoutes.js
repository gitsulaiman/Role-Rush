const express = require('express');
const User = require('../models/User');
const AutomationProfile = require('../models/AutomationProfile');
const ApplicantVault = require('../models/ApplicantVault');
const Application = require('../models/Application');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { adminStatsLimiter } = require('../middleware/rateLimiters');
const { asyncRoute } = require('../middleware/validate');

const router = express.Router();

const ADMIN_STATS_CACHE_TTL_MS = 45 * 1000;
let statsCache = new Map();

function clearAdminStatsCache() {
  statsCache.clear();
}

function maskEmail(email) {
  const str = String(email || '').trim().toLowerCase();
  const atIdx = str.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = str.slice(0, atIdx);
  const domain = str.slice(atIdx + 1);
  return `${local[0]}***@${domain}`;
}

router.use(requireAuth, requireAdmin);

router.get(
  '/stats',
  adminStatsLimiter,
  asyncRoute(async (req, res) => {
    const rawLimit = Number.parseInt(String(req.query.limit || '10'), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(25, rawLimit) : 10;
    const rawSkip = Number.parseInt(String(req.query.skip || '0'), 10);
    const skip = Number.isFinite(rawSkip) && rawSkip >= 0 ? rawSkip : 0;
    const bypassCache = req.query.refresh === 'true';

    const cacheKey = `${limit}:${skip}`;
    const cached = !bypassCache ? statsCache.get(cacheKey) : null;
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ stats: cached.stats, cached: true });
    }

    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const todayUtcKey = now.toISOString().slice(0, 10);

    const [
      totalUsers,
      newUsersToday,
      newUsersLast7Days,
      recentUserIds,
      recentProfileIds,
      recentAutomationProfileIds,
      recentAppUserIds,
      usersWithResume,
      totalJobsMatched,
      totalAutoApplied,
      appliedLast24hCount,
      quotaAgg,
      recentUsersRaw,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ createdAt: { $gte: last24h } }),
      User.countDocuments({ createdAt: { $gte: last7d } }),
      User.find({
        $or: [
          { lastActiveAt: { $gte: last7d } },
          { lastLoginAt: { $gte: last7d } },
          { updatedAt: { $gte: last7d } },
        ],
      }).distinct('_id'),
      AutomationProfile.find({ updatedAt: { $gte: last7d } }).distinct('userId'),
      AutomationProfile.find({
        $or: [{ lastMatchedAt: { $gte: last7d } }, { lastAutoApplyAt: { $gte: last7d } }],
      }).distinct('userId'),
      Application.find({ updatedAt: { $gte: last7d } }).distinct('user'),
      ApplicantVault.countDocuments({
        $or: [{ resumeText: { $exists: true, $ne: '' } }, { 'skills.0': { $exists: true } }],
      }),
      Application.countDocuments(),
      Application.countDocuments({
        applicationSource: 'auto',
        $or: [{ automationStatus: 'applied' }, { status: 'Applied' }],
      }),
      Application.countDocuments({
        applicationSource: 'auto',
        automationStatus: 'applied',
        appliedViaAutomationAt: { $gte: last24h },
      }),
      AutomationProfile.aggregate([
        { $match: { 'applicationsToday.dateKey': todayUtcKey } },
        { $group: { _id: null, total: { $sum: '$applicationsToday.count' } } },
      ]),
      User.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('email createdAt')
        .lean(),
    ]);

    const activeUserSet = new Set([
      ...recentUserIds.map((id) => String(id)),
      ...recentProfileIds.map((id) => String(id)),
      ...recentAutomationProfileIds.map((id) => String(id)),
      ...recentAppUserIds.map((id) => String(id)),
    ]);

    const profileQuotaSum = Number(quotaAgg?.[0]?.total) || 0;
    const dailyQuotaUsedToday = Math.max(appliedLast24hCount, profileQuotaSum);

    const recentSignups = recentUsersRaw.map((u) => ({
      maskedEmail: maskEmail(u.email),
      createdAt: u.createdAt,
    }));

    const stats = {
      totalUsers,
      newUsersToday,
      newUsersLast7Days,
      activeUsersLast7Days: activeUserSet.size,
      usersWithResume,
      totalJobsMatched,
      totalAutoApplied,
      dailyQuotaUsedToday,
      recentSignups,
      generatedAt: now.toISOString(),
    };

    statsCache.set(cacheKey, {
      stats,
      expiresAt: Date.now() + ADMIN_STATS_CACHE_TTL_MS,
    });

    return res.json({ stats, cached: false });
  })
);

module.exports = router;
module.exports.maskEmail = maskEmail;
module.exports.clearAdminStatsCache = clearAdminStatsCache;
