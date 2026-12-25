const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const mongoose = require('mongoose');
const { ENV, validateRequiredEnv } = require('./src/config/env');
const { createApp } = require('./src/app');
const { startAutomationScheduler, stopAutomationScheduler } = require('./src/services/scheduler');

async function start() {
  validateRequiredEnv();
  await mongoose.connect(ENV.MONGO_URI);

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
