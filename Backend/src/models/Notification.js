const mongoose = require('mongoose');

const NOTIFICATION_TYPES = [
  'matched',
  'auto_applied',
  'auto_apply_success',
  'manual_action_required',
];
const MAX_NOTIFICATIONS_PER_USER = 50;

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      default: null,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    actionUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

// TTL index: auto-clean all notifications 30 days (2592000s) after creation
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2592000 });

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;
module.exports.NOTIFICATION_TYPES = NOTIFICATION_TYPES;
module.exports.MAX_NOTIFICATIONS_PER_USER = MAX_NOTIFICATIONS_PER_USER;
module.exports.MAX_NOTIFICATIONS_PER_USER = MAX_NOTIFICATIONS_PER_USER;
