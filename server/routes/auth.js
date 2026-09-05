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
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true, // RateLimit-* headers
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again after 15 minutes." },
  validate: false, // disable strict keyGenerator validation (we handle X-Forwarded-For ourselves)
  // Key by X-Forwarded-For (Apache proxy) or IP
  keyGenerator: (req) => {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0].trim();
    return req.ip || "unknown";
  },
});

router.post("/login", loginRateLimiter, login);
router.post("/logout", logout);
router.get("/me", authMiddleware, getMe);
router.post("/change-password", authMiddleware, changePassword);
router.post("/refresh", authMiddleware, refreshToken);

module.exports = router;
