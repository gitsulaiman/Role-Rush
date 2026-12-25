const User = require('../models/User');
const { ENV } = require('../config/env');

function isAdminEmail(email) {
  const adminEmail = ENV.ADMIN_EMAIL;
  if (!adminEmail || !email) return false;
  return String(email).toLowerCase().trim() === adminEmail;
}

/**
 * Strict admin gate running after requireAuth.
 * Fetches the live user email from MongoDB and verifies an exact case-insensitive match with ADMIN_EMAIL.
 */
async function requireAdmin(req, res, next) {
  try {
    const adminEmail = ENV.ADMIN_EMAIL;
    if (!adminEmail) {
      return res.status(403).json({ error: 'Forbidden: Admin access is not configured.' });
    }
    const user = await User.findById(req.user.id).select('email').lean();
    if (!user?.email) {
      return res.status(403).json({ error: 'Forbidden: Admin access required.' });
    }
    req.user.email = user.email;
    if (!isAdminEmail(user.email)) {
      return res.status(403).json({ error: 'Forbidden: Admin access required.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireAdmin, isAdminEmail };
