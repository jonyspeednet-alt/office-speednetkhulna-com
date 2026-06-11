const express = require('express');
const router = express.Router();
const { getPublicEmployeeProfile } = require('../controllers/publicController');

// Simple in-memory rate limiter (no extra package needed)
const profileRequests = new Map();
const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS = 30;

const publicRateLimiter = (req, res, next) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
  const now = Date.now();
  if (!profileRequests.has(ip)) {
    profileRequests.set(ip, { count: 0, resetAt: now + WINDOW_MS });
  }
  const record = profileRequests.get(ip);
  if (now > record.resetAt) {
    record.count = 0;
    record.resetAt = now + WINDOW_MS;
  }
  record.count += 1;
  if (record.count > MAX_REQUESTS) {
    return res.status(429).json({ message: 'Too many requests. Please try again later.' });
  }
  next();
};

// Cleanup stale entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of profileRequests.entries()) {
    if (now > val.resetAt) profileRequests.delete(key);
  }
}, 5 * 60 * 1000);

router.get('/employees/:employee_id', publicRateLimiter, getPublicEmployeeProfile);

module.exports = router;
