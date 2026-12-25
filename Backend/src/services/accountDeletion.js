const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Application = require('../models/Application');
const AutomationProfile = require('../models/AutomationProfile');
const ApplicantVault = require('../models/ApplicantVault');
const Notification = require('../models/Notification');

async function performCascadeDelete(userId, session = null) {
  const opts = session ? { session } : {};
  await Promise.all([
    ApplicantVault.deleteMany({ userId }, opts),
    AutomationProfile.deleteMany({ userId }, opts),
    Application.deleteMany({ user: userId }, opts),
    Notification.deleteMany({ userId }, opts),
    User.deleteOne({ _id: userId }, opts),
  ]);
}

async function executeCascadeWithOptionalTransaction(userId) {
  let session = null;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await performCascadeDelete(userId, session);
    });
  } catch (err) {
    // Standalone MongoDB instances (non-replica set) do not support transactions; fall back safely
    const msg = String(err?.message || '');
    const isUnsupportedTx =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      /replica set|Transaction numbers are only allowed/i.test(msg);
    if (!isUnsupportedTx) {
      throw err;
    }
    await performCascadeDelete(userId, null);
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}

/**
 * Verifies current password (or explicit "DELETE" for passwordless accounts),
 * permanently wipes all records scoped to req.user.id across all collections,
 * clears auth cookies, and logs a non-PII audit event.
 */
async function deleteUserAccountCascade(req, res) {
  const userId = req.user.id;
  const user = await User.findById(userId).select('_id password');
  if (!user) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  const { password, confirmation } = req.body || {};
  if (user.password) {
    if (!password || !(await bcrypt.compare(password, user.password))) {
      return res.status(403).json({ error: 'Invalid password. Account deletion canceled.' });
    }
  } else if (confirmation !== 'DELETE') {
    return res.status(400).json({ error: 'Type DELETE to confirm account deletion.' });
  }

  await executeCascadeWithOptionalTransaction(userId);

  res.clearCookie('token', { httpOnly: true, sameSite: 'lax' });
  res.clearCookie('jt_token', { httpOnly: true, sameSite: 'lax' });
  res.clearCookie('connect.sid', { httpOnly: true, sameSite: 'lax' });

  console.info('[audit] Account deleted for userId:', userId);

  return res.status(200).json({
    deleted: true,
    message: 'Your account and all data have been permanently deleted.',
  });
}

module.exports = { deleteUserAccountCascade, performCascadeDelete };
