const express = require('express');
const router = express.Router();
const profileController = require('../controllers/profileController');
const authMiddleware = require('../middleware/auth');
const requireFreshAuth = (req, res, next) => {
    req.requireFreshAuth = true;
    next();
};

// Route: GET /api/profile/presence (Own presence & active sessions)
router.get('/presence', authMiddleware, profileController.getProfilePresence);

// Route: POST /api/profile/sessions/:sessionId/revoke (Revoke own other device)
router.post('/sessions/:sessionId/revoke', authMiddleware, profileController.revokeOwnSession);

// Route: GET /api/profile (Logged in user)
router.get('/', requireFreshAuth, authMiddleware, profileController.getUserProfile);

// Route: GET /api/profile/:id/presence (Specific user presence)
router.get('/:id/presence', authMiddleware, profileController.getProfilePresence);

// Route: GET /api/profile/:id (Specific user)
router.get('/:id', requireFreshAuth, authMiddleware, profileController.getUserProfile);

module.exports = router;
