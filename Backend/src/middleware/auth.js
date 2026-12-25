const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { ENV } = require('../config/env');

function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, ENV.JWT_SECRET, { expiresIn: '24h' });
}

/**
 * Reads "Authorization: Bearer <token>", verifies JWT, validates subject ID,
 * and attaches both req.user.id and req.userId.
 */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Not signed in.' });
  }
  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET);
    const subjectId = decoded && typeof decoded.sub === 'string' ? decoded.sub : '';
    if (!mongoose.isValidObjectId(subjectId)) {
      return res.status(401).json({ error: 'Invalid session token.' });
    }
    req.userId = subjectId;
    req.user = { id: subjectId };
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

module.exports = { signToken, requireAuth };
