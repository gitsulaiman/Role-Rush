const mongoose = require('mongoose');

const REMOTE_PREFERENCES = ['any', 'remote_only', 'hybrid', 'onsite'];
const AUTO_APPLY_MODES = ['full_auto', 'review_queue'];
const JOB_PROVIDERS = [
  'remotive',
  'arbeitnow',
  'greenhouse',
  'lever',
  'ashby',
  'jsearch',
  'serpapi',
  'adzuna',
];
const MAX_DAILY_AUTO_APPLIES = 10;

const automationProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    enabled: { type: Boolean, default: false },
    targetJobTitles: { type: [String], default: [] },
    requiredSkills: { type: [String], default: [] },
    excludedSkills: { type: [String], default: [] },
    preferredLocations: { type: [String], default: [] },
    country: { type: String, trim: true, lowercase: true, default: 'in' },
    remotePreference: { type: String, enum: REMOTE_PREFERENCES, default: 'any' },
    minMatchScore: { type: Number, min: 0, max: 100, default: 70 },
    autoApplyMode: { type: String, enum: AUTO_APPLY_MODES, default: 'review_queue' },
    dailyApplicationCap: {
      type: Number,
      min: 1,
      max: MAX_DAILY_AUTO_APPLIES,
      default: MAX_DAILY_AUTO_APPLIES,
    },
    applicationsToday: {
      count: { type: Number, default: 0, min: 0 },
      dateKey: { type: String, default: '' },
    },
    enabledProviders: {
      type: [String],
      enum: JOB_PROVIDERS,
      default: ['greenhouse', 'lever', 'ashby', 'remotive', 'arbeitnow', 'jsearch', 'serpapi', 'adzuna'],
    },
    greenhouseBoards: { type: [String], default: [] },
    leverSites: { type: [String], default: [] },
    ashbyBoards: { type: [String], default: [] },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      onMatched: { type: Boolean, default: true },
      onAutoApplied: { type: Boolean, default: true },
      onManualActionRequired: { type: Boolean, default: true },
    },
    lastMatchedAt: { type: Date, default: null },
    lastAutoApplyAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

automationProfileSchema.index({ userId: 1 }, { unique: true });
automationProfileSchema.index({ enabled: 1 });
automationProfileSchema.index({ updatedAt: -1 });

const AutomationProfile = mongoose.model('AutomationProfile', automationProfileSchema);

module.exports = AutomationProfile;
module.exports.REMOTE_PREFERENCES = REMOTE_PREFERENCES;
module.exports.AUTO_APPLY_MODES = AUTO_APPLY_MODES;
module.exports.JOB_PROVIDERS = JOB_PROVIDERS;
module.exports.MAX_DAILY_AUTO_APPLIES = MAX_DAILY_AUTO_APPLIES;
