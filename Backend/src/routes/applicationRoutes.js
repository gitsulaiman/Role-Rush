const express = require('express');
const Application = require('../models/Application');
const { STATUSES, AUTOMATION_STATUSES, enforceUserApplicationCap } = require('../models/Application');
const { requireAuth } = require('../middleware/auth');
const { validateBody, validateObjectId, asyncRoute } = require('../middleware/validate');
const { automationTriggerLimiter } = require('../middleware/rateLimiters');
const { createApplicationSchema, updateApplicationSchema } = require('../validators/schemas');
const { applySingleApplicationForUser } = require('../services/autoApplyWorker');
const { withUserAutomationLock } = require('../services/taskQueue');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const filter = { user: req.user.id };
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) {
      filter.status = req.query.status;
    }
    if (
      typeof req.query.automationStatus === 'string' &&
      AUTOMATION_STATUSES.includes(req.query.automationStatus)
    ) {
      filter.automationStatus = req.query.automationStatus;
    }
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 50;
    const rawSkip = Number.parseInt(String(req.query.skip || '0'), 10);
    const skip = Number.isFinite(rawSkip) && rawSkip >= 0 ? rawSkip : 0;

    const apps = await Application.find(filter)
      .select(
        '_id company role status appliedOn notes jobUrl externalId provider sourcePlatform applyType coverNote location remote matchScore matchReasons applicationSource automationStatus failureReason appliedViaAutomationAt createdAt updatedAt'
      )
      .sort({ appliedOn: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
    return res.json(apps);
  })
);

router.post(
  '/',
  validateBody(createApplicationSchema),
  asyncRoute(async (req, res) => {
    const { company, role, status, appliedOn, notes, jobUrl, location, remote } = req.body;
    const created = await Application.create({
      user: req.user.id,
      company,
      role,
      status,
      appliedOn: appliedOn || new Date(),
      notes,
      jobUrl,
      location,
      remote,
      applicationSource: 'manual',
      automationStatus: 'none',
    });
    await enforceUserApplicationCap(req.user.id);
    return res.status(201).json(created);
  })
);

router.put(
  '/:id',
  validateObjectId('id'),
  validateBody(updateApplicationSchema),
  asyncRoute(async (req, res) => {
    const allowedFields = {};
    for (const key of ['company', 'role', 'status', 'appliedOn', 'notes', 'jobUrl', 'location', 'remote']) {
      if (req.body[key] !== undefined) {
        allowedFields[key] = req.body[key];
      }
    }

    const updated = await Application.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { $set: allowedFields },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Application not found.' });
    return res.json(updated);
  })
);

router.delete(
  '/:id',
  validateObjectId('id'),
  asyncRoute(async (req, res) => {
    const deleted = await Application.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Application not found.' });
    return res.json({ deleted: true });
  })
);

router.post(
  '/:id/approve',
  validateObjectId('id'),
  automationTriggerLimiter,
  asyncRoute(async (req, res) => {
    const result = await withUserAutomationLock(req.user.id, () =>
      applySingleApplicationForUser(req.user.id, req.params.id)
    );
    return res.json(result);
  })
);

router.post(
  '/:id/dismiss',
  validateObjectId('id'),
  asyncRoute(async (req, res) => {
    const updated = await Application.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { $set: { automationStatus: 'dismissed' } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Application not found.' });
    return res.json(updated);
  })
);

router.post(
  '/:id/mark-manual-done',
  validateObjectId('id'),
  asyncRoute(async (req, res) => {
    const updated = await Application.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      {
        $set: {
          status: 'Applied',
          automationStatus: 'applied',
          failureReason: '',
          appliedOn: new Date(),
        },
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Application not found.' });
    return res.json(updated);
  })
);

module.exports = router;
