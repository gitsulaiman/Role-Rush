const mongoose = require('mongoose');
const { encryptText, decryptText, isEncrypted, maskValue } = require('../utils/crypto');

const MAX_RESUME_TEXT_CHARS = 8000;

const screeningAnswerSchema = new mongoose.Schema(
  {
    questionKey: { type: String, required: true, trim: true, maxlength: 100 },
    questionLabel: { type: String, trim: true, maxlength: 300, default: '' },
    answer: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false, strict: true }
);

const applicantVaultSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    fullName: { type: String, trim: true, default: '', maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
    phoneEncrypted: { type: String, default: '' },
    location: { type: String, trim: true, default: '', maxlength: 200 },
    resumeText: { type: String, default: '', maxlength: MAX_RESUME_TEXT_CHARS },
    resumeFileUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    portfolioUrl: { type: String, trim: true, default: '', maxlength: 500 },
    linkedinUrl: { type: String, trim: true, default: '', maxlength: 500 },
    githubUrl: { type: String, trim: true, default: '', maxlength: 500 },
    workAuthorization: { type: String, trim: true, default: '', maxlength: 200 },
    yearsOfExperience: { type: Number, min: 0, max: 70, default: 0 },
    skills: { type: [String], default: [] },
    education: { type: String, trim: true, default: '', maxlength: 5000 },
    projectsOrExperience: { type: String, trim: true, default: '', maxlength: 15000 },
    screeningAnswers: { type: [screeningAnswerSchema], default: [] },
    sessionTokensEncrypted: { type: String, default: '' },
    consentAccepted: { type: Boolean, default: false },
    consentVersion: { type: String, trim: true, default: 'v1.0', maxlength: 20 },
    consentTimestamp: { type: Date, default: null },
  },
  { timestamps: true, strict: true }
);

applicantVaultSchema.pre('validate', function truncateResumeText() {
  if (typeof this.resumeText === 'string' && this.resumeText.length > MAX_RESUME_TEXT_CHARS) {
    this.resumeText = this.resumeText.slice(0, MAX_RESUME_TEXT_CHARS);
  }
});

applicantVaultSchema.methods.setPhone = function setPhone(plainPhone) {
  this.phoneEncrypted = plainPhone ? encryptText(plainPhone.trim()) : '';
};

applicantVaultSchema.methods.getPhone = function getPhone() {
  if (!this.phoneEncrypted) return '';
  return isEncrypted(this.phoneEncrypted) ? decryptText(this.phoneEncrypted) : this.phoneEncrypted;
};

applicantVaultSchema.methods.setSessionTokens = function setSessionTokens(tokensString) {
  this.sessionTokensEncrypted = tokensString ? encryptText(tokensString) : '';
};

applicantVaultSchema.methods.getSessionTokens = function getSessionTokens() {
  if (!this.sessionTokensEncrypted) return '';
  return isEncrypted(this.sessionTokensEncrypted)
    ? decryptText(this.sessionTokensEncrypted)
    : this.sessionTokensEncrypted;
};

/**
 * Safe DTO for the authenticated owner: returns decrypted phone for editing in UI,
 * and a masked/boolean indicator for session tokens so raw cookies aren't leaked casually.
 */
applicantVaultSchema.methods.toSafeOwnerDTO = function toSafeOwnerDTO() {
  let phone = '';
  try {
    phone = this.getPhone();
  } catch {
    phone = '';
  }

  let hasSessionTokens = false;
  let sessionTokensMasked = '';
  if (this.sessionTokensEncrypted) {
    hasSessionTokens = true;
    try {
      sessionTokensMasked = maskValue(this.getSessionTokens(), 4);
    } catch {
      sessionTokensMasked = '****';
    }
  }

  return {
    _id: this._id,
    userId: this.userId,
    fullName: this.fullName,
    email: this.email,
    phone,
    location: this.location,
    resumeText: this.resumeText,
    resumeFileUrl: this.resumeFileUrl,
    portfolioUrl: this.portfolioUrl,
    linkedinUrl: this.linkedinUrl,
    githubUrl: this.githubUrl,
    workAuthorization: this.workAuthorization,
    yearsOfExperience: this.yearsOfExperience,
    skills: this.skills || [],
    education: this.education || '',
    projectsOrExperience: this.projectsOrExperience || '',
    screeningAnswers: this.screeningAnswers,
    hasSessionTokens,
    sessionTokensMasked,
    consentAccepted: Boolean(this.consentAccepted),
    consentVersion: this.consentVersion || 'v1.0',
    consentTimestamp: this.consentTimestamp || null,
    updatedAt: this.updatedAt,
  };
};

const ApplicantVault = mongoose.model('ApplicantVault', applicantVaultSchema);

module.exports = ApplicantVault;
module.exports.MAX_RESUME_TEXT_CHARS = MAX_RESUME_TEXT_CHARS;
