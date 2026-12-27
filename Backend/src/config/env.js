const crypto = require('crypto');
const path = require('path');

if (!process.env.MONGO_URI && !process.env.RAPIDAPI_KEY) {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
}

const ENV = {
  get NODE_ENV() {
    return process.env.NODE_ENV || 'development';
  },
  get PORT() {
    return Number(process.env.PORT) || 5000;
  },
  get MONGO_URI() {
    return process.env.MONGO_URI || '';
  },
  get JWT_SECRET() {
    return process.env.JWT_SECRET || '';
  },
  get ENCRYPTION_KEY() {
    return process.env.ENCRYPTION_KEY || '';
  },
  get FRONTEND_ORIGINS() {
    const raw = process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:5173';
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  },
  get PRIMARY_FRONTEND_ORIGIN() {
    return this.FRONTEND_ORIGINS[0] || 'http://localhost:5173';
  },
  get ALLOWED_JOB_DOMAINS() {
    const raw = process.env.ALLOWED_JOB_DOMAINS || '';
    return raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  },
  get CRON_SCHEDULE() {
    return process.env.CRON_SCHEDULE || '*/30 * * * *';
  },
  get ENABLE_CRON() {
    return process.env.ENABLE_CRON !== 'false';
  },
  get MAX_BROWSER_CONCURRENCY() {
    const n = Number(process.env.MAX_BROWSER_CONCURRENCY);
    return Number.isFinite(n) && n >= 1 && n <= 5 ? n : 2;
  },
  get AUTO_APPLY_TIMEOUT_MS() {
    const n = Number(process.env.AUTO_APPLY_TIMEOUT_MS);
    return Number.isFinite(n) && n >= 5000 && n <= 60000 ? n : 20000;
  },
  get JSEARCH_API_KEY() {
    return (
      process.env.RAPIDAPI_KEY ||
      process.env.X_RAPIDAPI_KEY ||
      process.env.JSEARCH_API_KEY ||
      ''
    ).trim();
  },
  get SERPAPI_KEY() {
    return process.env.SERPAPI_KEY || '';
  },
  get ADZUNA_APP_ID() {
    return process.env.ADZUNA_APP_ID || '';
  },
  get ADZUNA_APP_KEY() {
    return process.env.ADZUNA_APP_KEY || '';
  },
  get OPENAI_API_KEY() {
    return process.env.OPENAI_API_KEY || '';
  },
  get RESEND_API_KEY() {
    return process.env.RESEND_API_KEY || '';
  },
  get SMTP_HOST() {
    return process.env.SMTP_HOST || '';
  },
  get SMTP_PORT() {
    return Number(process.env.SMTP_PORT) || 587;
  },
  get SMTP_USER() {
    return process.env.SMTP_USER || '';
  },
  get SMTP_PASS() {
    return process.env.SMTP_PASS || '';
  },
  get EMAIL_FROM() {
    return process.env.EMAIL_FROM || process.env.MAIL_FROM || 'RoleRush <no-reply@rolerush.app>';
  },
  get MAIL_FROM() {
    return this.EMAIL_FROM;
  },
  get ADMIN_EMAIL() {
    return (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  },
  get GOOGLE_CLIENT_ID() {
    return (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  },
};

function validateRequiredEnv() {
  if (!ENV.MONGO_URI) {
    throw new Error('MONGO_URI environment variable is required.');
  }
  if (!ENV.JWT_SECRET || ENV.JWT_SECRET.length < 16) {
    throw new Error('JWT_SECRET environment variable must be at least 16 characters.');
  }
  if (!ENV.ENCRYPTION_KEY && ENV.NODE_ENV === 'production') {
    throw new Error('ENCRYPTION_KEY environment variable is required in production.');
  }
}

// Ephemeral fallback key only for non-production local runs if ENCRYPTION_KEY is unset
let ephemeralDevKey = null;
function getRawEncryptionSecret() {
  if (ENV.ENCRYPTION_KEY) return ENV.ENCRYPTION_KEY;
  if (ENV.NODE_ENV === 'production') {
    throw new Error('ENCRYPTION_KEY must be set in production.');
  }
  if (!ephemeralDevKey) {
    ephemeralDevKey = crypto.randomBytes(32).toString('hex');
    console.warn('[security] ENCRYPTION_KEY is not set; using ephemeral dev key for this process.');
  }
  return ephemeralDevKey;
}

module.exports = { ENV, validateRequiredEnv, getRawEncryptionSecret };
