const express = require("express");
const {
  login,
  logout,
  changePassword,
  refreshToken,
  getMe,
} = require("../controllers/authController");
const authMiddleware = require("../middleware/auth");

const router = express.Router();

// Login brute-force protection: 5 attempts per 15 min per IP
// Uses in-memory store (sufficient for single-instance; PM2 fork shares per-process - still effective)
// Skip successful logins from counting (only count failed attempts via handler)
const rateLimit = require("express-rate-limit");
// S10: key MUST be req.ip (trust proxy already resolves it). Reading the raw
// X-Forwarded-For header lets an attacker rotate IPs and bypass the limiter
// while poisoning audit logs. proxy.php now overwrites XFF with REMOTE_ADDR.
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true, // RateLimit-* headers
  legacyHeaders: false,
  // Only FAILED logins count — successful logins (correct password) never
  // trigger the lock, so normal testing/usage is never blocked. Brute-force
  // guessing (wrong passwords) is still limited to 5 per 15 min per IP.
  skipSuccessfulRequests: true,
  message: { message: "Too many login attempts. Please try again after 15 minutes." },
});

router.post("/login", loginRateLimiter, login);
router.post("/logout", authMiddleware, logout);
router.get("/me", authMiddleware, getMe);
router.post("/change-password", authMiddleware, changePassword);
router.post("/refresh", authMiddleware, refreshToken);

module.exports = router;
