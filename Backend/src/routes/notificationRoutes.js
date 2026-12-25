const express = require('express');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');
const { validateBody, validateObjectId, asyncRoute } = require('../middleware/validate');
const { notificationReadSchema } = require('../validators/schemas');
const { subscribeUserNotifications } = require('../services/notificationEvents');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('jobId', 'company role status automationStatus matchScore jobUrl sourcePlatform'),
      Notification.countDocuments({ userId: req.user.id, isRead: false }),
    ]);

    return res.json({ notifications, unreadCount });
  })
);

router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write('event: connected\ndata: {"status":"ok"}\n\n');

  const unsubscribe = subscribeUserNotifications(req.user.id, (notification) => {
    res.write(`event: notification\ndata: ${JSON.stringify(notification)}\n\n`);
  });

  const keepAlive = setInterval(() => {
    res.write(': keep-alive\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

router.patch(
  '/read-all',
  asyncRoute(async (req, res) => {
    const now = new Date();
    const result = await Notification.updateMany(
      { userId: req.user.id, isRead: false },
      { $set: { isRead: true, readAt: now } }
    );
    return res.json({ modifiedCount: result.modifiedCount || 0 });
  })
);

router.patch(
  '/:id/read',
  validateObjectId('id'),
  validateBody(notificationReadSchema),
  asyncRoute(async (req, res) => {
    const isRead = req.body.isRead;
    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { $set: { isRead, readAt: isRead ? new Date() : null } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Notification not found.' });
    return res.json(updated);
  })
);

module.exports = router;
