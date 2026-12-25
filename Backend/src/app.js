const express = require('express');
const zlib = require('zlib');
const cors = require('cors');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const { ENV } = require('./config/env');
const { apiLimiter } = require('./middleware/rateLimiters');
const authRoutes = require('./routes/authRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const automationRoutes = require('./routes/automationRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const profileRoutes = require('./routes/profileRoutes');
const adminRoutes = require('./routes/adminRoutes');

function gzipJsonMiddleware(req, res, next) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip')) return next();
  const origJson = res.json.bind(res);
  res.json = (payload) => {
    if (res.headersSent) return origJson(payload);
    const raw = JSON.stringify(payload);
    if (Buffer.byteLength(raw) < 1024) return origJson(payload);
    zlib.gzip(raw, (err, compressed) => {
      if (err || res.headersSent) return origJson(payload);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      return res.send(compressed);
    });
    return res;
  };
  return next();
}

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (ENV.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(helmet());
  app.use(gzipJsonMiddleware);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (ENV.FRONTEND_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS policy.'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: false,
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(
    mongoSanitize({
      allowDots: false,
      replaceWith: '_',
    })
  );

  app.get('/', (req, res) => res.json({ status: 'ok', service: 'RoleRush API' }));
  app.get('/api/health', (req, res) =>
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    })
  );

  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/applications', applicationRoutes);
  app.use('/api/automation', automationRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/admin', adminRoutes);

  app.use((req, res) => {
    res.status(404).json({ error: 'Route not found.' });
  });

  app.use((err, req, res, next) => {
    if (err?.message === 'Origin not allowed by CORS policy.') {
      return res.status(403).json({ error: err.message });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Malformed JSON body.' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds size limit.' });
    }
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = { createApp };
