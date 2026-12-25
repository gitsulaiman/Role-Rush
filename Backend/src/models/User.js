const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    password: { type: String, required: true }, // bcrypt hash, never the plain password
    consentAccepted: { type: Boolean, required: true, default: false },
    consentVersion: { type: String, trim: true, default: 'v1.0', maxlength: 20 },
    consentTimestamp: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

module.exports = mongoose.model('User', userSchema);
