const Notification = require('../models/Notification');
const { MAX_NOTIFICATIONS_PER_USER } = require('../models/Notification');
const { emitNotification } = require('./notificationEvents');
const { sendExternalEmail } = require('./emailService');

function shouldNotifyForType(preferences = {}, type) {
  if (type === 'matched') return preferences.onMatched !== false;
  if (type === 'auto_applied' || type === 'auto_apply_success') {
    return preferences.onAutoApplied !== false;
  }
  if (type === 'manual_action_required') return preferences.onManualActionRequired !== false;
  return true;
}

async function enforceUserNotificationCap(userId, cap = MAX_NOTIFICATIONS_PER_USER) {
  const count = await Notification.countDocuments({ userId });
  if (count <= cap) return 0;

  const excess = count - cap;
  const oldest = await Notification.find({ userId })
    .sort({ createdAt: 1 })
    .limit(excess)
    .select('_id');

  if (oldest.length === 0) return 0;
  const res = await Notification.deleteMany({
    _id: { $in: oldest.map((n) => n._id) },
    userId,
  });
  return res.deletedCount || 0;
}

/**
 * Dispatches an in-app notification (capped at 50 per user), emits an SSE event,
 * and sends optional email notification based on user preferences.
 */
async function dispatchNotification({
  userId,
  type,
  jobId = null,
  title,
  message,
  actionUrl = '',
  userEmail = '',
  preferences = {},
}) {
  if (!shouldNotifyForType(preferences, type)) {
    return null;
  }

  let created = null;
  if (preferences.inApp !== false) {
    created = await Notification.create({
      userId,
      type,
      jobId,
      title,
      message,
      actionUrl,
      isRead: false,
    });
    await enforceUserNotificationCap(userId, MAX_NOTIFICATIONS_PER_USER).catch(() => {});
    emitNotification(userId, created.toObject ? created.toObject() : created);
  }

  if (preferences.email === true && userEmail) {
    try {
      const textBody = actionUrl ? `${message}\n\nDirect link: ${actionUrl}` : message;
      await sendExternalEmail({
        to: userEmail,
        subject: `[RoleRush] ${title}`,
        text: textBody,
      });
    } catch (err) {
      console.warn('[notifications] External email dispatch failed:', err.message);
    }
  }

  return created;
}

module.exports = { dispatchNotification, enforceUserNotificationCap };
