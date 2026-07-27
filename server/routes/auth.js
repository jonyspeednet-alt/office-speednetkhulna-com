const express = require("express");
const {
  login,
  logout,
  changePassword,
  refreshToken,
} = require("../controllers/authController");
const authMiddleware = require("../middleware/auth");

const router = express.Router();

// Login rate limiter completely disabled per user request
const loginRateLimiter = (req, res, next) => next();

router.post("/login", loginRateLimiter, login);
router.post("/logout", logout);
router.post("/change-password", authMiddleware, changePassword);
router.post("/refresh", authMiddleware, refreshToken);

module.exports = router;
