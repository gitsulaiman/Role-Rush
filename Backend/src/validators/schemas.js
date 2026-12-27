const { z } = require('zod');
const { STATUSES } = require('../models/Application');
const { REMOTE_PREFERENCES, AUTO_APPLY_MODES, JOB_PROVIDERS } = require('../models/AutomationProfile');
const { validateExternalUrl } = require('../utils/urlValidator');
const { validateStrictEmail, normalizeEmail } = require('../utils/emailValidator');

const safeOptionalUrl = z
  .string()
  .trim()
  .max(1000)
  .optional()
  .default('')
  .refine(
    (val) => {
      if (!val) return true;
      try {
        validateExternalUrl(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid public http/https URL.' }
  );

const slugArraySchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Board/site slug must only contain letters, numbers, hyphens, or underscores.')
  )
  .max(20);

const stringTagArray = (maxItems = 30, maxLen = 80) =>
  z.array(z.string().trim().min(1).max(maxLen)).max(maxItems);

const strictEmailSchema = z
  .string()
  .max(254)
  .superRefine((val, ctx) => {
    const check = validateStrictEmail(val);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.reason,
      });
    }
  })
  .transform((val) => normalizeEmail(val));

const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(120),
    email: strictEmailSchema,
    password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
    consentAccepted: z
      .boolean()
      .refine((v) => v === true, {
        message: 'You must agree to the Terms, Privacy Policy, and explicit consent to register.',
      }),
    consentVersion: z.string().trim().max(20).optional().default('v1.0'),
  })
  .strict();

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Valid email is required.')
    .max(254)
    .transform((val) => normalizeEmail(val)),
  password: z.string().min(1, 'Password is required.').max(128),
});

const createApplicationSchema = z
  .object({
    company: z.string().trim().min(1, 'Company is required.').max(200),
    role: z.string().trim().min(1, 'Role is required.').max(200),
    status: z.enum(STATUSES).optional().default('Applied'),
    appliedOn: z.coerce.date().optional(),
    notes: z.string().trim().max(5000).optional().default(''),
    jobUrl: safeOptionalUrl,
    location: z.string().trim().max(200).optional().default(''),
    remote: z.boolean().optional().default(false),
  })
  .strict();

const updateApplicationSchema = z
  .object({
    company: z.string().trim().min(1).max(200).optional(),
    role: z.string().trim().min(1).max(200).optional(),
    status: z.enum(STATUSES).optional(),
    appliedOn: z.coerce.date().optional(),
    notes: z.string().trim().max(5000).optional(),
    jobUrl: safeOptionalUrl.optional(),
    location: z.string().trim().max(200).optional(),
    remote: z.boolean().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one valid field must be provided for update.',
  });

const automationProfileSchema = z
  .object({
    enabled: z.boolean().optional(),
    targetJobTitles: stringTagArray(25, 100).optional(),
    requiredSkills: stringTagArray(40, 60).optional(),
    excludedSkills: stringTagArray(40, 60).optional(),
    preferredLocations: stringTagArray(25, 100).optional(),
    country: z.string().trim().toLowerCase().min(2).max(5).optional(),
    remotePreference: z.enum(REMOTE_PREFERENCES).optional(),
    minMatchScore: z.number().int().min(0).max(100).optional(),
    autoApplyMode: z.enum(AUTO_APPLY_MODES).optional(),
    dailyApplicationCap: z.number().int().min(1).max(10).optional(),
    enabledProviders: z.array(z.enum(JOB_PROVIDERS)).min(1).max(9).optional(),
    greenhouseBoards: slugArraySchema.optional(),
    leverSites: slugArraySchema.optional(),
    ashbyBoards: slugArraySchema.optional(),
    notificationPreferences: z
      .object({
        inApp: z.boolean().optional(),
        email: z.boolean().optional(),
        onMatched: z.boolean().optional(),
        onAutoApplied: z.boolean().optional(),
        onManualActionRequired: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const applicantVaultSchema = z
  .object({
    fullName: z.string().trim().max(120).optional(),
    email: z
      .string()
      .trim()
      .max(254)
      .optional()
      .refine((v) => !v || z.string().email().safeParse(v).success, { message: 'Valid email is required.' }),
    phone: z
      .string()
      .trim()
      .max(20)
      .optional()
      .refine(
        (v) => !v || /^(\+91[\s-]?)?[6-9]\d{9}$/.test(v),
        { message: 'Enter a valid 10-digit Indian mobile number (starting with +91).' }
      )
      .transform((v) => {
        if (!v) return v;
        const digits = v.replace(/\D/g, '').slice(-10);
        return `+91 ${digits}`;
      }),
    location: z.string().trim().max(200).optional(),
    resumeText: z.string().max(8000).optional(),
    resumeFileUrl: safeOptionalUrl.optional(),
    portfolioUrl: safeOptionalUrl.optional(),
    linkedinUrl: safeOptionalUrl.optional(),
    githubUrl: safeOptionalUrl.optional(),
    workAuthorization: z.string().trim().max(200).optional(),
    yearsOfExperience: z.number().min(0).max(70).optional(),
    skills: stringTagArray(50, 60).optional(),
    education: z.string().trim().max(5000).optional(),
    projectsOrExperience: z.string().trim().max(15000).optional(),
    screeningAnswers: z
      .array(
        z
          .object({
            questionKey: z.string().trim().min(1).max(100),
            questionLabel: z.string().trim().max(300).optional().default(''),
            answer: z.string().trim().min(1).max(2000),
          })
          .strict()
      )
      .max(50)
      .optional(),
    sessionTokens: z.string().max(20000).optional(),
    clearSessionTokens: z.boolean().optional(),
    consentAccepted: z.boolean().optional(),
    consentVersion: z.string().trim().max(20).optional(),
  })
  .strict();

const notificationReadSchema = z
  .object({
    isRead: z.boolean().optional().default(true),
  })
  .strict();

const googleAuthSchema = z
  .object({
    credential: z.string().trim().min(10, 'Google credential token is required.').max(4096),
    consentAccepted: z.boolean().optional().default(false),
    consentVersion: z.string().trim().max(20).optional().default('v1.0'),
  })
  .strict();

const resendVerificationSchema = z
  .object({
    email: strictEmailSchema,
  })
  .strict();

const deleteAccountSchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
    confirmation: z.string().trim().max(20).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.password) || data.confirmation === 'DELETE', {
    message: 'Current password is required to confirm permanent account deletion.',
  });

module.exports = {
  registerSchema,
  loginSchema,
  googleAuthSchema,
  resendVerificationSchema,
  deleteAccountSchema,
  createApplicationSchema,
  updateApplicationSchema,
  automationProfileSchema,
  applicantVaultSchema,
  notificationReadSchema,
};
