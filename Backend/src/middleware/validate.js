const mongoose = require('mongoose');

/**
 * Validates req.body against a Zod schema and replaces req.body with
 * the parsed, stripped/sanitized payload.
 */
function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const path = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
      return res.status(400).json({
        error: `${path}${firstIssue?.message || 'Invalid request payload.'}`,
      });
    }
    req.body = result.data;
    return next();
  };
}

/**
 * Validates a route parameter is a well-formed MongoDB ObjectId.
 */
function validateObjectId(paramName = 'id') {
  return (req, res, next) => {
    const value = req.params[paramName];
    if (!value || !mongoose.isValidObjectId(value)) {
      return res.status(400).json({ error: 'Invalid identifier format.' });
    }
    return next();
  };
}

/**
 * Async route wrapper that avoids leaking internal stack/Mongoose errors.
 */
function asyncRoute(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({ error: 'A duplicate record already exists.' });
      }
      if (err?.name === 'ValidationError') {
        return res.status(400).json({ error: 'Validation failed for the submitted data.' });
      }
      if (err?.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid identifier or field type.' });
      }
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      const message = status < 500 && err?.message ? err.message : 'An unexpected server error occurred.';
      return res.status(status).json({ error: message });
    }
  };
}

module.exports = { validateBody, validateObjectId, asyncRoute };
