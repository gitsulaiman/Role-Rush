const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ApplicantVault = require('../models/ApplicantVault');
const { ENV } = require('../config/env');
const { requireAuth, requireAuthAllowUnverified, signToken } = require('../middleware/auth');
const { validateBody, asyncRoute } = require('../middleware/validate');
const { authLimiter, accountDeletionLimiter } = require('../middleware/rateLimiters');
const {
  registerSchema,
  loginSchema,
  googleAuthSchema,
  resendVerificationSchema,
  deleteAccountSchema,
} = require('../validators/schemas');
const { deleteUserAccountCascade } = require('../services/accountDeletion');
const { verifyGoogleIdToken } = require('../services/googleAuth');
const { sendVerificationEmail } = require('../services/emailService');
const { isAdminEmail } = require('../middleware/adminAuth');
const { validateStrictEmail, verifyEmailMxRecord, normalizeEmail } = require('../utils/emailValidator');

const router = express.Router();

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

function createEmailVerificationToken() {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expires = new Date(Date.now() + VERIFICATION_TTL_MS);
  return { rawToken, tokenHash, expires };
}

function buildVerificationUrl(rawToken) {
  const base = ENV.PRIMARY_FRONTEND_ORIGIN.replace(/\/+$/, '');
  return `${base}/verify-email?token=${encodeURIComponent(rawToken)}`;
}

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  emailVerified: Boolean(user.emailVerified),
  authProvider: user.authProvider || 'local',
  hasPassword: Boolean(user.password),
  isAdmin: isAdminEmail(user.email),
  consentAccepted: Boolean(user.consentAccepted),
  consentVersion: user.consentVersion || 'v1.0',
  consentTimestamp: user.consentTimestamp || null,
});

router.get('/providers', (req, res) => {
  return res.json({
    googleEnabled: Boolean(ENV.GOOGLE_CLIENT_ID),
    googleClientId: ENV.GOOGLE_CLIENT_ID || null,
  });
});

async function handleRegister(req, res) {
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
  const { rawToken, tokenHash, expires } = createEmailVerificationToken();

  const user = await User.create({
    name,
    email: normalizedEmail,
    password: passwordHash,
    authProvider: 'local',
    emailVerified: false,
    verificationTokenHash: tokenHash,
    verificationTokenExpires: expires,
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

  const verificationUrl = buildVerificationUrl(rawToken);
  const mailResult = await sendVerificationEmail({
    to: normalizedEmail,
    name,
    verificationUrl,
  });

  return res.status(201).json({
    requiresVerification: true,
    emailVerified: false,
    emailSent: Boolean(mailResult?.sent),
    email: normalizedEmail,
    message: mailResult?.sent
      ? 'Account created! Please check your email inbox to verify your account before signing in.'
      : 'Account created! Please verify your email address before signing in.',
  });
}

router.post('/register', authLimiter, validateBody(registerSchema), asyncRoute(handleRegister));
router.post('/signup', authLimiter, validateBody(registerSchema), asyncRoute(handleRegister));

router.get(
  '/verify-email',
  authLimiter,
  asyncRoute(async (req, res) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!rawToken || rawToken.length > 256 || !/^[a-f0-9]+$/i.test(rawToken)) {
      return res.status(400).json({
        code: 'INVALID_OR_EXPIRED_TOKEN',
        error: 'Verification link is invalid or malformed.',
      });
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const user = await User.findOne({
      verificationTokenHash: tokenHash,
      verificationTokenExpires: { $gt: now },
    })
      .select('_id email emailVerified')
      .lean();

    if (!user) {
      return res.status(400).json({
        code: 'INVALID_OR_EXPIRED_TOKEN',
        error: 'Verification link is invalid or has expired. Please request a new one.',
      });
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          emailVerified: true,
          verificationTokenHash: '',
          verificationTokenExpires: null,
          lastActiveAt: now,
        },
      }
    );

    return res.json({
      verified: true,
      message: 'Email verified successfully! You can now sign in to RoleRush.',
    });
  })
);

router.post(
  '/resend-verification',
  authLimiter,
  validateBody(resendVerificationSchema),
  asyncRoute(async (req, res) => {
    const normalizedEmail = normalizeEmail(req.body.email);
    const user = await User.findOne({ email: normalizedEmail })
      .select('_id name email emailVerified')
      .lean();

    if (!user) {
      return res.json({
        sent: true,
        message: 'If an unverified account exists for that email, a verification link has been sent.',
      });
    }

    if (user.emailVerified) {
      return res.json({
        sent: false,
        alreadyVerified: true,
        message: 'Your email is already verified. You can sign in now.',
      });
    }

    const { rawToken, tokenHash, expires } = createEmailVerificationToken();
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          verificationTokenHash: tokenHash,
          verificationTokenExpires: expires,
        },
      }
    );

    const verificationUrl = buildVerificationUrl(rawToken);
    const mailResult = await sendVerificationEmail({
      to: user.email,
      name: user.name,
      verificationUrl,
    });

    return res.json({
      sent: Boolean(mailResult?.sent),
      message: mailResult?.sent
        ? 'Verification email sent! Please check your inbox (and spam folder).'
        : 'Email service is not configured on this server yet. You can verify instantly using Google Sign-In.',
    });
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
      .select('_id name email password authProvider emailVerified consentAccepted consentVersion consentTimestamp')
      .lean();
    if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!user.emailVerified && !isAdminEmail(user.email)) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before logging in.',
        error: 'Please verify your email address before logging in.',
      });
    }
    const now = new Date();
    User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now, lastActiveAt: now } }).catch(() => {});
    return res.json({ token: signToken(user), user: publicUser(user) });
  })
);

router.post(
  '/google',
  authLimiter,
  validateBody(googleAuthSchema),
  asyncRoute(async (req, res) => {
    let googleUser;
    try {
      googleUser = await verifyGoogleIdToken(req.body.credential);
    } catch (err) {
      return res.status(err?.statusCode || 401).json({
        error: err?.message || 'Could not verify Google sign-in token.',
      });
    }

    const now = new Date();
    const existing = await User.findOne({
      $or: [{ googleId: googleUser.googleId }, { email: googleUser.email }],
    })
      .select('_id name email password authProvider googleId emailVerified consentAccepted consentVersion consentTimestamp')
      .lean();

    if (existing) {
      const updateSet = {
        emailVerified: true,
        authProvider: 'google',
        verificationTokenHash: '',
        verificationTokenExpires: null,
        lastLoginAt: now,
        lastActiveAt: now,
      };
      if (!existing.googleId) {
        updateSet.googleId = googleUser.googleId;
      }
      await User.updateOne({ _id: existing._id }, { $set: updateSet });
      const merged = { ...existing, ...updateSet };
      return res.json({ token: signToken(merged), user: publicUser(merged) });
    }

    if (req.body.consentAccepted !== true) {
      return res.status(409).json({
        error: 'Please tick the Terms & Consent checkbox to create your RoleRush account with Google.',
        needsConsent: true,
      });
    }

    const user = await User.create({
      name: googleUser.name,
      email: googleUser.email,
      password: '',
      authProvider: 'google',
      googleId: googleUser.googleId,
      emailVerified: true,
      consentAccepted: true,
      consentVersion: req.body.consentVersion || 'v1.0',
      consentTimestamp: now,
      lastLoginAt: now,
      lastActiveAt: now,
    });
    await ApplicantVault.create({
      userId: user._id,
      fullName: googleUser.name,
      email: googleUser.email,
      consentAccepted: true,
      consentVersion: req.body.consentVersion || 'v1.0',
      consentTimestamp: now,
    }).catch(() => {});

    return res.status(201).json({ token: signToken(user), user: publicUser(user) });
  })
);

router.post(
  '/verify-google',
  requireAuthAllowUnverified,
  authLimiter,
  validateBody(googleAuthSchema),
  asyncRoute(async (req, res) => {
    let googleUser;
    try {
      googleUser = await verifyGoogleIdToken(req.body.credential);
    } catch (err) {
      return res.status(err?.statusCode || 401).json({
        error: err?.message || 'Could not verify Google token.',
      });
    }

    const current = await User.findById(req.user.id)
      .select('_id name email password authProvider googleId emailVerified consentAccepted consentVersion consentTimestamp')
      .lean();
    if (!current) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (normalizeEmail(current.email) !== googleUser.email) {
      return res.status(403).json({
        error: 'Please choose the Google account matching your registered RoleRush email address.',
      });
    }

    await User.updateOne(
      { _id: current._id },
      {
        $set: {
          emailVerified: true,
          googleId: googleUser.googleId,
          verificationTokenHash: '',
          verificationTokenExpires: null,
          lastActiveAt: new Date(),
        },
      }
    );
    const updated = { ...current, emailVerified: true, googleId: googleUser.googleId };
    return res.json({ verified: true, user: publicUser(updated) });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.user.id)
      .select('_id name email password authProvider emailVerified consentAccepted consentVersion consentTimestamp')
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
