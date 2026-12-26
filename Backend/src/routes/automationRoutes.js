const express = require('express');
const AutomationProfile = require('../models/AutomationProfile');
const ApplicantVault = require('../models/ApplicantVault');
const { toSafeOwnerDTO } = require('../models/ApplicantVault');
const { requireAuth } = require('../middleware/auth');
const { validateBody, asyncRoute } = require('../middleware/validate');
const { automationTriggerLimiter } = require('../middleware/rateLimiters');
const { automationProfileSchema, applicantVaultSchema } = require('../validators/schemas');
const { runMatchingForUser } = require('../services/jobMatcher');
const { testJSearchConnection, getSourcesStatus } = require('../services/jobFetcher');
const { processAutoApplyForUser, getRemainingDailyCap, isBrowserAvailable } = require('../services/autoApplyWorker');
const { withUserAutomationLock } = require('../services/taskQueue');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/profile',
  asyncRoute(async (req, res) => {
    let profile = await AutomationProfile.findOne({ userId: req.user.id }).select('-__v').lean();
    if (!profile) {
      const created = await AutomationProfile.create({ userId: req.user.id });
      profile = created.toObject();
    }
    const remainingToday = await getRemainingDailyCap(req.user.id, profile);
    return res.json({ profile, remainingToday });
  })
);

router.put(
  '/profile',
  validateBody(automationProfileSchema),
  asyncRoute(async (req, res) => {
    const updateDoc = {};
    const scalarFields = [
      'enabled',
      'targetJobTitles',
      'requiredSkills',
      'excludedSkills',
      'preferredLocations',
      'country',
      'remotePreference',
      'minMatchScore',
      'autoApplyMode',
      'dailyApplicationCap',
      'enabledProviders',
      'greenhouseBoards',
      'leverSites',
      'ashbyBoards',
    ];
    for (const field of scalarFields) {
      if (req.body[field] !== undefined) {
        updateDoc[field] = req.body[field];
      }
    }
    if (req.body.notificationPreferences) {
      for (const [k, v] of Object.entries(req.body.notificationPreferences)) {
        updateDoc[`notificationPreferences.${k}`] = v;
      }
    }

    if (req.body.enabled === true || req.body.autoApplyMode === 'full_auto') {
      const vault = await ApplicantVault.findOne({ userId: req.user.id }).select('consentAccepted').lean();
      if (!vault?.consentAccepted) {
        return res.status(400).json({
          error: 'Explicit consent in My Job Profile & Resume is required before enabling background search or auto-apply.',
        });
      }
    }

    const profile = await AutomationProfile.findOneAndUpdate(
      { userId: req.user.id },
      { $set: updateDoc, $setOnInsert: { userId: req.user.id } },
      { new: true, upsert: true, runValidators: true }
    );
    const remainingToday = await getRemainingDailyCap(req.user.id, profile);
    return res.json({ profile, remainingToday });
  })
);

router.get(
  '/vault',
  asyncRoute(async (req, res) => {
    let vault = await ApplicantVault.findOne({ userId: req.user.id }).select('-__v').lean();
    if (!vault) {
      const created = await ApplicantVault.create({ userId: req.user.id });
      vault = created.toObject();
    }
    return res.json({ vault: toSafeOwnerDTO(vault) });
  })
);

router.put(
  '/vault',
  validateBody(applicantVaultSchema),
  asyncRoute(async (req, res) => {
    if (!req.body.clearSessionTokens && req.body.consentAccepted !== true) {
      return res.status(400).json({
        error: 'Please tick the consent checkbox to save your profile and authorize application automation.',
      });
    }

    let vault = await ApplicantVault.findOne({ userId: req.user.id });
    if (!vault) {
      vault = new ApplicantVault({ userId: req.user.id });
    }

    if (req.body.consentAccepted === true) {
      vault.consentAccepted = true;
      vault.consentVersion = req.body.consentVersion || 'v1.0';
      vault.consentTimestamp = new Date();
    }

    const plainFields = [
      'fullName',
      'email',
      'location',
      'resumeText',
      'resumeFileUrl',
      'portfolioUrl',
      'linkedinUrl',
      'githubUrl',
      'workAuthorization',
      'yearsOfExperience',
      'skills',
      'education',
      'projectsOrExperience',
      'screeningAnswers',
    ];
    for (const field of plainFields) {
      if (req.body[field] !== undefined) {
        vault[field] = req.body[field];
      }
    }

    if (req.body.phone !== undefined) {
      vault.setPhone(req.body.phone);
    }
    if (req.body.clearSessionTokens) {
      vault.setSessionTokens('');
    } else if (req.body.sessionTokens !== undefined && req.body.sessionTokens !== '') {
      vault.setSessionTokens(req.body.sessionTokens);
    }

    await vault.save();
    return res.json({ vault: vault.toSafeOwnerDTO() });
  })
);

router.post(
  '/revoke-consent',
  asyncRoute(async (req, res) => {
    const [vault, profile] = await Promise.all([
      ApplicantVault.findOneAndUpdate(
        { userId: req.user.id },
        { $set: { consentAccepted: false }, $setOnInsert: { userId: req.user.id } },
        { new: true, upsert: true }
      ),
      AutomationProfile.findOneAndUpdate(
        { userId: req.user.id },
        { $set: { enabled: false, autoApplyMode: 'review_queue' }, $setOnInsert: { userId: req.user.id } },
        { new: true, upsert: true }
      ),
    ]);
    return res.json({
      vault: vault.toSafeOwnerDTO(),
      profile,
      revoked: true,
    });
  })
);

router.get(
  '/sources-status',
  asyncRoute(async (req, res) => {
    const sources = getSourcesStatus({ browserAvailable: isBrowserAvailable() });
    return res.json({ sources });
  })
);

router.get(
  '/test-jsearch',
  automationTriggerLimiter,
  asyncRoute(async (req, res) => {
    const diagnostic = await testJSearchConnection();
    return res.json(diagnostic);
  })
);

router.post(
  '/run-match',
  automationTriggerLimiter,
  asyncRoute(async (req, res) => {
    const payload = await withUserAutomationLock(req.user.id, async () => {
      const matchResult = await runMatchingForUser(req.user.id);
      const profile = await AutomationProfile.findOne({ userId: req.user.id }).select('autoApplyMode').lean();

      let applyResult = null;
      if (profile && profile.autoApplyMode === 'full_auto' && matchResult.matchedCount > 0) {
        applyResult = await processAutoApplyForUser(req.user.id);
      }

      return { matchResult, applyResult };
    });

    return res.json(payload);
  })
);

router.post(
  '/run-apply',
  automationTriggerLimiter,
  asyncRoute(async (req, res) => {
    const applyResult = await withUserAutomationLock(req.user.id, () =>
      processAutoApplyForUser(req.user.id, { force: true })
    );
    return res.json(applyResult);
  })
);

module.exports = router;
