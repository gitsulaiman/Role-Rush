const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ApplicantVault = require('../models/ApplicantVault');
const { requireAuth, signToken } = require('../middleware/auth');
const { validateBody, asyncRoute } = require('../middleware/validate');
const { authLimiter, accountDeletionLimiter } = require('../middleware/rateLimiters');
const { registerSchema, loginSchema, deleteAccountSchema } = require('../validators/schemas');
const { deleteUserAccountCascade } = require('../services/accountDeletion');
const { isAdminEmail } = require('../middleware/adminAuth');
const { validateStrictEmail, verifyEmailMxRecord, normalizeEmail } = require('../utils/emailValidator');

const router = express.Router();

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  emailVerified: Boolean(user.emailVerified),
  isAdmin: isAdminEmail(user.email),
  consentAccepted: Boolean(user.consentAccepted),
  consentVersion: user.consentVersion || 'v1.0',
  consentTimestamp: user.consentTimestamp || null,
});

router.post(
  '/register',
  authLimiter,
  validateBody(registerSchema),
  asyncRoute(async (req, res) => {
    const { name, email, password, consentVersion } = req.body;
    const emailCheck = validateStrictEmail(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ error: emailCheck.reason });
    }
    const mxCheck = await verifyEmailMxRecord(emailCheck.domain, 2000);
    if (!mxCheck.valid) {
      return res.status(400).json({ error: mxCheck.reason });
    }

    const normalizedEmail = emailCheck.email;
    const existing = await User.findOne({ email: normalizedEmail }).select('_id').lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const now = new Date();
    const user = await User.create({
      name,
      email: normalizedEmail,
      password: passwordHash,
      emailVerified: false,
      consentAccepted: true,
      consentVersion: consentVersion || 'v1.0',
      consentTimestamp: now,
      lastLoginAt: now,
      lastActiveAt: now,
    });
    await ApplicantVault.create({
      userId: user._id,
      fullName: name,
      email: normalizedEmail,
      consentAccepted: true,
      consentVersion: consentVersion || 'v1.0',
      consentTimestamp: now,
    }).catch(() => {});

    return res.status(201).json({ token: signToken(user), user: publicUser(user) });
  })
);

router.post(
  '/login',
  authLimiter,
  validateBody(loginSchema),
  asyncRoute(async (req, res) => {
    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail })
      .select('_id name email password emailVerified consentAccepted consentVersion consentTimestamp')
      .lean();
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const now = new Date();
    User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now, lastActiveAt: now } }).catch(() => {});
    return res.json({ token: signToken(user), user: publicUser(user) });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.user.id)
      .select('_id name email emailVerified consentAccepted consentVersion consentTimestamp')
      .lean();
    if (!user) return res.status(404).json({ error: 'User not found.' });
    User.updateOne({ _id: user._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
    return res.json({ user: publicUser(user) });
  })
);

router.delete(
  '/account',
  requireAuth,
  accountDeletionLimiter,
  validateBody(deleteAccountSchema),
  asyncRoute(deleteUserAccountCascade)
);

module.exports = router;
