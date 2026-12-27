const path = require('path');
const tls = require('tls');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const mongoose = require('mongoose');
const { ENV, validateRequiredEnv } = require('./src/config/env');
const { createApp } = require('./src/app');
const { startAutomationScheduler, stopAutomationScheduler } = require('./src/services/scheduler');

const User = require('./src/models/User');
const Application = require('./src/models/Application');
const AutomationProfile = require('./src/models/AutomationProfile');
const ApplicantVault = require('./src/models/ApplicantVault');
const Notification = require('./src/models/Notification');

async function start() {
  validateRequiredEnv();
  // Pin TLS 1.2 on MongoDB socket to prevent Node v26 TLS 1.3 ML-KEM ClientHello timeouts on Atlas port 27017
  const secureContext = tls.createSecureContext({
    minVersion: 'TLSv1.2',
    maxVersion: 'TLSv1.2',
  });
  await mongoose.connect(ENV.MONGO_URI, {
    maxPoolSize: 10,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
    family: 4,
    secureContext,
  });

  // Ensure schema indexes are initialized once at startup and log any index issues once
  const indexResults = await Promise.allSettled([
    User.createIndexes(),
    Application.createIndexes(),
    AutomationProfile.createIndexes(),
    ApplicantVault.createIndexes(),
    Notification.createIndexes(),
  ]);
  for (const res of indexResults) {
    if (res.status === 'rejected') {
      console.warn('[db] Startup index warning:', res.reason?.message || String(res.reason));
    }
  }

  const app = createApp();
  const server = app.listen(ENV.PORT, () => {
    console.log(`API running on port ${ENV.PORT}`);
  });

  startAutomationScheduler();

  const shutdown = async () => {
    stopAutomationScheduler();
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason instanceof Error ? reason.message : String(reason));
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err?.message || String(err));
});

start().catch((err) => {
  console.error('Server startup failed:', err.message);
  process.exit(1);
});
