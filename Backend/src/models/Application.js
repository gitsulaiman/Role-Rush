const mongoose = require('mongoose');

const STATUSES = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'];
const APPLICATION_SOURCES = ['manual', 'auto'];
const AUTOMATION_STATUSES = [
  'none',
  'queued',
  'ready_for_handoff',
  'applied',
  'needs_manual_action',
  'dismissed',
];
const APPLY_TYPES = ['manual', 'auto_ats', 'portal_handoff'];
const MAX_JOBS_PER_USER = 100;
const MAX_DESCRIPTION_CHARS = 1500;

const applicationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    company: { type: String, required: true, trim: true, maxlength: 200 },
    role: { type: String, required: true, trim: true, maxlength: 200 },
    status: { type: String, enum: STATUSES, default: 'Applied' },
    appliedOn: { type: Date, default: Date.now },
    notes: { type: String, default: '', maxlength: 5000 },

    // Job matching, platform routing & auto-apply metadata
    jobUrl: { type: String, trim: true, default: '' },
    externalId: { type: String, trim: true, default: '' },
    provider: { type: String, trim: true, default: 'manual' },
    sourcePlatform: { type: String, trim: true, default: 'Manual', maxlength: 60 },
    applyType: { type: String, enum: APPLY_TYPES, default: 'manual' },
    coverNote: { type: String, default: '', maxlength: 1000 },
    location: { type: String, trim: true, default: '' },
    remote: { type: Boolean, default: false },
    description: { type: String, default: '', maxlength: MAX_DESCRIPTION_CHARS },
    matchScore: { type: Number, min: 0, max: 100, default: null },
    matchReasons: { type: [String], default: [] },
    applicationSource: { type: String, enum: APPLICATION_SOURCES, default: 'manual' },
    automationStatus: { type: String, enum: AUTOMATION_STATUSES, default: 'none' },
    failureReason: { type: String, default: '', maxlength: 1000 },
    appliedViaAutomationAt: { type: Date, default: null },
    dismissedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

applicationSchema.pre('validate', function truncateDescription() {
  if (typeof this.description === 'string' && this.description.length > MAX_DESCRIPTION_CHARS) {
    this.description = this.description.slice(0, MAX_DESCRIPTION_CHARS);
  }
  if (this.automationStatus === 'dismissed' && !this.dismissedAt) {
    this.dismissedAt = new Date();
  }
});

// Prevent duplicate external job URLs and provider externalIds per user when non-empty
applicationSchema.index(
  { user: 1, jobUrl: 1 },
  {
    unique: true,
    partialFilterExpression: { jobUrl: { $type: 'string', $gt: '' } },
  }
);
applicationSchema.index(
  { user: 1, provider: 1, externalId: 1 },
  {
    unique: true,
    partialFilterExpression: { externalId: { $type: 'string', $gt: '' } },
  }
);
applicationSchema.index({ user: 1, createdAt: -1 });
applicationSchema.index({ user: 1, status: 1, createdAt: -1 });
applicationSchema.index({ user: 1, appliedOn: -1, createdAt: -1 });
applicationSchema.index({ user: 1, automationStatus: 1, appliedOn: -1 });
applicationSchema.index({ user: 1, sourcePlatform: 1 });

// TTL index: auto-clean dismissed/expired job records after 30 days (2592000s)
applicationSchema.index(
  { dismissedAt: 1 },
  {
    expireAfterSeconds: 2592000,
    partialFilterExpression: { automationStatus: 'dismissed' },
  }
);

const Application = mongoose.model('Application', applicationSchema);

/**
 * Enforces the 100-job per-user cap by pruning oldest dismissed or low-match unapplied jobs.
 */
async function enforceUserApplicationCap(userId, cap = MAX_JOBS_PER_USER) {
  const total = await Application.countDocuments({ user: userId });
  if (total <= cap) return 0;

  const excess = total - cap;
  const candidates = await Application.find({
    user: userId,
    $or: [{ automationStatus: 'dismissed' }, { status: 'Saved' }],
  })
    .sort({ matchScore: 1, createdAt: 1 })
    .limit(excess)
    .select('_id');

  if (candidates.length === 0) return 0;
  const ids = candidates.map((d) => d._id);
  const res = await Application.deleteMany({ _id: { $in: ids }, user: userId });
  return res.deletedCount || 0;
}

module.exports = Application;
module.exports.STATUSES = STATUSES;
module.exports.APPLICATION_SOURCES = APPLICATION_SOURCES;
module.exports.AUTOMATION_STATUSES = AUTOMATION_STATUSES;
module.exports.APPLY_TYPES = APPLY_TYPES;
module.exports.MAX_JOBS_PER_USER = MAX_JOBS_PER_USER;
module.exports.MAX_DESCRIPTION_CHARS = MAX_DESCRIPTION_CHARS;
module.exports.enforceUserApplicationCap = enforceUserApplicationCap;
