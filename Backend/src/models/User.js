const mongoose = require('mongoose');

const AUTH_PROVIDERS = ['local', 'google'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    password: { type: String, default: '' }, // bcrypt hash for local accounts; empty for Google-only accounts
    authProvider: { type: String, enum: AUTH_PROVIDERS, default: 'local' },
    googleId: { type: String, trim: true, default: '' },
    emailVerified: { type: Boolean, default: false },
    verificationTokenHash: { type: String, default: '', select: false },
    verificationTokenExpires: { type: Date, default: null, select: false },
    consentAccepted: { type: Boolean, required: true, default: false },
    consentVersion: { type: String, trim: true, default: 'v1.0', maxlength: 20 },
    consentTimestamp: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index(
  { googleId: 1 },
  {
    unique: true,
    partialFilterExpression: { googleId: { $type: 'string', $gt: '' } },
  }
);
userSchema.index(
  { verificationTokenHash: 1 },
  {
    partialFilterExpression: { verificationTokenHash: { $type: 'string', $gt: '' } },
  }
);
userSchema.index({ createdAt: -1 });
userSchema.index({ lastActiveAt: -1 });

module.exports = mongoose.model('User', userSchema);
module.exports.AUTH_PROVIDERS = AUTH_PROVIDERS;
