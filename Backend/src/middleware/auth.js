const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { ENV } = require('../config/env');
const { isAdminEmail } = require('./adminAuth');

function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, ENV.JWT_SECRET, { expiresIn: '24h' });
}

/**
 * Reads "Authorization: Bearer <token>", verifies JWT, validates subject ID,
 * checks DB email verification status (exempting ADMIN_EMAIL), and attaches req.user & req.userId.
 */
function createAuthMiddleware({ allowUnverified = false } = {}) {
  return async function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Not signed in.' });
    }
    try {
      const decoded = jwt.verify(token, ENV.JWT_SECRET);
      const subjectId = decoded && typeof decoded.sub === 'string' ? decoded.sub : '';
      if (!mongoose.isValidObjectId(subjectId)) {
        return res.status(401).json({ error: 'Invalid session token.' });
      }

      req.userId = subjectId;
      req.user = { id: subjectId };

      // Verify email status from DB when connected (or when mocked in unit tests)
      const shouldVerifyDb =
        mongoose.connection.readyState === 1 || User.findById !== mongoose.Model.findById;
      if (shouldVerifyDb) {
        const user = await User.findById(subjectId).select('email emailVerified').lean();
        if (!user) {
          return res.status(401).json({ error: 'Account not found or session expired.' });
        }
        req.user.email = user.email || '';
        req.user.emailVerified = Boolean(user.emailVerified);
        if (!allowUnverified && !user.emailVerified && !isAdminEmail(user.email)) {
          return res.status(403).json({
            code: 'EMAIL_NOT_VERIFIED',
            error: 'Please verify your email address before logging in.',
            message: 'Please verify your email address before logging in.',
          });
        }
      }

      return next();
    } catch {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
  };
}

const requireAuth = createAuthMiddleware({ allowUnverified: false });
const requireAuthAllowUnverified = createAuthMiddleware({ allowUnverified: true });

module.exports = { signToken, requireAuth, requireAuthAllowUnverified };
