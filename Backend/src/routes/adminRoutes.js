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
        $or: [{ lastLoginAt: { $gte: last7d } }, { updatedAt: { $gte: last7d } }],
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
      User.find().sort({ createdAt: -1 }).limit(10).select('email createdAt').lean(),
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

    return res.json({
      stats: {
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
      },
    });
  })
);

module.exports = router;
module.exports.maskEmail = maskEmail;
